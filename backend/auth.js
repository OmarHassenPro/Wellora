import {
  createHmac,
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import nodemailer from "nodemailer";
import { z } from "zod";
import { config } from "./config.js";
import { HttpError, parse } from "./http.js";
import {
  canExportSpreadsheets,
  membership,
  simulationEnabled,
} from "./subscriptions.js";
import { Journal, Session, User } from "../database/models.js";
import { periodKey, today } from "../frontend/src/lib/core.js";
import { usernameHint, usernamePattern } from "../frontend/src/lib/username.js";
import { termsVersion } from "../frontend/src/lib/terms.js";

const scrypt = promisify(derive);
const cookie = "wellora_session";
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax",
  secure: config.production,
  path: "/",
});
export const clearSessionCookie = (res) =>
  res.clearCookie(cookie, cookieOptions());
const day = 86_400_000;
const newToken = () => randomBytes(32).toString("base64url");
const digest = (token) =>
  createHmac("sha256", config.secret).update(token).digest("hex");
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

export async function hashPassword(value) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await scrypt(value, salt, 64)).toString("hex")}`;
}

async function passwordMatches(value, hash) {
  const [salt, expected] = (
    hash || `${"0".repeat(32)}:${"0".repeat(128)}`
  ).split(":");
  const equal = timingSafeEqual(
    await scrypt(value, salt, 64),
    Buffer.from(expected, "hex"),
  );
  return Boolean(hash && equal);
}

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
    termsAcceptedVersion: user.termsAcceptedVersion ?? null,
    termsAcceptedAt: user.termsAcceptedAt ?? null,
    createdAt: user.createdAt?.toISOString().slice(0, 10),
  };
}

export async function memberState(user) {
  let journal = await Journal.findOneAndUpdate(
    { owner: user._id },
    {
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
  const { _id, owner, __v, createdAt, updatedAt, ...records } = journal;
  return {
    ...records,
    ...publicAccount(user),
    membership: membership(user),
    spreadsheetExports: canExportSpreadsheets(user),
    simulatedCheckout: simulationEnabled() && !user.demo && user.role === "user",
    firstName: records.profile?.firstName || user.firstName,
    lastName: records.profile?.lastName || user.lastName,
    onboarded: user.role === "admin" || records.onboarded,
  };
}

export async function requireUser(req, _res, next) {
  const token = req.cookies[cookie];
  if (!token || !/^[\w-]{43}$/.test(token))
    throw new HttpError(401, "Sign in to continue.");
  const session = await Session.findOne({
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

export function requireAdmin(req, _res, next) {
  if (req.user.role !== "admin")
    throw new HttpError(403, "Administrator access is required.");
  next();
}

async function signIn(req, res, user, remember) {
  const token = newToken();
  const maxAge = remember ? 30 * day : day;
  const previous = req.cookies[cookie];
  if (previous) await Session.deleteOne({ digest: digest(previous) });
  await Session.create({
    owner: user._id,
    digest: digest(token),
    expires: new Date(Date.now() + maxAge),
    credentialVersion: user.credentialVersion,
  });
  res.cookie(cookie, token, {
    ...cookieOptions(),
    ...(remember ? { maxAge } : {}),
  });
  return res.json({ user: await memberState(user) });
}

function resetMailer() {
  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_SECURE,
    SMTP_USER,
    SMTP_PASSWORD,
    RESET_FROM,
  } = process.env;
  if (
    !SMTP_HOST ||
    !RESET_FROM ||
    Boolean(SMTP_USER) !== Boolean(SMTP_PASSWORD)
  )
    return null;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === "true",
    requireTLS:
      SMTP_SECURE !== "true" &&
      !["localhost", "127.0.0.1", "::1"].includes(SMTP_HOST),
    ...(SMTP_USER ? { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } } : {}),
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
  });
  return { transport, from: RESET_FROM };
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

authRouter.post("/username-availability", usernameLimit, async (req, res) => {
  const candidate = parse(username, req.body?.username);
  const available =
    !reservedUsernames.has(candidate) &&
    !(await User.exists({ username: candidate }));
  res.set("Cache-Control", "no-store").json({ available });
});

authRouter.post("/register", authLimit, async (req, res) => {
  const input = parse(
    z.object({
      firstName,
      lastName: z.string().trim().max(80).optional(),
      username,
      email,
      password,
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

authRouter.get("/session", requireUser, async (req, res) =>
  res.json({ user: await memberState(req.user) }),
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
authRouter.post("/logout", async (req, res) => {
  if (req.cookies[cookie])
    await Session.deleteOne({ digest: digest(req.cookies[cookie]) });
  res.clearCookie(cookie, cookieOptions()).sendStatus(204);
});

authRouter.post("/forgot-password", recoveryLimit, async (req, res) => {
  const { email: address } = parse(z.object({ email }), req.body);
  const mailer = resetMailer();
  if (!mailer)
    throw new HttpError(
      503,
      "Password reset email is unavailable in this setup.",
    );
  const token = newToken();
  const now = new Date();
  const user = await User.findOneAndUpdate(
    {
      email: address,
      status: "active",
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
    const url = new URL(config.resetUrl);
    url.hash = new URLSearchParams({ token }).toString();
    void mailer.transport
      .sendMail({
        from: mailer.from,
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
      })
      .catch(async () => {
        console.error("Wellora password reset email delivery failed.");
        await User.updateOne(
          { _id: user._id, resetDigest: digest(token) },
          { $unset: { resetDigest: "", resetExpiry: "" } },
        ).catch(() =>
          console.error("Could not clear the undelivered reset request."),
        );
      });
  }
  return res
    .status(202)
    .json({
      message: "If an account can receive recovery email at that address, check its inbox and spam folder for a reset link and one-time code.",
    });
});

authRouter.post("/reset-password", recoveryLimit, async (req, res) => {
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
