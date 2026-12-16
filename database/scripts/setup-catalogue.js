import { spawnSync } from "node:child_process";
import mongoose from "mongoose";
import { importPrices } from "./import-retail-prices.js";

const recipeFiles = [
  "goal-collection",
  "budget-and-premium",
  "kitchen-collection",
  "tunisia-and-us",
  "special-occasions",
];
const priceFiles = [
  "carrefour-2026-11-19",
  "monoprix-2026-11-19",
  "carrefour-budget-and-premium",
  "carrefour-kitchen",
  "monoprix-glovo-2026-11-28",
];
try {
  // Import recipes in order and stop at the first failed batch.
  for (const name of recipeFiles) {
    const result = spawnSync(
      process.execPath,
      [
        "database/scripts/import-catalogue.js",
        "recipes",
        `database/data/recipes/${name}.json`,
      ],
      { stdio: "inherit" },
    );
    if (result.error || result.status !== 0)
      throw result.error || new Error(`Could not load the ${name} recipes.`);
  }
  // Load price links only after all recipe imports succeed.
  for (const name of priceFiles) {
    const summary = await importPrices(
      [`database/data/retail-prices/${name}.json`],
      false,
      { seedLinks: true },
    );
    console.log(JSON.stringify(summary));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
