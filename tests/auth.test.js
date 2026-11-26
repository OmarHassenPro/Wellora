import test from "node:test";
import assert from "node:assert/strict";
import {
  createCredential,
  findAccount,
  loginError,
  profileData,
  registrationDetails,
  sessionMember,
  updateOwnAccount,
} from "../frontend/src/lib/auth.js";

const details = {
  firstName: " Mariem ",
  lastName: " Ben Ali ",
  email: " MARIEM@EXAMPLE.COM ",
  password: "a practice password",
};
const member = {
  id: "member-a",
  role: "user",
  status: "active",
  username: "mariem",
  email: "mariem@example.com",
};
const admin = { id: "admin", role: "admin", status: "active" };

test("registration trims names, normalizes email and validates fields with no username", () => {
  assert.deepEqual(registrationDetails(details), {
    firstName: "Mariem",
    lastName: "Ben Ali",
    email: "mariem@example.com",
  });
  for (const invalid of [
    { email: "first@" },
    { email: "a b@example.com" },
    { firstName: " " },
    { lastName: "" },
    { password: "1234567" },
  ])
    assert.ok(registrationDetails({ ...details, ...invalid }).error);
});

test("member passwords use independent salts, verify after JSON storage and stay out of exports", async () => {
  const first = await createCredential(details.password);
  const second = await createCredential(details.password);
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  const account = JSON.parse(
    JSON.stringify({ ...member, passwordCredential: first }),
  );
  assert.equal(await loginError(account, details.password, null), null);
  assert.ok(await loginError(account, "wrong password", null));
  assert.equal(sessionMember([account], account.id, false), account);
  assert.equal("passwordCredential" in profileData(account), false);
});

test("email logins support case-insensitive identifiers and unambiguous legacy aliases", () => {
  assert.equal(findAccount([member], " MARIEM@example.com "), member);
  assert.equal(findAccount([member], "Mariem"), member);
  const duplicate = { ...member, id: "another", email: "mariem@example.org" };
  assert.equal(findAccount([member, duplicate], "mariem"), null);
});

test("legacy profiles and suspended members cannot log in or resume old sessions", async () => {
  assert.match(
    await loginError(member, details.password, null),
    /older demo profile/,
  );
  assert.equal(sessionMember([member], member.id, false), null);
  const suspended = { ...member, status: "suspended" };
  assert.match(
    await loginError(suspended, details.password, null),
    /suspended/,
  );
  assert.equal(sessionMember([suspended], member.id, true), null);
  const sample = { ...member, id: "demo" };
  assert.match(
    await loginError(sample, details.password, null),
    /Explore demo/,
  );
  assert.equal(sessionMember([sample], "demo", false), sample);
});

test("only the seeded development administrator can sign in and resume as an admin", async () => {
  assert.equal(await loginError(admin, "12345678", "12345678"), null);
  assert.ok(await loginError(admin, "wrong password", "12345678"));
  assert.ok(await loginError(admin, "12345678", null));
  assert.equal(sessionMember([admin], admin.id, false), null);
  assert.equal(sessionMember([admin], admin.id, true), admin);
  const pretend = { ...admin, id: "other" };
  assert.ok(await loginError(pretend, "12345678", "12345678"));
  assert.equal(sessionMember([pretend], pretend.id, true), null);
});

test("a profile update targets the session owner and preserves protected account fields", () => {
  const sample = { ...member, id: "demo", firstName: "Amine" };
  const users = [sample, member, admin];
  const changed = updateOwnAccount(users, "demo", false, {
    id: member.id,
    email: member.email,
    role: "admin",
    status: "suspended",
    firstName: "Ali",
    passwordCredential: {},
  });
  assert.equal(changed[0].id, sample.id);
  assert.equal(changed[0].role, "user");
  assert.equal(changed[0].status, "active");
  assert.equal(changed[0].passwordCredential, undefined);
  assert.equal(changed[0].firstName, "Ali");
  assert.equal(changed[1], member);
  assert.equal(changed[2], admin);
  assert.equal(
    updateOwnAccount(users, "missing", true, { role: "admin" }),
    users,
  );
});
