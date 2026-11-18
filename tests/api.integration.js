import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import { config, connectDatabase } from "../server/config.js";
import { createApp } from "../server/app.js";
import { User, Session, Journal } from "../server/models.js";
import { addDays, today } from "../src/lib/core.js";

let server;
let base;
const input = { firstName: "Test", username: "member", email: "member@example.com", password: "test-password", adult: true };
const mongoUrl = new URL(config.database);
mongoUrl.pathname = `/wellora_test_${randomUUID().replaceAll("-", "")}`;

before(async () => {
  config.secret = "local-integration-tests-only-session-secret";
  await connectDatabase(mongoUrl.toString());
  await Promise.all([User.init(), Session.init(), Journal.init()]);
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (server) server.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function request(path, body, session, headers = {}) {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(session ? { cookie: session.split(";")[0] } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, cookie: response.headers.get("set-cookie"), data: response.status === 204 ? null : await response.json() };
}

test("auth checks adult consent, case-insensitive identity, session privacy and expiration flags", async () => {
  assert.equal((await request("/auth/session")).status, 401);
  assert.equal((await request("/auth/register", { ...input, adult: false })).status, 400);
  const registration = await request("/auth/register", input);
  assert.equal(registration.status, 200, JSON.stringify(registration.data));
  assert.match(registration.cookie, /HttpOnly/);
  assert.doesNotMatch(registration.cookie, /Max-Age/);
  assert.equal(registration.data.user.onboarded, false);
  assert.equal(registration.data.user.passwordHash, undefined);
  assert.equal((await request("/auth/register", { ...input, email: "MEMBER@example.com" })).status, 409);
  assert.equal((await request("/auth/login", { identifier: input.username, password: "wrong" })).status, 401);
  const login = await request("/auth/login", { identifier: " MEMBER ", password: input.password, remember: true });
  assert.equal(login.status, 200);
  assert.match(login.cookie, /Max-Age=2592000/);
  assert.equal((await request("/auth/login", { identifier: "MEMBER@example.com", password: input.password })).status, 200);
  assert.equal((await request("/auth/logout", {}, login.cookie, { origin: "https://example.com" })).status, 403);
  assert.equal((await request("/auth/logout", {}, login.cookie)).status, 204);
  assert.equal((await request("/auth/session", undefined, login.cookie)).status, 401);
  await User.updateOne({ username: input.username }, { status: "suspended" });
  assert.equal((await request("/auth/session", undefined, registration.cookie)).status, 401);
});

test("Finish setup rejects minors and stores profile and targets across independent sessions", async () => {
  const member = { ...input, username: "adult-member", email: "adult@example.com" };
  const { cookie } = await request("/auth/register", member);
  const profile = {
    firstName: "Test", lastName: "Member", birthDate: "2012-01-01",
    sex: "female", height: 160, weight: 60, targetWeight: 60, targetDate: addDays(today(), 60), goal: "maintenance",
    activity: "light", diet: "Balanced", allergies: [], dislikes: "", budget: 120, stores: ["Carrefour"],
    storePolicy: "single", checkinFrequency: "weekly", checkinDay: "Friday", monthlyDay: 1,
    stepGoal: 8000, professionalGuidance: "", autoTargets: true,
  };
  assert.equal((await request("/profile/setup", { profile }, cookie)).status, 400);
  profile.birthDate = "2000-01-01";
  const ready = await request("/profile/setup", { profile }, cookie);
  assert.equal(ready.status, 200, JSON.stringify(ready.data));
  assert.equal(ready.data.user.onboarded, true);
  assert.equal(ready.data.user.goalHistory.length, 1);
  const second = await request("/auth/login", { identifier: member.email, password: member.password });
  assert.deepEqual(second.data.user.targets, ready.data.user.targets);
});
