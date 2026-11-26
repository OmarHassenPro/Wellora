import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { hashPassword } from "../../backend/auth.js";
import { config, connectDatabase } from "../../backend/config.js";
import { Journal, User } from "../models.js";
import { loadCatalogue } from "../../backend/catalogue.js";
import { availablePrices, quoteBasket } from "../../backend/planning-service.js";
import { recipeCanBePriced } from "../../backend/prices.js";
import { addDays, estimateTargets, profileSnapshot, scaleNutrition, today, weekStart } from "../../frontend/src/lib/core.js";

async function seedDemoJournal(owner) {
  const day = today();
  const week = weekStart(day);
  const { recipes } = await loadCatalogue();
  if (!recipes.length) {
    console.log("Import recipes and run seed again to create the Amine journal.");
    return;
  }
  if ((await Journal.findOne({ owner }).lean())?.onboarded) return;
  const profile = {
    firstName: "Amine", lastName: "Ben Ali", birthDate: "1999-05-18", sex: "male",
    height: 178, weight: 82, startingWeight: 85, targetWeight: 78, targetDate: addDays(day, 100),
    goal: "loss", activity: "light", diet: "Balanced", allergies: [], dislikes: "",
    budget: 140, stores: ["Carrefour", "Monoprix"], storePolicy: "multiple",
    checkinFrequency: "weekly", checkinDay: "Friday", monthlyDay: 1, stepGoal: 8000,
    professionalGuidance: "", autoTargets: true,
  };
  const targets = estimateTargets(profile);
  const prices = await availablePrices();
  const pricedRecipes = recipes.filter((recipe) =>
    recipe.reviewStatus !== "rejected" && recipeCanBePriced(recipe, prices, profile.stores, profile.storePolicy),
  );
  if (!pricedRecipes.length) {
    console.log("Import current retail prices and run seed again to populate the Amine plan.");
    return;
  }
  const meals = ["Breakfast", "Lunch", "Dinner", "Snack"].map((slot) =>
    pricedRecipes.filter((recipe) => recipe.category === slot),
  );
  const plan = Array.from({ length: 7 }, (_, day) => meals.flatMap((choices, slot) => {
    if (!choices.length) return [];
    const recipe = choices[(day + slot) % choices.length];
    return [{
      id: `demo-plan-${day}-${slot}`, date: addDays(week, day), slot: recipe.category,
      recipeId: recipe.id, recipeVersion: recipe.version, goalRevisionId: "demo-goal",
      servings: 1, extra: 0, snapshot: recipe,
    }];
  })).flat();
  const logs = plan.filter((item) => item.date === day).slice(0, 2).map((item) => ({
    id: `log-${item.id}`, planId: item.id, date: item.date, slot: item.slot, name: item.snapshot.name,
    emoji: item.snapshot.emoji, nutrition: scaleNutrition(item.snapshot.nutrition, item.servings),
    servings: item.servings, source: "Fictional demo meal", recipeId: item.recipeId, snapshot: item.snapshot,
  }));
  const progress = [85, 84.5, 84.1, 83.3, 82.7, 82].map((weight, i) => ({
    id: `demo-check-in-${i}`, date: addDays(day, -35 + i * 7), weight, frequency: "weekly", notes: "",
  }));
  const pantry = [["oats", 200], ["olive_oil", 250], ["rice_dry", 150]].flatMap(([foodId, quantity]) => {
    const part = recipes.flatMap((recipe) => recipe.ingredients).find((ingredient) => ingredient.foodId === foodId);
    return part ? [{ id: `demo-pantry-${foodId}`, foodId, key: part.key, unit: part.unit, quantity, expiry: addDays(day, 60) }] : [];
  });
  const shopping = quoteBasket({ plan, logs, pantry, prices,
    stores: profile.stores, policy: profile.storePolicy, week, budget: 140000 });
  await Journal.findOneAndUpdate({ owner, onboarded: { $ne: true } }, { $set: {
    owner, profile, targets, onboarded: true, plan, logs, progress, pantry, shopping,
    stepLogs: [{ id: "demo-steps", date: day, steps: 6240 }],
    activities: [{ id: "demo-activity", date: addDays(day, -1), type: "walk", minutes: 35, calories: 134, weight: 82, notes: "Evening walk" }],
    favorites: pricedRecipes.slice(0, 3).map((row) => row.id),
    goalHistory: [{ id: "demo-goal", date: addDays(day, -35), ...profileSnapshot(profile) }],
    targetHistory: [{ id: "demo-target", date: addDays(day, -35), targets, reason: "Fictional setup" }],
    notifications: [{ id: "demo-welcome", title: "Welcome to Wellora", text: "Amine is a shared, fictional classroom account.", date: day, read: false }],
  } }, { upsert: true }).catch((error) => {
    if (error.code !== 11000) throw error;
  });
}

export async function seedAccounts() {
  await User.init();
  const entries = [
    !config.production && process.env.SEED_DEMO === "true" && {
      email: "amine@wellora.com", username: "amine", firstName: "Amine", lastName: "Ben Ali",
      demo: true, role: "user", password: process.env.DEMO_PASSWORD || "12345678",
    },
    process.env.SEED_ADMIN === "true" && {
      email: (process.env.ADMIN_EMAIL || "admin@wellora.com").toLowerCase(), username: "admin",
      firstName: "Wellora", lastName: "Admin", role: "admin",
      password: process.env.ADMIN_PASSWORD || (!config.production ? "12345678" : ""),
    },
  ].filter(Boolean);
  for (const { password, ...entry } of entries) {
    if (password.length < (config.production ? 16 : 8)) throw new Error("Configure a valid seed password.");
    const existing = await User.findOne({ email: entry.email });
    if (existing) {
      if (existing.role !== entry.role || existing.demo !== Boolean(entry.demo)) throw new Error("Seed identity already belongs to another account.");
      if (entry.demo) await seedDemoJournal(existing._id);
      continue;
    }
    const user = await User.create({ ...entry, adultConfirmedAt: new Date(), passwordHash: await hashPassword(password) });
    if (entry.demo) await seedDemoJournal(user._id);
  }
  return entries.length;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await connectDatabase();
  try {
    console.log(`Seed identities enabled: ${await seedAccounts()}`);
  } finally {
    await mongoose.disconnect();
  }
}
