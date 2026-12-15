import { createHmac, randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { config, connectDatabase } from "../backend/config.js";
import { createApp } from "../backend/app.js";
import { hashPassword } from "../backend/routes/auth.js";
import { signInDetails } from "../backend/services/accounts/session-device.js";
import {
  User,
  AiUsage,
  Session,
  Journal,
  IngredientLink,
  PhotoFile,
  Product,
  Recipe,
} from "../database/models.js";
import { ingredientKey } from "../backend/routes/catalogue.js";
import { addDays, today, weekStart } from "../frontend/src/lib/core.js";
import { termsVersion } from "../frontend/src/lib/terms.js";

let server;
let base;
const input = {
  firstName: "Test",
  username: "member",
  email: "member@example.com",
  password: "test-password",
  adult: true,
  termsVersion,
};
const testDb = `wellora_test_${randomBytes(10).toString("hex")}`;

before(async () => {
  config.secret = "local-integration-tests-only-session-secret";
  for (const key of ["GEMINI", "GROQ", "CLOUDFLARE", "OPENROUTER", "ZAI"])
    process.env[`${key}_ZERO_COST_CONFIRMED`] = "false";
  await connectDatabase(
    process.env.WELLORA_TEST_MONGODB_URI || config.database,
    { dbName: testDb },
  );
  assert.equal(mongoose.connection.name, testDb);
  await Promise.all([User.init(), Session.init(), Journal.init()]);
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (server) server.close();
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === testDb)
      await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
});

async function request(path, body, session, headers = {}, method) {
  const response = await fetch(base + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(session ? { cookie: session.split(";")[0] } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    cookie: response.headers.get("set-cookie"),
    data: response.status === 204 ? null : await response.json(),
  };
}

async function fixtureSession(user, metadata = {}) {
  const token = randomBytes(32).toString("base64url");
  await Session.create({
    owner: user._id,
    credentialVersion: user.credentialVersion,
    digest: createHmac("sha256", config.secret).update(token).digest("hex"),
    expires: new Date(Date.now() + 5 * 60_000),
    ...metadata,
  });
  return `wellora_session=${token}`;
}

test("achievements persist in the owner's journal and the recipe editor requires Pro", async () => {
  const member = await User.create({
    firstName: "Progress test",
    username: "progress-feature-check",
    email: "progress-feature-check@example.com",
    passwordHash: await hashPassword(input.password),
  });
  const session = await fixtureSession(member);
  assert.equal((await request("/recipe-variations/WEL-L-001/options")).status, 401);
  assert.equal((await request("/recipe-variations/WEL-L-001/options", undefined, session)).status, 403);
  const start = (await request("/auth/session", undefined, session)).data.user;
  const logged = await request("/records/food", {
    revision: start.revision, date: today(), slot: "Lunch", mode: "manual", name: "Soup",
    nutrition: { calories: 325, protein: 17, carbs: 49, fat: 7 },
  }, session);
  assert.equal(logged.status, 200);
  assert.deepEqual(logged.data.user.progression.awards, [{ id: "food-1", date: today() }]);
  const saved = await Journal.findOne({ owner: member._id }).lean();
  assert.equal(saved.progression.stage, 1);
  const resumed = await request("/auth/session", undefined, session);
  assert.deepEqual(resumed.data.user.progression, logged.data.user.progression);
  const pick = { badges: ["food-1"], revision: resumed.data.user.revision };
  assert.equal((await request("/records/displayed-badges", { ...pick, badges: ["food-3"] }, session)).status, 422);
  assert.equal((await request("/records/displayed-badges", { ...pick, badges: ["food-1", "food-1"] }, session)).status, 422);
  const displayed = await request("/records/displayed-badges", pick, session);
  assert.equal(displayed.status, 200);
  assert.deepEqual((await request("/auth/session", undefined, session)).data.user.displayedBadges, ["food-1"]);
  const reset = await request("/records/displayed-badges", { badges: null, revision: displayed.data.user.revision }, session);
  assert.equal(reset.status, 200);
  assert.equal(reset.data.user.displayedBadges, null);
});

test("personal members can rename once for free, use checkout or Pro, and change their password", async () => {
  const previousBillingMode = process.env.BILLING_ALLOW_SIMULATION;
  process.env.BILLING_ALLOW_SIMULATION = "true";
  try {
    const user = await User.create({
      firstName: "Identity test",
      username: "identity-test",
      email: "identity@example.com",
      passwordHash: await hashPassword(input.password),
    });
    const sessions = await Promise.all([fixtureSession(user), fixtureSession(user)]);
    const [cookie] = sessions;
    const rename = (username, confirmPurchase) =>
      request("/auth/change-username", { username, confirmPurchase }, cookie);
    assert.equal((await request("/auth/session", undefined, cookie)).data.user.usernameChange.priceMillimes, 0);
    assert.equal((await rename("admin")).status, 409);
    const renamed = await rename("New-Identity");
    assert.equal(renamed.status, 200);
    assert.equal(renamed.data.user.username, "new-identity");
    assert.equal(renamed.data.user.usernameChange.priceMillimes, 990);
    assert.equal(renamed.data.user.usernameChange.currency, "TND");
    assert.equal((await rename("new-identity")).status, 400);
    assert.equal((await rename("paid-identity")).status, 402);
    const paid = await rename("paid-identity", true);
    assert.equal(paid.status, 200);
    const receipt = (await User.findById(user._id)).usernameChangePurchase;
    assert.equal(receipt.amountMillimes, 990);
    assert.equal(receipt.currency, "TND");
    assert.equal((await request("/billing/simulate", { plan: "monthly" }, cookie)).status, 200);
    assert.ok((await request("/auth/session", undefined, cookie)).data.user.usernameChange.nextFreeAt);
    assert.equal((await rename("pro-identity")).status, 402);
    await User.updateOne({ _id: user._id }, { usernameChangedAt: new Date(Date.now() - 7 * 86400000 - 1000) });
    const pro = await rename("pro-identity");
    assert.equal(pro.status, 200);
    assert.ok(pro.data.user.usernameChange.nextFreeAt);
    assert.equal((await rename("another-identity")).status, 402);
    const updatePassword = (currentPassword, newPassword) =>
      request("/auth/change-password", { currentPassword, newPassword }, cookie);
    assert.equal((await updatePassword("wrong-password", "new-test-password")).status, 400);
    assert.equal((await updatePassword(input.password, input.password)).status, 400);
    const updated = await updatePassword(input.password, "new-test-password");
    assert.equal(updated.status, 200);
    const revoked = await request("/auth/sessions/revoke", { grant: updated.data.signOutGrant }, cookie);
    assert.equal(revoked.status, 204);
    assert.match(revoked.cookie, /wellora_session=;/);
    for (const session of sessions)
      assert.equal((await request("/auth/session", undefined, session)).status, 401);
    assert.equal(await Session.countDocuments({ owner: user._id }), 0);
  } finally {
    if (previousBillingMode === undefined) delete process.env.BILLING_ALLOW_SIMULATION;
    else process.env.BILLING_ALLOW_SIMULATION = previousBillingMode;
  }
});

test("sign-in sessions require a fresh password and support targeted and all-device sign-out", async () => {
  const account = await User.create({
    firstName: "Session review",
    username: "session-review",
    email: "review@example.com",
    passwordHash: await hashPassword(input.password),
  });
  const [cookie, second] = await Promise.all([
    fixtureSession(account, { device: "Microsoft Edge on Windows", location: "Local network" }),
    fixtureSession(account, { device: "Safari on iOS", location: "Tunis, Tunisia" }),
  ]);

  const review = (password, session = cookie) =>
    request("/auth/sessions", { password }, session);
  const revoke = (grant, sessionId, session = cookie) =>
    request("/auth/sessions/revoke", { grant, sessionId }, session);
  assert.equal((await review(input.password, "")).status, 401);
  assert.equal((await review(undefined)).status, 400);
  assert.equal((await review("incorrect")).status, 400);
  const before = (await review(input.password)).data;
  assert.equal(before.sessions.length, 2);
  assert.equal(before.sessions.filter((entry) => entry.current).length, 1);
  const current = before.sessions.find((entry) => entry.current);
  const other = before.sessions.find((entry) => !entry.current);
  assert.match(current.device, /Edge.*Windows/i);
  assert.match(other.device, /Safari.*iOS/i);
  assert.equal(current.location, "Local network");
  assert.ok(Date.parse(current.signedInAt));
  assert.deepEqual(Object.keys(current).sort(), ["current", "device", "id", "location", "signedInAt"]);
  assert.equal((await revoke(before.grant, current.id, second)).status, 403);

  const nextPassword = "different-session-password";
  const changed = await request("/auth/change-password", {
    currentPassword: input.password,
    newPassword: nextPassword,
  }, cookie);
  assert.equal(changed.status, 200);
  assert.equal(changed.cookie, null);
  assert.equal((await request("/auth/session", undefined, second)).status, 200);
  assert.equal((await review(input.password)).status, 400);
  assert.equal((await revoke(before.grant, other.id)).status, 403);
  assert.equal((await revoke(changed.data.signOutGrant, other.id)).status, 403);
  const after = (await review(nextPassword)).data;
  const revoked = await revoke(after.grant, other.id);
  assert.equal(revoked.status, 200);
  assert.deepEqual(revoked.data.sessions, [current]);
  assert.equal((await request("/auth/session", undefined, second)).status, 401);
  assert.equal((await request("/auth/session", undefined, cookie)).status, 200);

  const newest = await fixtureSession(account);
  assert.equal((await revoke(changed.data.signOutGrant)).status, 204);
  for (const session of [cookie, newest])
    assert.equal((await request("/auth/session", undefined, session)).status, 401);
});

test("sign-in location uses Render's visitor IP and skips its internal proxy", async () => {
  const oldRender = process.env.RENDER;
  const headers = {
    "cf-connecting-ip": "41.226.1.1",
    "x-forwarded-for": "10.0.0.1, 41.226.1.1, 10.0.0.2",
  };
  const req = { ip: "10.0.0.3", get: (name) => headers[name] };
  process.env.RENDER = "true";
  try {
    assert.match((await signInDetails(req)).location, /Tunisia$/);
    delete headers["cf-connecting-ip"];
    assert.match((await signInDetails(req)).location, /Tunisia$/);
    delete headers["x-forwarded-for"];
    assert.equal((await signInDetails(req)).location, undefined);
  } finally {
    if (oldRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = oldRender;
  }
});

test("auth checks adult consent, case-insensitive identity, session privacy and expiration flags", async () => {
  assert.equal((await request("/auth/session")).status, 401);
  assert.equal(
    (await request("/auth/register", { ...input, adult: false })).status,
    400,
  );
  assert.equal((await request("/auth/register", { ...input, termsVersion: undefined })).status, 400);
  const registration = await request("/auth/register", input);
  assert.equal(registration.data.user.termsAcceptedVersion, termsVersion);
  assert.ok(registration.data.user.termsAcceptedAt);
  assert.equal(registration.status, 200, JSON.stringify(registration.data));
  const token = registration.cookie.split(";")[0].slice("wellora_session=".length);
  const claims = jwt.verify(token, config.secret, {
    algorithms: ["HS256"], issuer: "wellora", audience: "wellora-web",
  });
  assert.equal(claims.exp - claims.iat, 86400);
  assert.ok(claims.jti && claims.sub);
  assert.equal((await request("/auth/session", undefined, registration.cookie)).status, 200);
  assert.match(registration.cookie, /HttpOnly/);
  assert.doesNotMatch(registration.cookie, /Max-Age/);
  assert.equal(registration.data.user.onboarded, false);
  assert.equal(registration.data.user.passwordHash, undefined);
  for (const [username, available] of [
    [" MEMBER ", false],
    ["aDmiN", false],
    ["new-user", true],
  ]) {
    const checked = await request("/auth/username-availability", { username });
    assert.equal(checked.status, 200);
    assert.deepEqual(checked.data, { available });
  }
  assert.equal(
    (await request("/auth/username-availability", { username: "a@" })).status,
    400,
  );
  assert.equal(
    (await request("/auth/register", { ...input, email: "MEMBER@example.com" }))
      .status,
    409,
  );
  assert.equal(
    (
      await request("/auth/login", {
        identifier: input.username,
        password: "wrong",
      })
    ).status,
    401,
  );
  const login = await request("/auth/login", {
    identifier: " MEMBER ",
    password: input.password,
    remember: true,
  });
  assert.equal(login.status, 200);
  assert.match(login.cookie, /Max-Age=2592000/);
  assert.equal(
    (
      await request("/auth/login", {
        identifier: "MEMBER@example.com",
        password: input.password,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/auth/logout", {}, login.cookie, {
        origin: "https://example.com",
      })
    ).status,
    403,
  );
  assert.equal((await request("/auth/logout", {}, login.cookie)).status, 204);
  assert.equal(
    (await request("/auth/session", undefined, login.cookie)).status,
    401,
  );
  await User.updateOne({ username: input.username }, { status: "suspended" });
  assert.equal(
    (await request("/auth/session", undefined, registration.cookie)).status,
    401,
  );
});

test("Finish setup rejects minors and stores profile and targets across independent sessions", async () => {
  const member = {
    ...input,
    username: "adult-member",
    email: "adult@example.com",
  };
  const { cookie } = await request("/auth/register", member);
  const profile = {
    firstName: "Test",
    lastName: "Member",
    birthDate: "2012-01-01",
    sex: "female",
    height: 160,
    weight: 60,
    targetWeight: 60,
    targetDate: addDays(today(), 60),
    goal: "maintenance",
    activity: "light",
    diet: "Balanced",
    allergies: [],
    dislikes: "",
    budget: 120,
    stores: ["Carrefour"],
    storePolicy: "single",
    checkinFrequency: "weekly",
    checkinDay: "Friday",
    monthlyDay: 1,
    stepGoal: 8000,
    professionalGuidance: "",
    autoTargets: true,
  };
  assert.equal(
    (await request("/profile/setup", { profile }, cookie)).status,
    400,
  );
  profile.birthDate = "2000-01-01";
  const ready = await request("/profile/setup", { profile }, cookie);
  assert.equal(ready.status, 200, JSON.stringify(ready.data));
  assert.equal(ready.data.user.onboarded, true);
  assert.equal(ready.data.user.goalHistory.length, 1);
  const second = await request("/auth/login", {
    identifier: member.email,
    password: member.password,
  });
  assert.deepEqual(second.data.user.targets, ready.data.user.targets);
});

test("planning, whole packs and purchase retries use private, atomic MongoDB records", async () => {
  const member = {
    ...input,
    username: "planner-member",
    email: "planner@example.com",
  };
  const login = await request("/auth/register", member);
  const owner = login.data.user.id;
  const auth = login.cookie;
  const week = addDays(weekStart(), 7);
  assert.equal(
    (
      await request(
        "/planner/choices",
        { date: week, slot: "Breakfast", servings: 1 },
        auth,
      )
    ).status,
    422,
  );
  const part = {
    ingredient_id: "fixture-oats",
    nutrition_calculation_weight_g: 600,
    name: "Oats",
    unit: "g",
    quantity: 600,
    weight_basis: "as sold",
    known_allergens: [],
    reference_nutrients_per_100g: {
      calories_kcal: 100,
      protein_g: 4,
      carbohydrates_g: 15,
      fat_g: 3,
    },
  };
  const key = ingredientKey(part);
  const raw = {
    name: "Fixture porridge",
    meal_type: "breakfast",
    emoji: "🥣",
    country_of_origin: { country: "Tunisia" },
    cultural_background: { paragraph: "Synthetic test story." },
    yield: { servings: 1 },
    prep_time_minutes: 5,
    cook_time_minutes: 5,
    ingredients: [part],
    instructions: [{ text: "Cook." }],
    dietary_tags: ["vegan"],
    known_allergens: [],
    nutrition_per_serving: {
      calories_kcal: 600,
      protein_g: 25,
      carbohydrates_g: 90,
      fat_g: 19,
    },
    suggested_portions: { maintenance: { servings_of_base_portion: 1 } },
  };
  await Recipe.create({
    recipeId: "WEL-B-003",
    name: raw.name,
    mealType: raw.meal_type,
    raw,
    contentVersion: "fixture",
  });
  await Product.create({
    sourceId: "fixture",
    store: "Carrefour",
    name: "Fixture pack",
    price: { millimes: 6250, unit: "g", quantity: 500, kind: "site" },
  });
  await IngredientLink.create({
    key,
    ingredientId: part.ingredient_id,
    unit: part.unit,
    status: "reviewed_basis",
    candidates: [
      {
        status: "reviewed_basis",
        productId: "fixture",
        allergensVerified: false,
      },
    ],
  });
  await Journal.updateOne(
    { owner },
    {
      $set: {
        onboarded: true,
        profile: {
          diet: "Balanced",
          stores: ["Carrefour"],
          storePolicy: "single",
          budget: 10,
          goal: "maintenance",
          dislikes: "",
        },
        targets: { calories: 2400, protein: 100, carbs: 290, fat: 80 },
      },
    },
  );
  const millet = {...part, ingredient_id:"fixture-millet", name:"Millet"};
  const alternate = await Recipe.create({ recipeId:"WEL-B-004", name:"Millet bowl", mealType:raw.meal_type, raw:{...raw, name:"Millet bowl", ingredients:[millet]}, contentVersion:"fixture" });
  const alternateLink = await IngredientLink.create({key:ingredientKey(millet), ingredientId:millet.ingredient_id, unit:"g", status:"reviewed_basis", candidates:[{status:"reviewed_basis", productId:"fixture", allergensVerified:false}]});
  await User.updateOne({ _id: owner }, { $set: {subscription: {id:"lifetime", startedAt:new Date()}} });
  try {
    const options = await request("/recipe-variations/WEL-B-003/options", undefined, auth);
    assert.equal(options.status, 200, JSON.stringify(options.data));
    const alternative = options.data.ingredients[0].alternatives.find((row) => row.key === ingredientKey(millet));
    assert.ok(alternative, "A priceable, same-unit replacement outside the suggested groups should be selectable");
    const swapped = await request("/recipe-variations/preview", {recipeId:"WEL-B-003", servings:1, edits:[{index:0,key:alternative.key}]}, auth);
    assert.equal(swapped.status, 503, JSON.stringify(swapped.data));
    const edit = {index:0, key:options.data.ingredients[0].key, scale:0.5};
    const changed = await request("/recipe-variations/preview", {recipeId:"WEL-B-003", servings:1, edits:[edit]}, auth);
    // Providers are disabled here. A valid amount change reaches the AI availability check.
    assert.equal(changed.status, 503, JSON.stringify(changed.data));
    const empty = await request("/recipe-variations/preview", {recipeId:"WEL-B-003", servings:1, edits:[{index:0,key:null}]}, auth);
    assert.equal(empty.status, 422);
  } finally {
    await Promise.all([alternate.deleteOne(), alternateLink.deleteOne(), User.updateOne({ _id: owner }, { $unset: {subscription:1} })]);
  }
  const batch = await request(
    "/shopping/pantry",
    { key, unit: "g", quantity: 200, expiry: "", revision: 0 },
    auth,
  );
  assert.equal(batch.status, 200, JSON.stringify(batch.data));
  const recipePrice = await request(
    "/catalogue/recipes/WEL-B-003/price?servings=1", undefined, auth,
  );
  assert.equal(recipePrice.status, 200, JSON.stringify(recipePrice.data));
  assert.equal(recipePrice.data.checkout, 6250);
  assert.equal(recipePrice.data.servingCost, 7500);
  assert.equal(recipePrice.data.pantrySavings, 6250);
  assert.equal(recipePrice.data.lines[0].pantryUsed, 200);
  const entry = {
    date: week,
    slot: "Breakfast",
    recipeId: "WEL-B-003",
    servings: 1,
  };
  const choices = await request("/planner/choices", entry, auth);
  assert.equal(choices.status, 200);
  assert.deepEqual(choices.data.recipeIds, [entry.recipeId]);
  const generate = {
    week,
    days: 1,
    slots: ["Breakfast"],
    repeat: true,
    weeklyBudget: 70_000,
    people: 2,
  };
  const freePlan = await request("/planner/preview", generate, auth);
  assert.equal(freePlan.status, 200, JSON.stringify(freePlan.data));
  assert.equal(freePlan.data.picks[0].recipeId, entry.recipeId);
  await Recipe.create({
    recipeId: "WEL-B-004", name: "Alternative porridge", mealType: "breakfast",
    raw: { ...raw, name: "Alternative porridge" }, contentVersion: "alternative",
  });
  try {
    const switched = await request("/planner/preview", {
      ...generate, picks: freePlan.data.picks, replace: freePlan.data.picks[0],
    }, auth);
    assert.equal(switched.status, 200, JSON.stringify(switched.data));
    assert.equal(switched.data.picks[0].recipeId, "WEL-B-004");
  } finally {
    await Recipe.deleteOne({ recipeId: "WEL-B-004" });
  }
  const preview = await request("/planner/entry/preview", entry, auth);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.quote.items[0].count, 1);
  assert.equal(preview.data.quote.items[0].needed, 400);
  assert.equal(preview.data.quote.totals.total, 6250);
  const over = await request(
    "/planner/entry",
    { ...entry, servings: 2, revision: preview.data.revision },
    auth,
  );
  assert.equal(over.status, 422);
  assert.equal(over.data.details.shortfall, 2500);
  const saved = await request(
    "/planner/entry",
    { ...entry, revision: preview.data.revision },
    auth,
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const item = saved.data.user.shopping.items[0];
  assert.deepEqual(item.mealUses.map(({ name, required, pantry, toBuy }) => ({ name, required, pantry, toBuy })), [
    { name: "Fixture porridge", required: 600, pantry: 200, toBuy: 400 },
  ]);
  assert.equal(item.purchaseQuantity - item.needed, 100);
  const buy = {
    id: item.id,
    requestId: randomUUID(),
    count: 1,
    actualCost: 6250,
    addPantry: true,
    revision: saved.data.user.revision,
  };
  assert.equal(
    (await request("/shopping/purchase", { ...buy, actualCost: 11000 }, auth))
      .status,
    422,
  );
  const purchased = await request("/shopping/purchase", buy, auth);
  assert.equal(purchased.status, 200, JSON.stringify(purchased.data));
  const retry = await request("/shopping/purchase", buy, auth);
  assert.equal(retry.status, 200);
  assert.equal(
    retry.data.user.pantry.reduce((sum, row) => sum + row.quantity, 0),
    700,
  );
  assert.equal(retry.data.user.shopping.totals.actual, 6250);
  const second = await request("/auth/login", {
    identifier: member.email,
    password: member.password,
  });
  assert.deepEqual(second.data.user.pantry, retry.data.user.pantry);
  const plannedToday = {
    ...saved.data.user.plan[0],
    id: "fixture-today",
    date: today(),
  };
  await Journal.updateOne({ owner }, { $push: { plan: plannedToday } });
  const eaten = {
    id: randomUUID(),
    mode: "recipe",
    planId: plannedToday.id,
    recipeId: plannedToday.recipeId,
    date: plannedToday.date,
    slot: plannedToday.slot,
    servings: 1,
    deduct: true,
    revision: retry.data.user.revision,
  };
  const skip = { id: plannedToday.id, skipped: true, revision: eaten.revision };
  const skipResult = await request("/planner/entry/skip", skip, auth);
  assert.equal(skipResult.status, 200, JSON.stringify(skipResult.data));
  assert.equal(skipResult.data.user.plan.find(({ id }) => id === plannedToday.id).skipped, true);
  assert.equal((await request("/records/food", { ...eaten, revision: skipResult.data.user.revision }, auth)).status, 422);
  const restored = await request("/planner/entry/skip", { ...skip, skipped: false, revision: skipResult.data.user.revision }, auth);
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  assert.equal(restored.data.user.plan.find(({ id }) => id === plannedToday.id).skipped, false);
  eaten.revision = restored.data.user.revision;
  const firstMeal = await request("/records/food", eaten, auth);
  assert.equal(firstMeal.status, 200, JSON.stringify(firstMeal.data));
  const mealRetry = await request("/records/food", eaten, auth);
  assert.equal(mealRetry.status, 200);
  assert.equal(mealRetry.data.user.logs.length, 1);
  assert.equal(mealRetry.data.user.logs[0].foods[0].quantity, 600);
  assert.equal(
    mealRetry.data.user.pantry.reduce((sum, row) => sum + row.quantity, 0),
    100,
  );
  const other = await request("/auth/register", {
    ...input,
    username: "different",
    email: "different@example.com",
  });
  assert.equal(
    (await request("/shopping/purchase", buy, other.cookie)).status,
    404,
  );
  assert.equal(other.data.user.pantry.length, 0);
  const upgrade = await request("/billing/simulate", { plan: "monthly" }, auth);
  assert.equal(upgrade.status, 200);
  const noBudget = await request(
    "/planner/preview",
    { ...generate, weeklyBudget: undefined },
    auth,
  );
  assert.equal(noBudget.status, 400);
  const overBudget = await request(
    "/planner/preview",
    { ...generate, weeklyBudget: 1 },
    auth,
  );
  assert.equal(overBudget.status, 422);
  assert.ok(overBudget.data.details.knownCost > 1);
  const generated = await request("/planner/preview", generate, auth);
  assert.equal(generated.status, 200, JSON.stringify(generated.data));
  assert.equal(generated.data.entries.length, 1);
  assert.equal(generated.data.quote.budget, 70_000);
  const forOne = await request(
    "/planner/preview",
    { ...generate, people: 1 },
    auth,
  );
  assert.ok(
    generated.data.entries[0].servings > forOne.data.entries[0].servings,
  );
  await Journal.updateOne(
    { owner },
    { $set: { "profile.allergies": ["soy"] } },
  );
  assert.equal(
    (await request("/planner/preview", { ...generate }, auth)).status,
    422,
  );
  await Journal.updateOne({ owner }, { $set: { "profile.allergies": [] } });
  await Product.updateOne({ sourceId: "fixture" }, { $set: { active: false } });
  const incomplete = await request(
    "/planner/entry/preview",
    { ...entry, date: addDays(week, 1) },
    auth,
  );
  assert.equal(incomplete.status, 422);
  assert.deepEqual(incomplete.data.details.missing, ["Oats"]);
  assert.deepEqual(
    (
      await request(
        "/planner/choices",
        { ...entry, date: addDays(week, 1) },
        auth,
      )
    ).data.recipeIds,
    [],
  );
  assert.deepEqual(
    (await request("/catalogue/recipes", undefined, auth)).data.pricedRecipeIds,
    [],
  );
  assert.equal(
    (
      await request(
        "/planner/entry",
        {
          ...entry,
          date: addDays(week, 1),
          revision: mealRetry.data.user.revision,
          acceptPartial: true,
        },
        auth,
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await request(
        "/shopping/custom",
        {
          name: "Unknown price",
          count: 1,
          unitPrice: null,
          revision: mealRetry.data.user.revision,
        },
        auth,
      )
    ).status,
    422,
  );
  const removed = await request(
    "/planner/entry/remove",
    {
      id: saved.data.user.plan[0].id,
      revision: mealRetry.data.user.revision,
    },
    auth,
  );
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  assert.equal(
    removed.data.user.plan.some(
      (item) => item.id === saved.data.user.plan[0].id,
    ),
    false,
  );
  assert.equal(
    removed.data.user.plan.some((item) => item.id === plannedToday.id),
    true,
  );

  const preserved = [
    { ...plannedToday, id: "unchosen-slot", date: week, slot: "Snack" },
    { ...plannedToday, id: "unchosen-day", date: addDays(week, 1) },
  ];
  await Journal.updateOne(
    { owner },
    { $push: { plan: { $each: preserved } }, $set: { "profile.budget": 120 } },
  );
  await Product.updateOne({ sourceId: "fixture" }, { $set: { active: true } });
  const scope = { week, days: 1, slots: ["Breakfast"], weeklyBudget: 70_000 };
  const scopedPreview = await request("/planner/preview", scope, auth);
  assert.equal(scopedPreview.status, 200, JSON.stringify(scopedPreview.data));
  for (const entry of preserved) {
    assert.ok(scopedPreview.data.entries.some((row) => row.id === entry.id));
  }
  await Product.updateOne(
    { sourceId: "fixture" },
    { $set: { "price.millimes": 6350 } },
  );
  try {
    const outdated = await request(
      "/planner/apply",
      {
        ...scope,
        revision: scopedPreview.data.revision,
        checkoutVersion: scopedPreview.data.checkoutVersion,
      },
      auth,
    );
    assert.equal(outdated.status, 409);
    const latest = await request("/planner/preview", scope, auth);
    const applied = await request(
      "/planner/apply",
      {
        ...scope,
        revision: latest.data.revision,
        checkoutVersion: latest.data.checkoutVersion,
      },
      auth,
    );
    assert.equal(applied.status, 200, JSON.stringify(applied.data));
    assert.equal(applied.data.user.shopping.budget, 70_000);
    assert.equal(applied.data.user.profile.budget, 120);
    const refreshed = await request(
      "/shopping/refresh",
      { revision: applied.data.user.revision },
      auth,
    );
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.data));
    assert.equal(refreshed.data.user.shopping.budget, 70_000);
    for (const entry of preserved) {
      assert.ok(applied.data.user.plan.some((row) => row.id === entry.id));
    }
  } finally {
    await Product.updateOne(
      { sourceId: "fixture" },
      { $set: { "price.millimes": 6250 } },
    );
  }
  await User.updateOne(
    { _id: owner },
    { $set: { "subscription.expiresAt": new Date(0), "subscription.autoRenew": false } },
  );
  assert.equal((await request("/planner/preview", scope, auth)).status, 200);
  await Journal.updateOne(
    { owner },
    {
      $set: {
        planNeedsReview: true,
        goalHistory: [{ id: "updated-goal" }],
        targetHistory: [{ id: "updated-target" }],
      },
    },
  );
  const afterExpiry = await request("/auth/session", undefined, auth);
  assert.equal(afterExpiry.data.user.membership.tier, "free");
  const upcoming = afterExpiry.data.user.plan.filter(
    (meal) => meal.date >= week,
  );
  assert.ok(upcoming.length > 1);
  let revision = afterExpiry.data.user.revision;
  for (const [index, meal] of upcoming.entries()) {
    const reviewed = await request(
      "/planner/entry",
      { ...meal, revision },
      auth,
    );
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.data));
    assert.equal(
      reviewed.data.user.planNeedsReview,
      index < upcoming.length - 1,
    );
    revision = reviewed.data.user.revision;
  }
  const cook = upcoming.find((meal) => meal.date === week);
  await Journal.updateOne({ owner, "plan.id": cook.id }, { $set: { "plan.$.extra": 1 } });
  const leftover = await request("/planner/leftovers", {
    source: cook.id, date: addDays(week, 2), slot: "Dinner", servings: 1, revision,
  }, auth);
  assert.equal(leftover.status, 200, JSON.stringify(leftover.data));
  assert.ok(leftover.data.user.plan.some((row) => row.leftoverFrom === cook.id));
  const remaining = leftover.data.user.shopping.items.find((row) => row.id && row.needed);
  assert.ok(remaining);
  const synced = await request("/shopping/checklist", {
    account: String(owner), week, changes: [{ id: remaining.id, checked: true }],
  }, auth);
  assert.equal(synced.status, 200, JSON.stringify(synced.data));
  assert.deepEqual(synced.data.checked, [remaining.id]);
  const memberState = (await request("/auth/session", undefined, auth)).data.user;
  const note = await request("/records/recipe-note", {
    recipeId: cook.recipeId, text: "Use less oil next time", revision: memberState.revision,
  }, auth);
  assert.equal(note.status, 200, JSON.stringify(note.data));
  assert.equal(note.data.user.recipeNotes[0].text, "Use less oil next time");
  const repeat = { week: addDays(week, 7), source: week, people: 2, weeklyBudget: 120000 };
  const repeated = await request("/planner/repeat/preview", repeat, auth);
  assert.equal(repeated.status, 200, JSON.stringify(repeated.data));
  assert.ok(repeated.data.entries.every((row) => row.servings === 2 && !row.leftoverFrom));
  const repeatSaved = await request("/planner/repeat/apply", {
    ...repeat, revision: repeated.data.revision, checkoutVersion: repeated.data.checkoutVersion,
  }, auth);
  assert.equal(repeatSaved.status, 200, JSON.stringify(repeatSaved.data));

  const review = { id: eaten.id, rating: "like", ingredient: "fixture-oats", revision: repeatSaved.data.user.revision };
  assert.equal((await request("/records/meal-review", { ...review, ingredient: "other-food" }, auth)).status, 422);
  const rated = await request("/records/meal-review", review, auth);
  assert.equal(rated.status, 200, JSON.stringify(rated.data));
  assert.equal(rated.data.user.mealReviews[0].recipeId, cook.recipeId);
  assert.deepEqual((await request("/auth/session", undefined, auth)).data.user.mealReviews, rated.data.user.mealReviews);
  assert.ok(!(await request("/auth/session", undefined, other.cookie)).data.user.mealReviews?.length);

  const skipped = await request("/planner/repair/preview", { id: cook.id, reason: "missed" }, auth);
  assert.equal(skipped.status, 200, JSON.stringify(skipped.data));
  assert.equal(skipped.data.changes[0].after, null);
  assert.ok(skipped.data.changes.some((row) => row.fresh));
  assert.equal(skipped.data.paid, 6250);
  const unchanged = (await request("/auth/session", undefined, auth)).data.user;
  assert.ok(unchanged.plan.some(({ id }) => id === cook.id));
  assert.equal((await request("/planner/repair", { id: cook.id, reason: "out", revision: skipped.data.revision, checkoutVersion: skipped.data.checkoutVersion }, auth)).status, 409);

  const quick = { ...raw, name: "Fixture quick oats", prep_time_minutes: 2, cook_time_minutes: 6 };
  await Recipe.create({ recipeId: "WEL-B-740", name: quick.name, mealType: quick.meal_type, raw: quick, contentVersion: "fixture-quick" });
  const repairInput = { id: cook.id, reason: "quick" };
  const tailored = await request("/planner/repair/preview", repairInput, auth);
  assert.equal(tailored.status, 200, JSON.stringify(tailored.data));
  assert.ok(tailored.data.changes.every((row) => row.after === quick.name), JSON.stringify(tailored.data.changes));
  const repaired = await request("/planner/repair", {
    ...repairInput, revision: tailored.data.revision, checkoutVersion: tailored.data.checkoutVersion,
  }, auth);
  assert.equal(repaired.status, 200, JSON.stringify(repaired.data));
  assert.equal(repaired.data.user.shopping.totals.actual, 6250);
  assert.deepEqual(repaired.data.user.pantry, unchanged.pantry);
  assert.ok(repaired.data.user.plan.some((row) => row.leftoverFrom === cook.id && row.snapshot.name === quick.name));
  assert.equal((await request("/planner/repair/preview", { id: plannedToday.id, reason: "out" }, auth)).status, 422);
  const missedInput = { id: cook.id, reason: "out" };
  const reviewSkip = await request("/planner/repair/preview", missedInput, auth);
  assert.equal(reviewSkip.status, 200, JSON.stringify(reviewSkip.data));
  const appliedSkip = await request("/planner/repair", {
    ...missedInput, revision: reviewSkip.data.revision, checkoutVersion: reviewSkip.data.checkoutVersion,
  }, auth);
  assert.equal(appliedSkip.status, 200, JSON.stringify(appliedSkip.data));
  assert.ok(!appliedSkip.data.user.plan.some((row) => row.id === cook.id || row.leftoverFrom === cook.id));
  assert.ok(appliedSkip.data.user.plan.some((row) => row.date === addDays(week, 2) && row.snapshot.name === quick.name));
});

test("shopping reprices catalogue items and carries past receipts into history", async () => {
  const session = await request("/auth/register", {
    ...input,
    username: "shopper-member",
    email: "shopper@example.com",
  });
  const auth = session.cookie;
  const owner = session.data.user.id;
  const product = await Product.create({
    sourceId: "receipt-product",
    store: "Monoprix",
    name: "Synthetic 250 g pack",
    price: { millimes: 3000, unit: "g", quantity: 250, kind: "site" },
  });
  await Journal.updateOne(
    { owner },
    {
      $set: {
        profile: { stores: ["Carrefour", "Monoprix"], storePolicy: "single" },
      },
    },
  );
  const added = await request(
    "/shopping/custom",
    {
      name: product.name,
      productId: product.sourceId,
      count: 2,
      unitPrice: null,
      revision: session.data.user.revision,
    },
    auth,
  );
  assert.equal(added.status, 200, JSON.stringify(added.data));
  assert.equal(added.data.user.shopping.chosenStore, "Monoprix");
  assert.equal(added.data.user.shopping.totals.total, 6000);
  await Product.updateOne(
    { _id: product.id },
    { $set: { "price.millimes": 3500 } },
  );
  const refreshed = await request(
    "/shopping/refresh",
    { revision: added.data.user.revision },
    auth,
  );
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.data));
  assert.equal(refreshed.data.user.shopping.totals.total, 7000);
  const buy = {
    id: refreshed.data.user.shopping.items[0].id,
    requestId: randomUUID(),
    count: 2,
    actualCost: 7250,
    addPantry: false,
    revision: refreshed.data.user.revision,
  };
  const receipt = await request("/shopping/purchase", buy, auth);
  assert.equal(receipt.status, 200, JSON.stringify(receipt.data));
  const oldWeek = addDays(weekStart(), -7);
  await Journal.updateOne({ owner }, { $set: { "shopping.week": oldWeek } });
  const current = await request(
    "/shopping/refresh",
    { revision: receipt.data.user.revision },
    auth,
  );
  assert.equal(current.status, 200, JSON.stringify(current.data));
  assert.equal(current.data.user.shopping.week, weekStart());
  assert.equal(current.data.user.shopping.totals.actual, 0);
  assert.equal(current.data.user.shoppingHistory[0].week, oldWeek);
  assert.equal(current.data.user.shoppingHistory[0].totals.actual, 7250);
  assert.equal((await request("/shopping/purchase", buy, auth)).status, 200);
  const again = await request(
    "/shopping/refresh",
    { revision: current.data.user.revision },
    auth,
  );
  assert.equal(again.data.user.shoppingHistory.length, 1);
  let bulkUser = again.data.user;
  for (const name of ["Group purchase A", "Group purchase B"]) {
    const added = await request("/shopping/custom", { name, count: 2, unitPrice: 1250, revision: bulkUser.revision }, auth);
    assert.equal(added.status, 200, JSON.stringify(added.data));
    bulkUser = added.data.user;
  }
  const bulk = { requestId: randomUUID(), revision: bulkUser.revision, addPantry: false, approveOverBudget: true };
  const bought = await request("/shopping/purchase-all", bulk, auth);
  assert.equal(bought.status, 200, JSON.stringify(bought.data));
  assert.equal(bought.data.user.shopping.totals.actual, 5000);
  assert.equal(bought.data.user.shopping.items.filter((row) => row.purchased).length, 2);
  const retry = await request("/shopping/purchase-all", bulk, auth);
  assert.equal(retry.data.user.shopping.totals.actual, 5000);

});

test("uploads are private, stripped of metadata, linked to a log, and removed with it", async () => {
  const first = await request("/auth/register", {
    ...input,
    username: "photo-owner",
    email: "owner@example.com",
  });
  const other = await request("/auth/register", {
    ...input,
    username: "photo-other",
    email: "other@example.com",
  });
  const photo = await sharp({
    create: { width: 960, height: 600, channels: 3, background: "#22a652" },
  })
    .jpeg()
    .withMetadata()
    .toBuffer();
  const form = new FormData();
  form.set("photo", new Blob([photo], { type: "image/jpeg" }), "fixture.jpg");
  form.set("kind", "meal");
  form.set("crop", "true");
  const ownerCookie = first.cookie.split(";")[0];
  const upload = await fetch(`${base}/photos`, {
    method: "POST",
    body: form,
    headers: { cookie: ownerCookie },
  });
  assert.equal(upload.status, 201);
  const { id } = await upload.json();
  const stored = await PhotoFile.findOne({ id }).select("+content");
  assert.equal(stored.kind, "meal");
  assert.equal(stored.content.length, stored.bytes);
  const own = await fetch(`${base}/photos/${id}`, {
    headers: { cookie: ownerCookie },
  });
  assert.equal(own.status, 200);
  assert.match(own.headers.get("content-type"), /image\/webp/);
  assert.equal(own.headers.get("cache-control"), "private, no-store");
  const received = Buffer.from(await own.arrayBuffer());
  assert.deepEqual(received, Buffer.from(stored.content));
  const metadata = await sharp(received).metadata();
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.width, metadata.height);
  const exportResponse = await request("/account/export", undefined, first.cookie);
  assert.equal(exportResponse.status, 200);
  assert.equal(exportResponse.data.account.passwordHash, undefined);
  assert.equal(exportResponse.data.account.resetDigest, undefined);
  assert.equal(exportResponse.data.photoFiles[0].id, id);
  assert.deepEqual(Buffer.from(exportResponse.data.photoFiles[0].data, "base64"), received);
  const otherExport = await request("/account/export", undefined, other.cookie);
  assert.deepEqual(otherExport.data.photoFiles, []);
  assert.equal(
    (
      await fetch(`${base}/photos/${id}`, {
        headers: { cookie: other.cookie.split(";")[0] },
      })
    ).status,
    404,
  );
  const meal = {
    id: randomUUID(),
    mode: "manual",
    date: today(),
    slot: "Lunch",
    photo: id,
    servings: 2,
    name: "Test lunch",
    revision: 0,
    nutrition: { calories: 150, protein: 10, carbs: 20, fat: 5 },
    saveMeal: true,
  };
  assert.equal(
    (await request("/records/food", meal, other.cookie)).status,
    422,
  );
  const saved = await request("/records/food", meal, first.cookie);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.user.logs[0].nutrition.calories, 300);
  assert.equal(saved.data.user.savedMeals.length, 1);
  assert.equal(
    (
      await fetch(`${base}/photos/${id}`, {
        method: "DELETE",
        headers: { cookie: ownerCookie },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        "/records/food/remove",
        { id: meal.id, revision: saved.data.user.revision },
        first.cookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (await fetch(`${base}/photos/${id}`, { headers: { cookie: ownerCookie } }))
      .status,
    404,
  );
  assert.equal(await PhotoFile.exists({ id }), null);
  const ai = await request("/ai", undefined, first.cookie);
  assert.equal(ai.data.publicCoach, false);
  assert.ok(ai.data.foodPresets.some(({ id }) => id === "chickpeas"));
  const reference = await request(
    "/ai/food",
    { preset: "chickpeas" },
    first.cookie,
  );
  assert.equal(reference.status, 200);
  assert.equal(reference.data.provider, "reference");
  assert.equal(reference.data.nutrition.calories, 164);
  assert.equal(
    (await request("/ai/coach", { topic: "meals" }, first.cookie)).status,
    503,
  );
  assert.equal((await request("/admin", undefined, first.cookie)).status, 403);
});

test("one spreadsheet purchase unlocks CSV and Excel, and deleting the account revokes its session", async () => {
  const { cookie, data } = await request("/auth/register", {
    ...input, firstName: "=1+1", username: "export-test", email: "export@example.com",
  });
  const auth = { cookie: cookie.split(";")[0] };
  const headers = { headers: auth };
  assert.equal((await fetch(`${base}/account/export`)).status, 401);
  assert.equal((await request("/account/export?format=csv", undefined, cookie)).status, 402);
  const purchase = await request("/billing/export/simulate", {}, cookie);
  assert.equal(purchase.status, 200);
  assert.equal(purchase.data.user.spreadsheetExports, true);
  const saved = await User.findById(data.user.id).lean();
  const again = await request("/billing/export/simulate", {}, cookie);
  assert.equal(again.status, 200);
  const stillSaved = await User.findById(data.user.id).lean();
  assert.deepEqual(saved.exportPurchase, stillSaved.exportPurchase);
  assert.equal(saved.exportPurchase.amountMillimes, 990);
  assert.equal(saved.exportPurchase.currency, "TND");
  const csv = await fetch(`${base}/account/export?format=csv`, headers);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(await csv.text(), /"\/account\/firstName","'=1\+1"/);
  const excel = await fetch(`${base}/account/export?format=xlsx`, headers);
  assert.equal(excel.status, 200);
  assert.match(excel.headers.get("content-disposition"), /Wellora-my-data.xlsx/);
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await excel.arrayBuffer()));
  assert.ok(book.getWorksheet("account"));
  const deleted = await fetch(`${base}/account`, { method: "DELETE", headers: auth });
  assert.equal(deleted.status, 204);
  assert.equal((await request("/account/export", undefined, cookie)).status, 401);
  assert.equal(await User.exists({ _id: data.user.id }), null);
  assert.equal(await Journal.exists({ owner: data.user.id }), null);
});

test("coach allows free suggestions and requires current terms for Pro conversations", async (t) => {
  const env = {
    GROQ_ZERO_COST_CONFIRMED: "true",
    GROQ_ALLOW_PRIVATE_TEXT: "true",
    GROQ_API_KEY: "test-only-key",
    GROQ_MODEL: "test-only-model",
    AI_DAILY_LIMIT: "8",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
  const prompts = [];
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (new URL(url).origin === new URL(base).origin)
      return localFetch(url, options);
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    prompts.push(JSON.parse(options.body).messages);
    return Response.json({
      choices: [{
        message: {
          content: JSON.stringify({ answer: "Try a bowl of lentils, rice and seasonal vegetables." }),
        },
      }],
    });
  });
  const { cookie, data } = await request("/auth/register", {
    ...input,
    username: "coach-member",
    email: "coach@example.com",
  });
  const owner = data.user.id;
  const ask = (body) => request("/ai/coach", body, cookie);
  const availability = async () => (await request("/ai", undefined, cookie)).data;
  const message = "Can we adapt this meal for an evening class?";

  const free = await availability();
  assert.equal(free.text, true);
  assert.equal(free.coachText, false);
  assert.equal(free.coachUpgrade, true);
  assert.equal(new Set(free.topics).size, 18);
  assert.equal((await ask({ message, consent: true })).status, 403);
  assert.equal(
    (await ask({ topic: "pantry", message, consent: true })).status,
    400,
  );
  assert.equal(await AiUsage.countDocuments({ owner }), 0);
  assert.equal((await ask({ topic: "pantry" })).status, 200);

  const upgrade = await request("/billing/simulate", { plan: "monthly" }, cookie);
  assert.equal(upgrade.status, 200);
  const pro = await availability();
  assert.equal(pro.coachText, true);
  assert.equal(pro.coachUpgrade, false);
  await User.updateOne({ _id: owner }, { $unset: { termsAcceptedVersion: "", termsAcceptedAt: "" } });
  const blocked = await ask({ message });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.details.code, "TERMS_ACCEPTANCE_REQUIRED");
  const accepted = await request("/auth/terms", { termsVersion }, cookie);
  assert.equal(accepted.data.user.termsAcceptedVersion, termsVersion);
  const again = await request("/auth/terms", { termsVersion }, cookie);
  assert.equal(again.data.user.termsAcceptedAt, accepted.data.user.termsAcceptedAt);
  assert.equal((await ask({ message })).status, 200);
  const followUp = await ask({ message: "What about lunch?" });
  assert.equal(followUp.status, 200);
  assert.ok(prompts.at(-1).some((turn) => turn.role === "user" && turn.content === message));
  assert.equal(prompts.at(-1).at(-1).content, "What about lunch?");
  assert.equal((await availability()).entries.length, 3);

  await User.updateOne(
    { _id: owner },
    { $set: { "subscription.expiresAt": new Date(0), "subscription.autoRenew": false } },
  );
  const expired = await availability();
  assert.deepEqual(expired.entries.map((entry) => entry.topicKey), ["pantry"]);
  assert.equal((await ask({ message, consent: true })).status, 403);
  assert.equal((await ask({ topic: "useFirst" })).status, 200);
  assert.ok(prompts.at(-1).every((turn) => !turn.content.includes(message)));
  assert.equal(prompts.length, 4);
});

test("simulated checkout persists access and enforces the Pro photo gate", async () => {
  const identity = { ...input, username: "plan-member", email: "plan@example.com" };
  const { cookie, data } = await request("/auth/register", identity);
  assert.equal(data.user.membership.tier, "free");
  assert.equal((await request("/ai/food-photo", {}, cookie)).status, 403);
  assert.equal((await request("/billing/simulate", { plan: "custom" }, cookie)).status, 400);
  const checkout = await request("/billing/simulate", { plan: "lifetime" }, cookie);
  assert.equal(checkout.status, 200);
  const plan = { tier: "pro", plan: "lifetime", expiresAt: null, simulated: true };
  assert.deepEqual(checkout.data.user.membership, plan);
  assert.equal(checkout.data.user.spreadsheetExports, true);
  const exportResponse = await fetch(`${base}/account/export?format=csv`, {
    headers: { cookie: cookie.split(";")[0] },
  });
  assert.equal(exportResponse.status, 200);
  await exportResponse.text();
  assert.deepEqual((await request("/auth/session", undefined, cookie)).data.user.membership, plan);
  assert.equal((await request("/billing/simulate", { plan: "monthly" }, cookie)).status, 409);
  assert.equal((await request("/billing/simulate", { plan: "lifetime" }, cookie)).status, 200);
  const photo = await request("/ai/food-photo", {}, cookie);
  assert.equal(photo.status, 400);
  assert.match(photo.data.error, /cropped food-only photo/);

  const mascot = await sharp("frontend/public/brand/coach-panda.webp")
    .resize(176, 176)
    .flatten({ background: "#fdfdfd" })
    .extend({ top: 16, bottom: 10, left: 22, right: 8, background: "#fdfdfd" })
    .jpeg({ quality: 72 })
    .toBuffer();
  const photoHeaders = { cookie: cookie.split(";")[0] };
  const mascotUpload = new FormData();
  mascotUpload.set("photo", new Blob([mascot], { type: "image/jpeg" }), "image.jpg");
  const egg = await fetch(`${base}/ai/food-photo`, {
    method: "POST",
    headers: photoHeaders,
    body: mascotUpload,
  });
  assert.equal(egg.status, 200);
  assert.deepEqual(await egg.json(), {
    kind: "mascot",
    message: "hey!! that's me^^..I'm not food...oh and SIX SEEVEN",
  });
  assert.equal(await AiUsage.exists({ owner: data.user.id }), null);

  const food = await sharp("frontend/public/editorial/couscous.webp").jpeg().toBuffer();
  const foodUpload = new FormData();
  foodUpload.set("photo", new Blob([food], { type: "image/jpeg" }), "image.jpg");
  const foodResponse = await fetch(`${base}/ai/food-photo`, {
    method: "POST",
    headers: photoHeaders,
    body: foodUpload,
  });
  assert.equal(foodResponse.status, 503);
});

test("turning off renewal preserves the current term and ending Pro restores Free", async () => {
  const { cookie } = await request("/auth/register", { ...input, username: "renew-member", email: "renew@example.test" });
  const purchase = async (plan) => {
    const response = await request("/billing/simulate", { plan, amountMillimes: 1, currency: "USD" }, cookie);
    const { subscription } = await User.findOne({ username: "renew-member" });
    assert.equal(subscription.currency, "TND");
    assert.equal(subscription.amountMillimes, { monthly: 9990, yearly: 99990, lifetime: 299000 }[plan]);
    return response.data.user.membership;
  };
  const cancel = (plan, action) => request("/billing/cancel", { plan, action }, cookie);
  const first = await purchase("monthly");
  assert.equal(first.autoRenew, true);
  assert.equal((await cancel("yearly", "end-now")).status, 409);
  const stopped = (await cancel("monthly", "stop-renewal")).data.user.membership;
  assert.equal(stopped.autoRenew, false);
  assert.equal(stopped.expiresAt, first.expiresAt);
  assert.deepEqual((await cancel("monthly", "stop-renewal")).data.user.membership, stopped);
  assert.equal((await cancel("monthly", "end-now")).data.user.membership.tier, "free");
  assert.equal((await purchase("lifetime")).plan, "lifetime");
  assert.equal((await cancel("lifetime", "stop-renewal")).status, 400);
  assert.equal((await cancel("lifetime", "end-now")).data.user.membership.tier, "free");
  assert.equal((await purchase("yearly")).autoRenew, true);
});

test("a shared demo account can buy and end a simulated Pro plan", async () => {
  const { cookie, data } = await request("/auth/register", { ...input, username: "demo-pro-check", email: "demo-pro-check@example.test" });
  await User.updateOne({ _id: data.user.id }, { $set: { demo: true } });
  assert.equal((await request("/auth/session", undefined, cookie)).data.user.simulatedCheckout, true);
  const purchase = await request("/billing/simulate", { plan: "monthly" }, cookie);
  assert.equal(purchase.status, 200);
  assert.equal(purchase.data.user.membership.tier, "pro");
  const cancel = await request("/billing/cancel", { plan: "monthly", action: "end-now" }, cookie);
  assert.equal(cancel.data.user.membership.tier, "free");
});

test("password recovery sends a one-time link and revokes existing sessions", async () => {
  const identity = {
    ...input,
    username: "reset-account",
    email: "recover@example.com",
  };
  const { cookie } = await request("/auth/register", identity);
  let delivered;
  const message = new Promise((resolve) => {
    delivered = resolve;
  });
  const smtp = createServer((socket) => {
    socket.setEncoding("utf8");
    socket.write("220 wellora-test ESMTP\r\n");
    let pending = "";
    let inData = false;
    let captured = "";
    socket.on("data", (data) => {
      pending += data;
      let index;
      while ((index = pending.indexOf("\r\n")) >= 0) {
        const line = pending.slice(0, index);
        pending = pending.slice(index + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            delivered(captured);
            socket.write("250 Stored\r\n");
          } else captured += `${line}\r\n`;
        } else if (line.startsWith("EHLO"))
          socket.write("250 wellora-test\r\n");
        else if (line === "DATA") {
          inData = true;
          socket.write("354 Continue\r\n");
        } else if (line === "QUIT") {
          socket.end("221 Bye\r\n");
        } else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  const env = {
    SMTP_HOST: "127.0.0.1",
    BREVO_API_KEY: "",
    SMTP_PORT: String(smtp.address().port),
    RESET_FROM: "test@example.com",
    SMTP_SECURE: "false",
    SMTP_USER: "",
    SMTP_PASSWORD: "",
  };
  const previous = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, env);
  try {
    const recovery = await request("/auth/forgot-password", {
      email: identity.email,
    });
    const none = await request("/auth/forgot-password", {
      email: "missing@example.com",
    });
    assert.equal(recovery.status, 202);
    assert.deepEqual(recovery.data, none.data);
    const mail = await Promise.race([
      message,
      new Promise((_, reject) => {
        setTimeout(
          () => reject(new Error("The local SMTP capture timed out.")),
          4000,
        ).unref();
      }),
    ]);
    const token = mail
      .replace(/=\r?\n/g, "")
      .replaceAll("=3D", "=")
      .match(/#token=([\w-]{43})/)?.[1];
    assert.ok(token);
    assert.equal(mail.replace(/=\r?\n/g, "").split(token).length, 3);
    const changed = { token, password: "new-test-password" };
    assert.equal((await request("/auth/reset-password", changed)).status, 204);
    assert.equal((await request("/auth/reset-password", changed)).status, 400);
    assert.equal(
      (await request("/auth/session", undefined, cookie)).status,
      401,
    );
    assert.equal(
      (
        await request("/auth/login", {
          identifier: identity.username,
          password: changed.password,
        })
      ).status,
      200,
    );
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    smtp.close();
  }
});

test("administration updates roles, review status and price history without exposing journals", async () => {
  const adminPassword = "test-administrator-password";
  await User.create({
    firstName: "Test administrator",
    username: "test-operator",
    email: "operator@example.com",
    passwordHash: await hashPassword(adminPassword),
    role: "admin",
  });
  const operator = await request("/auth/login", {
    identifier: "test-operator",
    password: adminPassword,
  });
  const member = await request("/auth/register", {
    ...input,
    username: "reporter-test",
    email: "reporter@example.com",
  });
  assert.equal(
    (
      await request(
        "/records/report",
        {
          recipeId: "WEL-B-003",
          reason: "Check the fixture ingredient wording.",
        },
        member.cookie,
      )
    ).status,
    204,
  );
  const overview = await request("/admin", undefined, operator.cookie);
  assert.equal(overview.data.statistics.signups.length, 14);
  assert.equal(overview.data.statistics.signups.at(-1).date, today());
  assert.equal(overview.data.statistics.stores.reduce((total, row) => total + row.total, 0), overview.data.counts.products);
  assert.equal(overview.status, 200);
  assert.equal(overview.data.reports[0].status, "open");
  assert.ok(
    overview.data.users.every(
      (row) =>
        row.profile === undefined &&
        row.logs === undefined &&
        row.passwordHash === undefined,
    ),
  );
  assert.equal(
    (
      await request(
        "/admin/report",
        {
          id: overview.data.reports[0].id,
          status: "resolved",
          notes: "Reviewed fixture.",
        },
        operator.cookie,
      )
    ).status,
    204,
  );
  assert.equal(
    (
      await request(
        "/admin/recipe",
        {
          id: "WEL-B-003",
          reviewStatus: "approved",
          reason: "Reviewed fixture source.",
        },
        operator.cookie,
      )
    ).status,
    204,
  );
  const edited = await request(
    "/admin/product",
    {
      id: "fixture",
      name: "Fixture pack",
      store: "Carrefour",
      category: "breakfast",
      millimes: 6400,
      unit: "g",
      quantity: 500,
      reason: "Checked updated site price.",
    },
    operator.cookie,
  );
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.equal(edited.data.product.price, 6400);
  assert.equal(edited.data.product.priceHistory[0].prior.millimes, 6250);
  const account = { id: member.data.user.id };
  assert.equal(
    (
      await request(
        "/admin/account",
        { ...account, action: "suspended" },
        operator.cookie,
      )
    ).status,
    204,
  );
  assert.equal(
    (await request("/auth/session", undefined, member.cookie)).status,
    401,
  );
  assert.equal(
    (
      await request(
        "/admin/account",
        { ...account, action: "active" },
        operator.cookie,
      )
    ).status,
    204,
  );
  assert.equal(
    (
      await request("/auth/login", {
        identifier: "reporter-test",
        password: input.password,
      })
    ).status,
    200,
  );
});

test("food REST endpoints enforce owner, revision, validation and roles", async () => {
  async function member(username) {
    const account = await User.create({
      firstName: "Test", username, email: username + "@example.com",
      passwordHash: await hashPassword(input.password),
    });
    return fixtureSession(account);
  }
  const owner = await member("food-owner");
  const other = await member("food-other");
  const path = "/records/food";
  const meal = {
    id: randomUUID(), date: today(), slot: "Lunch", mode: "manual",
    name: "Soup", servings: 1, revision: 0,
    nutrition: { calories: 250, protein: 10, carbs: 30, fat: 10 },
  };
  const entry = path + "/" + meal.id;
  assert.equal((await request(path)).status, 401);
  assert.equal((await request("/admin", undefined, owner)).status, 403);
  assert.equal((await request(path, { ...meal, servings: -1 }, owner)).status, 400);
  const created = await request(path, meal, owner);
  assert.equal(created.status, 200);
  const list = await request(path, undefined, owner);
  assert.equal(list.data.logs.length, 1);
  assert.equal((await request(entry, undefined, other)).status, 404);
  assert.equal((await request(entry, meal, other, {}, "PUT")).status, 404);
  assert.equal((await request(entry, { revision: 0 }, other, {}, "DELETE")).status, 404);
  const change = { ...meal, revision: list.data.revision, servings: 2 };
  assert.equal((await request(entry, { ...change, id: "different" }, owner, {}, "PUT")).status, 400);
  const edited = await request(entry, change, owner, {}, "PUT");
  assert.equal(edited.status, 200);
  const read = await request(entry, undefined, owner);
  assert.equal(read.data.log.nutrition.calories, 500);
  assert.equal((await request(entry, { revision: change.revision }, owner, {}, "DELETE")).status, 409);
  const removed = await request(entry, { revision: read.data.revision }, owner, {}, "DELETE");
  assert.equal(removed.status, 200);
  assert.equal((await request(entry, undefined, owner)).status, 404);
});
