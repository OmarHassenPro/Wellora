import {
  createHmac,
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import jwt from "jsonwebtoken";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { resetMailer } from "../services/accounts/reset-mail.js";
import { z } from "zod";
import { config } from "../config.js";
import { HttpError, parse } from "../utils/http.js";
import {
  canExportSpreadsheets,
  membership,
  simulationEnabled,
} from "../services/accounts/subscriptions.js";
import { Journal, Session, User } from "../../database/models.js";
import { periodKey, today } from "../../frontend/src/lib/core.js";
import { usernameHint, usernamePattern } from "../../frontend/src/lib/username.js";
import { termsVersion } from "../../frontend/src/lib/terms.js";
import { billingCurrency, billingPrice, usernameChangeMillimes } from "../../frontend/src/data/plans.js";
import { signInDetails } from "../services/accounts/session-device.js";
import { memberProgress } from "../services/progression.js";

// Convert the callback-based derivation into an operation login can await.
const scrypt = promisify(derive);
const cookie = "wellora_session";
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax",
  // Restrict session cookies to HTTPS in production.
  secure: config.production,
  path: "/",
});
// Clearing a cookie must use the same scope as setting it.
export const clearSessionCookie = (res) =>
  res.clearCookie(cookie, cookieOptions());
const day = 86_400_000;
const newToken = () => randomBytes(32).toString("base64url");
// Use the token digest as the lookup key for a session.
const digest = (token) =>
  createHmac("sha256", config.secret).update(token).digest("hex");
const sessionGrantLifetime = 5 * 60_000;
// Older accounts may lack the initial password version.
const passwordVersionFilter = (version) => version || { $in: [0, null] };
// Bind password confirmation to this session and action. Changing the password
// invalidates older grants because verification uses the current password version.
function sessionGrantSignature(req, scope, expiry, version) {
  return createHmac("sha256", config.secret)
    .update(
      JSON.stringify([
        "session-management",
        req.sessionId,
        req.user.credentialVersion,
        version,
        scope,
        expiry,
      ]),
    )
    .digest("base64url");
}

function issueSessionGrant(req, scope, version = req.user.passwordVersion) {
  // Set an expiry before signing the password-confirmation grant.
  const expiry = String(Date.now() + sessionGrantLifetime);
  return `${scope}.${expiry}.${sessionGrantSignature(req, scope, expiry, version)}`;
}

// Check the temporary permission for the requested session action.
function checkSessionGrant(req, grant, signOutAll) {
  // Treat every part of the submitted grant as untrusted until its signature is checked.
  const [scope, expiry, signature] = grant.split(".");
  if (
    +expiry <= Date.now() ||
    (scope !== "manage" && !signOutAll) ||
    !timingSafeEqual(
      Buffer.from(
        sessionGrantSignature(req, scope, expiry, req.user.passwordVersion),
      ),
      Buffer.from(signature),
    )
  )
    throw new HttpError(
      403,
      "Confirm your password again to manage sessions.",
      { code: "SESSION_PASSWORD_REQUIRED" },
    );
}
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(usernamePattern, usernameHint);
const reservedUsernames = new Set(["amine", "admin"]);
const password = z
  .string()
  .min(8, "Use at least 8 characters for your password.")
  .max(128);
const firstName = z.string().trim().min(1, "Enter your name.").max(80);

// Calculate rename eligibility against one reference time.
function usernameChangeTerms(user, plan, now = new Date()) {
  const nextFreeAt = user.usernameChangedAt
    ? new Date(+user.usernameChangedAt + 7 * day)
    : null;
  // Everyone gets the first rename free. Pro renews that allowance.
  const isFree = !nextFreeAt || (plan.tier === "pro" && nextFreeAt <= now);
  return {
    priceMillimes: isFree ? 0 : usernameChangeMillimes,
    currency: billingCurrency,
    nextFreeAt: !isFree && plan.tier === "pro" ? nextFreeAt : null,
  };
}

export async function hashPassword(value) {
  // A fresh salt makes identical passwords hash differently.
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await scrypt(value, salt, 64)).toString("hex")}`;
}

async function passwordMatches(value, hash) {
  // Run scrypt even when no stored hash exists.
  const [salt, expected] = (
    hash || `${"0".repeat(32)}:${"0".repeat(128)}`
  ).split(":");
  // Compare derived bytes without stopping at the first mismatch.
  const equal = timingSafeEqual(
    await scrypt(value, salt, 64),
    Buffer.from(expected, "hex"),
  );
  // The dummy hash can never authorize a login.
  return Boolean(hash && equal);
}

// Allowlist response fields to keep password hashes private.
export function publicAccount(user) {
  return {
    id: user._id.toString(),
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    email: user.email,
    role: user.role,
    status: user.status,
    demo: user.demo,
    // Older accounts may have no recorded acceptance version.
    termsAcceptedVersion: user.termsAcceptedVersion ?? null,
    termsAcceptedAt: user.termsAcceptedAt ?? null,
    createdAt: user.createdAt?.toISOString().slice(0, 10),
  };
}

// Combine account fields with journal data for the React context.
export async function memberState(user) {
  let journal = await Journal.findOneAndUpdate(
    { owner: user._id },
    {
      // Initialize new journals without overwriting returning members' data.
      $setOnInsert: {
        owner: user._id,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true, returnDocument: "after", timestamps: false },
  ).lean();
  const profile = journal.profile;
  if (profile?.checkinFrequency) {
    const date = today();
    const frequency = profile.checkinFrequency;
    const due =
      frequency === "weekly"
        ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
            weekday: "long",
            timeZone: "Africa/Tunis",
          }) === profile.checkinDay
        : Number(date.slice(-2)) === profile.monthlyDay;
    const id = `check-in-${frequency}-${periodKey(date, frequency)}`;
    // Suppress duplicate reminders and already completed periods.
    if (
      due &&
      !journal.notifications.some((row) => row.id === id) &&
      !journal.progress.some(
        (row) => periodKey(row.date, frequency) === periodKey(date, frequency),
      )
    ) {
      journal =
        (await Journal.findOneAndUpdate(
          { _id: journal._id, revision: journal.revision },
          {
            $push: {
              notifications: {
                $each: [
                  {
                    id,
                    date,
                    title: "Your check-in is due",
                    text: "Open Progress to record this period's check-in.",
                    read: false,
                  },
                ],
                $position: 0,
                $slice: 150,
              },
            },
            $inc: { revision: 1 },
          },
          { returnDocument: "after" },
        ).lean()) || (await Journal.findById(journal._id).lean());
    }
  }
  // Drop database bookkeeping before spreading journal fields into the response.
  const { _id, owner, __v, createdAt, updatedAt, progression: savedProgress, ...records } = journal;
  const plan = membership(user);
  return {
    ...records,
    progression: await memberProgress(journal, user),
    ...publicAccount(user),
    membership: plan,
    usernameChange: usernameChangeTerms(user, plan),
    spreadsheetExports: canExportSpreadsheets(user),
    simulatedCheckout: simulationEnabled() && user.role === "user",
    firstName: records.profile?.firstName || user.firstName,
    // Prefer the current profile surname over the original account value.
    lastName: records.profile?.lastName || user.lastName,
    onboarded: user.role === "admin" || records.onboarded,
  };
}

// Every protected request goes through this check, including page refreshes.
export async function requireUser(req, _res, next) {
  const token = req.cookies[cookie];
  // Reject malformed cookie values before token verification.
  if (typeof token !== "string" || !token || token.length > 2048)
    throw new HttpError(401, "Sign in to continue.");
  // Previously issued opaque cookies still require a matching, unexpired Atlas session.
  if (!/^[\w-]{43}$/.test(token)) {
    try {
      // Check the signature, expiry, issuer and audience before trusting a JWT.
      jwt.verify(token, config.secret, {
        algorithms: ["HS256"], issuer: "wellora", audience: "wellora-web",
      });
    } catch {
      throw new HttpError(401, "Your session has ended. Sign in again.");
    }
  }
  // A signed JWT can outlive a logout. Checking the session lets a member revoke one device immediately.
  const session = await Session.findOne({
    // A database lookup can reject a revoked session before its token expires.
    digest: digest(token),
    expires: { $gt: new Date() },
  });
  const user =
    session &&
    (await User.findOne({
      _id: session.owner,
      status: "active",
      credentialVersion: session.credentialVersion,
    }));
  if (!user) throw new HttpError(401, "Your session has ended. Sign in again.");
  req.user = user;
  req.sessionId = session._id;
  next();
}

// Check the role after authentication has attached the member.
// A valid member session alone does not grant access to admin routes.
export function requireAdmin(req, _res, next) {
  if (req.user.role !== "admin")
    throw new HttpError(403, "Administrator access is required.");
  next();
}

// Registration and login both issue sessions through this function.
async function signIn(req, res, user, remember) {
  // Give remembered sessions a longer server-side lifetime.
  const maxAge = remember ? 30 * day : day;
  // JWT expiry uses seconds while the cookie lifetime uses milliseconds.
  // Sign a token with the member ID and a unique token ID.
  const token = jwt.sign({}, config.secret, {
    algorithm: "HS256", issuer: "wellora", audience: "wellora-web",
    subject: user._id.toString(), jwtid: newToken(), expiresIn: maxAge / 1000,
  });
  // Store the token digest so sessions can be revoked individually.
  const session = await Session.create({
    owner: user._id,
    digest: digest(token),
    // Omit personal device details for the shared demo account.
    expires: new Date(Date.now() + maxAge),
    credentialVersion: user.credentialVersion,
    ...(user.demo ? {} : await signInDetails(req)),
  });
  if (
    // Recheck the account after creating the session in case credentials changed during sign-in.
    !(await User.exists({
      _id: user._id,
      status: "active",
      credentialVersion: user.credentialVersion,
      passwordVersion: passwordVersionFilter(user.passwordVersion),
    }))
  ) {
    await Session.deleteOne({ _id: session._id });
    throw new HttpError(401, "Your account changed. Sign in again.");
  }
  // Retire the prior session when this browser signs in again.
  const previous = req.cookies[cookie];
  if (previous) await Session.deleteOne({ digest: digest(previous) });
  // Remember me adds a persistent cookie expiry.
  res.cookie(cookie, token, {
    ...cookieOptions(),
    ...(remember ? { maxAge } : {}),
  });
  // Return the same member shape used by session restoration.
  return res.json({ user: await memberState(user) });
}

export const authRouter = Router();
const authLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 25,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});
const recoveryLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 8,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many recovery attempts. Try again later." },
});

const usernameLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many username checks. Try again in a minute." },
});

// Availability is a preview. Two visitors may still submit the same name.
authRouter.post("/username-availability", usernameLimit, async (req, res) => {
  // Apply the registration rules to availability lookups.
  const candidate = parse(username, req.body?.username);
  const available =
    !reservedUsernames.has(candidate) &&
    !(await User.exists({ username: candidate }));
  res.set("Cache-Control", "no-store").json({ available });
});

// Throttle account creation before processing profile fields.
authRouter.post("/register", authLimit, async (req, res) => {
  const input = parse(
    z.object({
      firstName,
      lastName: z.string().trim().max(80).optional(),
      username,
      email,
      password,
      // A boolean field alone would also allow an unchecked declaration.
      adult: z.literal(true, "Confirm that you are at least 18."),
      termsVersion: z.literal(
        termsVersion,
        "Accept the current Terms of Service and Privacy Notice.",
      ),
      remember: z.boolean().optional(),
    }),
    req.body,
  );
  if (reservedUsernames.has(input.username))
    throw new HttpError(409, "That username is already taken.", { field: "username" });
  if (["amine@wellora.com", "admin@wellora.com"].includes(input.email))
    throw new HttpError(409, "That email is already reserved.");
  const user = await User.create({
    firstName: input.firstName,
    lastName: input.lastName,
    username: input.username,
    // Use the validated registration address for the account.
    email: input.email,
    passwordHash: await hashPassword(input.password),
    adultConfirmedAt: new Date(),
    termsAcceptedVersion: termsVersion,
    termsAcceptedAt: new Date(),
  }).catch((error) => {
    if (error.code === 11000 && error.keyPattern?.username)
      throw new HttpError(409, "That username is already taken.", { field: "username" });
    throw error;
  });
  return signIn(req, res, user, input.remember);
});

authRouter.post("/login", authLimit, async (req, res) => {
  // Normalize login identifiers before account lookup.
  const input = parse(
    z.object({
      identifier: z.string().trim().toLowerCase().min(1).max(254),
      password: z.string().min(1).max(128),
      remember: z.boolean().optional(),
    }),
    req.body,
  );
  const user = await User.findOne({
    [input.identifier.includes("@") ? "email" : "username"]: input.identifier,
  }).select("+passwordHash");
  if (
    !(await passwordMatches(input.password, user?.passwordHash)) ||
    user.status !== "active"
  ) {
    throw new HttpError(401, "The sign-in details could not be verified.");
  }
  return signIn(req, res, user, input.remember);
});

// Restore identity from the cookie rather than a client-supplied ID.
authRouter.get("/session", requireUser, async (req, res) =>
  res.json({ user: await memberState(req.user) }),
);

const credentialLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 12,
  keyGenerator: (req) => req.user._id.toString(),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many account changes. Try again later." },
});

function requirePersonalSession(req, _res, next) {
  if (req.user.demo)
    throw new HttpError(
      403,
      "Session management is available on personal accounts.",
    );
  next();
}

function activeSessions(user) {
  return {
    owner: user._id,
    // Exclude sessions invalidated by signing out everywhere.
    credentialVersion: user.credentialVersion,
    expires: { $gt: new Date() },
  };
}

// Build the device list for the authenticated member.
async function listSessions(req) {
  const sessions = await Session.find(activeSessions(req.user))
    .select("createdAt device location")
    .sort({ _id: -1 })
    .lean();
  return sessions.map((session) => ({
    id: session._id.toString(),
    signedInAt: session.createdAt ?? session._id.getTimestamp(),
    current: req.sessionId.equals(session._id),
    device: session.device ?? null,
    location: process.env.RENDER === "true" && session.location === "Local network"
      ? null
      : (session.location ?? null),
  }));
}

authRouter.post(
  "/sessions",
  requireUser,
  requirePersonalSession,
  credentialLimit,
  async (req, res) => {
    // Require the password again before disclosing the device list.
    const { password: value } = parse(
      z.object({ password: z.string().min(1).max(128) }),
      req.body,
    );
    const user = await User.findOne({
      _id: req.user._id,
      // Reject a review started before a global sign-out.
      credentialVersion: req.user.credentialVersion,
      passwordVersion: passwordVersionFilter(req.user.passwordVersion),
      status: "active",
    }).select("+passwordHash");
    if (!user || !(await passwordMatches(value, user.passwordHash)))
      throw new HttpError(400, "Your password could not be verified.");
    res.json({
      sessions: await listSessions(req),
      grant: issueSessionGrant(req, "manage"),
    });
  },
);

authRouter.post(
  "/sessions/revoke",
  requireUser,
  requirePersonalSession,
  async (req, res) => {
    const { grant, sessionId } = parse(
      z.object({
        grant: z.string().regex(/^(manage|sign-out-all)\.\d{13}\.[\w-]{43}$/),
        sessionId: z
          .string()
          .regex(/^[a-f0-9]{24}$/i)
          .optional(),
      }),
      req.body,
    );
    checkSessionGrant(req, grant, !sessionId);
    // Scope device removal to the authenticated account.
    const user = req.user;
    if (sessionId) {
      await Session.deleteOne({ ...activeSessions(user), _id: sessionId });
      // Clear the browser cookie when the member revokes this device.
      if (req.sessionId.equals(sessionId))
        return clearSessionCookie(res).sendStatus(204);
      return res.json({ sessions: await listSessions(req) });
    }

    const updated = await User.updateOne(
      {
        _id: user._id,
        status: "active",
        // Match the verified account version before revoking access.
        credentialVersion: user.credentialVersion,
        passwordVersion: passwordVersionFilter(user.passwordVersion),
      },
      { $inc: { credentialVersion: 1 } },
    );
    if (!updated.modifiedCount)
      throw new HttpError(
        403,
        "Confirm your password again to manage sessions.",
        { code: "SESSION_PASSWORD_REQUIRED" },
      );
    await Session.deleteMany({
      owner: user._id,
      credentialVersion: { $lte: user.credentialVersion },
    }).catch(() => console.error("Could not remove revoked sessions."));
    return clearSessionCookie(res).sendStatus(204);
  },
);

// Recheck eligibility here because the plan may have changed since opening Profile.
authRouter.post("/change-username", requireUser, credentialLimit, async (req, res) => {
  const input = parse(
    z.object({ username, confirmPurchase: z.boolean().optional() }),
    req.body,
  );
  const user = req.user;
  if (user.demo)
    throw new HttpError(403, "The shared demo sign-in details are fixed.");
  // Avoid consuming a rename for an unchanged username.
  if (input.username === user.username)
    throw new HttpError(400, "Enter a different username.");
  if (reservedUsernames.has(input.username))
    throw new HttpError(409, "That username is already taken.");

  const now = new Date();
  const plan = membership(user, now);
  const { priceMillimes } = usernameChangeTerms(user, plan, now);
  // Require explicit approval only when a rename has a cost.
  if (priceMillimes && (!input.confirmPurchase || !simulationEnabled() || user.role !== "user"))
    throw new HttpError(402, "This username change requires the " + billingPrice(priceMillimes) + " checkout.");

  const updated = await User.findOneAndUpdate(
    {
      _id: user._id,
      status: "active",
      credentialVersion: user.credentialVersion,
      username: user.username,
      usernameChangedAt: user.usernameChangedAt ?? null,
      ...(user.usernameChangedAt && !priceMillimes
        ? {
            "subscription.id": user.subscription.id,
            "subscription.startedAt": user.subscription.startedAt ?? null,
            "subscription.expiresAt": user.subscription.expiresAt ?? null,
            "subscription.autoRenew": user.subscription.autoRenew ?? null,
            "subscription.endedAt": null,
          }
        : {}),
    },
    {
      $set: {
        username: input.username,
        usernameChangedAt: now,
        ...(priceMillimes
          ? { usernameChangePurchase: { purchasedAt: now, amountMillimes: priceMillimes, currency: billingCurrency } }
          : {}),
      },
    },
    { returnDocument: "after", runValidators: true },
  ).catch((error) => {
    if (error.code === 11000 && error.keyPattern?.username)
      throw new HttpError(409, "That username is already taken.");
    throw error;
  });
  // A lost update requires the caller to refresh account state.
  if (!updated)
    throw new HttpError(409, "Your account changed. Check your plan and try again.");
  res.json({ user: await memberState(updated) });
});

authRouter.post(
  "/change-password",
  requireUser,
  credentialLimit,
  async (req, res) => {
    if (req.user.demo)
      throw new HttpError(403, "The shared demo sign-in details are fixed.");
    const input = parse(
      z.object({
        currentPassword: z.string().min(1).max(128),
        newPassword: password,
      }),
      req.body,
    );
    const identity = {
      _id: req.user._id,
      status: "active",
      credentialVersion: req.user.credentialVersion,
    };
    const user = await User.findOne(identity).select("+passwordHash");
    if (!user)
      throw new HttpError(401, "Sign in again to change your password.");
    // Verify the existing password before replacing credentials.
    if (!(await passwordMatches(input.currentPassword, user.passwordHash)))
      throw new HttpError(400, "Your current password is incorrect.");
    if (input.currentPassword === input.newPassword)
      throw new HttpError(400, "Choose a new password you haven’t just used.");
    // Match the old hash to prevent concurrent password overwrites.
    const updated = await User.updateOne(
      { ...identity, passwordHash: user.passwordHash },
      {
        $set: { passwordHash: await hashPassword(input.newPassword) },
        $unset: { resetDigest: "", resetExpiry: "" },
        $inc: { passwordVersion: 1 },
      },
    );
    if (!updated.modifiedCount)
      throw new HttpError(401, "Sign in again to change your password.");
    return res.json({
      signOutGrant: issueSessionGrant(
        req,
        "sign-out-all",
        user.passwordVersion + 1,
      ),
    });
  },
);

authRouter.post("/terms", requireUser, async (req, res) => {
  parse(z.object({ termsVersion: z.literal(termsVersion) }), req.body);
  if (req.user.demo)
    throw new HttpError(403, "Sign in to your own account to accept the terms.");
  await User.updateOne(
    { _id: req.user._id, termsAcceptedVersion: { $ne: termsVersion } },
    { $set: { termsAcceptedVersion: termsVersion, termsAcceptedAt: new Date() } },
  );
  const user = await User.findById(req.user._id);
  if (!user) throw new HttpError(401, "Sign in to continue.");
  res.json({ user: await memberState(user) });
});
// Remove the server session so the old cookie cannot be reused.
authRouter.post("/logout", async (req, res) => {
  if (req.cookies[cookie])
    await Session.deleteOne({ digest: digest(req.cookies[cookie]) });
  res.clearCookie(cookie, cookieOptions()).sendStatus(204);
});

// Limit recovery attempts separately from routine sign-ins.
authRouter.post("/forgot-password", recoveryLimit, async (req, res) => {
  const { email: address } = parse(z.object({ email }), req.body);
  const sendReset = resetMailer();
  if (!sendReset)
    throw new HttpError(
      503,
      "We can’t send recovery email right now. Please try again later.",
    );
  const token = newToken();
  const now = new Date();
  const user = await User.findOneAndUpdate(
    {
      email: address,
      status: "active",
      // Shared sample accounts are excluded from personal recovery emails.
      demo: false,
      $or: [
        { resetExpiry: { $exists: false } },
        { resetExpiry: { $lte: new Date(+now + 29 * 60_000) } },
      ],
    },
    {
      $set: {
        resetDigest: digest(token),
        resetExpiry: new Date(+now + 30 * 60_000),
      },
    },
  );
  if (user) {
    // Build recovery links from the configured site address.
    const url = new URL(config.resetUrl);
    url.hash = new URLSearchParams({ token }).toString();
    void sendReset({
      to: address,
      subject: "Reset your Wellora password",
      text: [
        "A password reset was requested for your Wellora account.",
        "",
        `Open the reset link: ${url.href}`,
        "",
        "Or copy this recovery code into the Reset your password page:",
        token,
        "",
        "The link and code expire in 30 minutes and can only be used once.",
        "If you did not request a reset, you can ignore this email.",
      ].join("\n"),
    }).catch(async (error) => {
      console.error(
        "Wellora password reset email delivery failed.",
        error.code || error.name,
      );
      await User.updateOne(
        { _id: user._id, resetDigest: digest(token) },
        { $unset: { resetDigest: "", resetExpiry: "" } },
      ).catch(() =>
        console.error("Could not clear the undelivered reset request."),
      );
    });
  }
  return res.status(202).json({
    message:
      "If an account can receive recovery email at that address, check its inbox and spam folder for a reset link and one-time code.",
  });
});

// The recovery token authorizes this change without an existing login cookie.
authRouter.post("/reset-password", recoveryLimit, async (req, res) => {
  // Validate the token format before looking up its digest.
  const input = parse(
    z.object({ token: z.string().regex(/^[\w-]{43}$/), password }),
    req.body,
  );
  const user = await User.findOneAndUpdate(
    {
      resetDigest: digest(input.token),
      resetExpiry: { $gt: new Date() },
      status: "active",
      demo: false,
    },
    {
      $set: { passwordHash: await hashPassword(input.password) },
      $unset: { resetDigest: "", resetExpiry: "" },
      $inc: { credentialVersion: 1 },
    },
  );
  if (!user)
    throw new HttpError(
      400,
      "This reset link or code is invalid, expired, or already used.",
    );
  await Session.deleteMany({
    owner: user._id,
    credentialVersion: { $lte: user.credentialVersion },
  });
  return res.clearCookie(cookie, cookieOptions()).sendStatus(204);
});
