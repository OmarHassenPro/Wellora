import mongoose from "mongoose";
import { connectDatabase } from "../../backend/config.js";
import { availablePrices } from "../../backend/services/planning/prices.js";
import { addDays, today } from "../../frontend/src/lib/core.js";
import { Journal, User } from "../models.js";

const stock = [
  ["olive_oil", 380, 90],
  ["sunflower_oil", 650, 90],
  ["table_salt", 420, 180],
  ["black_pepper", 35, 180],
  ["harissa", 105, 35],
  ["tomato_paste", 140, 90],
  ["sugar", 440, 180],
  ["flour", 500, 90],
  ["semolina", 670, 90],
  ["rice_dry", 750, 120],
  ["pasta_dry", 390, 90],
  ["garlic", 65, 20],
  ["onion", 620, 20],
  ["chickpeas_dry", 440, 120],
  ["green_lentils_dry", 320, 120],
  ["chicken_breast", 500, 2],
  ["bell_pepper", 310, 5],
  ["couscous_dry", 580, 120],
  ["food_coloring_red", 18, 160],
  ["apple_cider_vinegar", 360, 180],
  ["baguette", 600, 2],
  ["basil", 24, 3],
  ["pumpkin", 540, 6],
  ["apple", 680, 13],
  ["cumin", 34, 180],
  ["paprika", 42, 180],
  ["turmeric", 25, 180],
  ["curry_powder", 31, 160],
  ["cinnamon", 28, 180],
  ["oregano", 18, 160],
];

try {
  await connectDatabase();
  const account = await User.findOne({ demo: true, username: "amine" })
    .select("_id")
    .lean();
  if (!account) throw new Error("The shared classroom account is unavailable.");
  const [journal, prices] = await Promise.all([
    Journal.findOne({ owner: account._id, onboarded: true }).lean(),
    availablePrices(),
  ]);
  if (!journal) throw new Error("The classroom account has no active journal.");
  const keys = new Map();
  for (const [key, options] of prices) {
    if (!options.length) continue;
    const [foodId] = JSON.parse(key);
    keys.set(foodId, key);
  }
  const missing = stock.filter(([id]) => !keys.has(id));
  if (missing.length)
    throw new Error(
      `Missing priced pantry bases: ${missing.map(([id]) => id).join(", ")}.`,
    );
  // Repeated runs leave existing pantry quantities alone.
  const existing = new Set(journal.pantry.map(({ foodId }) => foodId));
  const date = today();
  const additions = stock
    .filter(([foodId]) => !existing.has(foodId))
    .map(([foodId, quantity, expires]) => {
      const key = keys.get(foodId);
      const [, unit] = JSON.parse(key);
      return {
        id: `demo-pantry-expansion-${foodId}`,
        key,
        foodId,
        unit,
        quantity,
        expiry: addDays(date, expires),
      };
    });
  if (additions.length && !process.argv.includes("--dry-run")) {
    const updated = await Journal.updateOne(
      { _id: journal._id, revision: journal.revision },
      {
        $push: { pantry: { $each: additions } },
        $inc: { revision: 1 },
        // New stock can reduce the next shopping estimate.
        ...(journal.shopping
          ? { $set: { "shopping.needsRefresh": true } }
          : {}),
      },
    );
    if (!updated.modifiedCount)
      throw new Error("The shared pantry changed. Run the migration again.");
  }
  console.log(
    JSON.stringify({
      existingBatches: journal.pantry.length,
      newBatches: additions.length,
      dryRun: process.argv.includes("--dry-run"),
    }),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
