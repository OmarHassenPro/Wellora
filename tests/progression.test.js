import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import sharp from "sharp";
import {
  assessProgress,
  growthStage,
  progressionFor,
} from "../backend/progression.js";
import { achievements, treeStages } from "../frontend/src/data/achievements.js";

const date = "2026-12-08";

test("all achievement IDs have unique, readable badge artwork", async () => {
  const hashes = await Promise.all(achievements.map(async ({ id }) => {
    const path = id === "going-premium" ? "brand/panda-going-premium.webp" : `badges/${id}.webp`;
    const file = await readFile(new URL(`../frontend/public/${path}`, import.meta.url));
    const { format, width, height } = await sharp(file).metadata();
    assert.equal(format, "webp", id);
    assert.ok(width >= 110 && height >= 110, id);
    return createHash("sha256").update(file).digest("hex");
  }));
  assert.equal(new Set(hashes).size, achievements.length);
});

test("achievement catalogue, tree stages and classroom collection have stable distinct IDs", () => {
  assert.equal(achievements.length, 100);
  assert.equal(new Set(achievements.map(({ id }) => id)).size, 100);
  assert.equal(new Set(achievements.map(({ name }) => name)).size, 100);
  assert.equal(treeStages.length, 10);
  const demo = progressionFor(
    {
      pantry: Array.from({ length: 35 }, (_, key) => ({
        key: String(key),
        quantity: 1,
      })),
    },
    { demo: true },
    date,
  );
  assert.equal(demo.current.awards.length, 16);
  assert.equal(treeStages[demo.current.stage][0], "Young tree");
  const unchanged = progressionFor(
    { progression: demo.persisted },
    { demo: true },
    date,
  );
  assert.deepEqual(unchanged.current.awards, demo.current.awards);
  assert.equal(unchanged.persisted, null);
  const preexistingPro = progressionFor(
    {},
    { demo: true, subscription: { startedAt: date } },
    date,
  );
  assert.equal(preexistingPro.current.awards.length, 16);
  assert.ok(
    preexistingPro.current.awards.some(({ id }) => id === "going-premium"),
  );
  const laterUpgrade = progressionFor(
    { progression: demo.persisted },
    {
      demo: true,
      subscription: { startedAt: "2026-12-10" },
    },
    "2026-12-10",
  );
  assert.equal(laterUpgrade.current.awards.length, 17);
});

test("repeat entries, zeros, future records and unverified prices do not inflate progression", () => {
  const entries = {
    logs: [{ date }, { date }, { date: "2026-12-09" }],
    stepLogs: [{ date, steps: 0 }],
    shopping: {
      week: "2026-12-07",
      totals: { actual: 1 },
      budget: 100,
      items: [{ purchased: true }, { missing: true, needed: 2 }],
    },
  };
  const progress = assessProgress(entries, {}, date);
  assert.equal(progress.food, 1);
  assert.equal(progress.movement, 0);
  assert.equal(progress.shopping, 1);
  assert.equal(progress.budget, 0);
  const started = progressionFor(entries, {}, date);
  const later = progressionFor(
    { progression: started.persisted },
    {},
    "2027-01-01",
  );
  assert.deepEqual(later.current.awards, started.current.awards);
  assert.equal(later.current.stage, started.current.stage);
});

test("first premium activation earns a badge once and does not buy tree growth", () => {
  const premium = progressionFor(
    {},
    { subscription: { startedAt: date } },
    date,
  );
  assert.deepEqual(premium.current.awards, [{ id: "going-premium", date }]);
  assert.deepEqual(growthStage(premium.current.awards), {
    points: 0,
    stage: 0,
    next: 1,
  });
  const renewed = progressionFor(
    { progression: premium.persisted },
    { subscription: { startedAt: "2026-12-09" } },
    "2026-12-09",
  );
  assert.deepEqual(renewed.current.awards, premium.current.awards);
});
