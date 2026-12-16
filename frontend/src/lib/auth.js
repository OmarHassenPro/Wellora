// These checks protect the local demo UI. The future API must enforce its own sessions and permissions.
const iterations = 600000;
// Store the derivation scheme with credentials so incompatible formats can be detected.
const scheme = "pbkdf2-sha256-v1";
// Normalize identifiers separately from passwords, whose exact characters matter.
const normalize = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
// Use a fixed-width representation so leading zero bytes survive conversion.
const toHex = (bytes) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

// Prepare the registration fields before checking the account details.
export function registrationDetails(values) {
  const firstName = String(values.firstName ?? "").trim();
  const lastName = String(values.lastName ?? "").trim();
  const email = normalize(values.email);
  if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80)
    return {
      error: "Enter a first and last name of up to 80 characters each.",
    };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || email.length > 254)
    return { error: "Enter a valid email address." };
  if (typeof values.password !== "string" || values.password.length < 8)
    return { error: "Use a password with at least 8 characters." };
  return { firstName, lastName, email };
}

// This browser helper uses Web Crypto. Express handles server login separately.
async function derive(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  // Derive the same number of bits each time so stored hashes can be compared.
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

export async function createCredential(password) {
  // Generate a fresh salt for each credential, even for repeated passwords.
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { scheme, salt: toHex(salt), hash: await derive(password, salt) };
}

function hasCredential(account) {
  const credential = account?.passwordCredential;
  return (
    credential?.scheme === scheme &&
    /^[a-f0-9]{32}$/.test(credential.salt) &&
    /^[a-f0-9]{64}$/.test(credential.hash)
  );
}

// Resolve the session against the current user list to account for access changes.
export function sessionMember(users, id, adminEnabled) {
  const account = users.find((member) => member.id === id);
  if (account?.status !== "active") return null;
  if (account.role === "admin")
    return adminEnabled && account.id === "admin" ? account : null;
  return account.role === "user" &&
    (account.id === "demo" || hasCredential(account))
    ? account
    : null;
}

export function findAccount(users, identifier) {
  const key = normalize(identifier);
  if (!key) return null;
  // An email match takes priority over username aliases.
  const byEmail = users.find((member) => normalize(member.email) === key);
  if (byEmail) return byEmail;
  const aliases = users.filter((member) => normalize(member.username) === key);
  // Ambiguous aliases must not silently sign in the first matching account.
  return aliases.length === 1 ? aliases[0] : null;
}

export async function loginError(account, password, devAdminPassword) {
  // Use one failure message for both unknown accounts and incorrect passwords.
  const denied = "The email or password is incorrect.";
  if (!account || typeof password !== "string") return denied;
  if (account.role === "admin" && (!devAdminPassword || account.id !== "admin"))
    return denied;
  if (account.status !== "active") return "This local profile is suspended.";
  if (account.role === "admin")
    return password === devAdminPassword ? null : denied;
  if (account.role !== "user") return denied;
  if (account.id === "demo")
    return "Choose Explore demo to open Amine’s sample profile.";
  if (!hasCredential(account))
    return "This older demo profile has no saved password. Its records are kept on this browser. Create a new profile with another email to sign in.";
  const credential = account.passwordCredential;
  const salt = Uint8Array.from(credential.salt.match(/../g), (pair) =>
    parseInt(pair, 16),
  );
  return (await derive(password, salt)) === credential.hash ? null : denied;
}

// Extract the profile fields separately from credential data.
export function profileData(account) {
  if (!account) return null;
  const { passwordCredential, ...profile } = account;
  return profile;
}

// Check the active account before applying a caller-supplied change.
export function updateOwnAccount(users, id, adminEnabled, change) {
  const account = sessionMember(users, id, adminEnabled);
  if (!account) return users;
  const changes =
    typeof change === "function" ? change(profileData(account)) : change;
  const updated = { ...account, ...changes };
  for (const key of [
    "id",
    "email",
    "username",
    "role",
    "status",
    "passwordCredential",
  ])
    updated[key] = account[key];
  return users.map((member) => (member.id === id ? updated : member));
}
