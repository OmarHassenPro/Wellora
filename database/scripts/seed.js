import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { hashPassword } from "../../backend/routes/auth.js";
import { config, connectDatabase } from "../../backend/config.js";
import { Journal, User } from "../models.js";
import { loadCatalogue } from "../../backend/routes/catalogue.js";
import {
  availablePrices,
  quoteBasket,
} from "../../backend/services/planning/planning-service.js";
import { recipeCanBePriced } from "../../backend/services/planning/prices.js";
import { hasRecipeAccess } from "../../backend/services/recipes/recipe-access.js";
import {
  addDays,
  estimateTargets,
  profileSnapshot,
  scaleNutrition,
  today,
  weekStart,
} from "../../frontend/src/lib/core.js";

async function seedDemoJournal(owner) {
  const day = today();
  const week = weekStart(day);
  const { recipes } = await loadCatalogue();
  if (!recipes.length) {
    console.log(
      "Import recipes and run seed again to create the John Smith journal.",
    );
    return;
  }
  // Preserve changes made after the demo completed setup.
  if ((await Journal.findOne({ owner }).lean())?.onboarded) return;
  const profile = {
    firstName: "John",
    lastName: "Smith",
    birthDate: "1999-05-18",
    sex: "male",
    height: 178,
    weight: 82,
    startingWeight: 85,
    targetWeight: 78,
    targetDate: addDays(day, 100),
    goal: "loss",
    activity: "light",
    diet: "Balanced",
    allergies: [],
    dislikes: "",
    budget: 140,
    stores: ["Carrefour", "Monoprix"],
    storePolicy: "multiple",
    checkinFrequency: "weekly",
    checkinDay: "Friday",
    monthlyDay: 1,
    stepGoal: 8000,
    professionalGuidance: "",
    autoTargets: true,
  };
  const targets = estimateTargets(profile);
  const prices = await availablePrices();
  // Seed only dishes the demo account can open and price.
  const pricedRecipes = recipes.filter(
    (recipe) =>
      recipe.reviewStatus !== "rejected" &&
      hasRecipeAccess({ demo: true }, recipe.id) &&
      recipeCanBePriced(recipe, prices, profile.stores, profile.storePolicy),
  );
  if (!pricedRecipes.length) {
    console.log(
      "Import current retail prices and run seed again to populate the Amine plan.",
    );
    return;
  }
  const meals = ["Breakfast", "Lunch", "Dinner", "Snack"].map((slot) =>
    pricedRecipes.filter((recipe) => recipe.category === slot),
  );
  const plan = Array.from({ length: 7 }, (_, day) =>
    meals.flatMap((choices, slot) => {
      if (!choices.length) return [];
      const recipe = choices[(day + slot) % choices.length];
      return [
        {
          id: `demo-plan-${day}-${slot}`,
          date: addDays(week, day),
          slot: recipe.category,
          recipeId: recipe.id,
          recipeVersion: recipe.version,
          goalRevisionId: "demo-goal",
          servings: 1,
          extra: 0,
          snapshot: recipe,
        },
      ];
    }),
  ).flat();
  const logs = plan
    .filter((item) => item.date === day)
    .slice(0, 2)
    .map((item) => ({
      id: `log-${item.id}`,
      planId: item.id,
      date: item.date,
      slot: item.slot,
      name: item.snapshot.name,
      emoji: item.snapshot.emoji,
      nutrition: scaleNutrition(item.snapshot.nutrition, item.servings),
      servings: item.servings,
      source: "Fictional demo meal",
      recipeId: item.recipeId,
      snapshot: item.snapshot,
    }));
  const progress = [85, 84.5, 84.1, 83.3, 82.7, 82].map((weight, i) => ({
    id: `demo-check-in-${i}`,
    date: addDays(day, -35 + i * 7),
    weight,
    frequency: "weekly",
    notes: "",
  }));
  const pantry = [
    ["oats", 200],
    ["olive_oil", 250],
    ["rice_dry", 150],
  ].flatMap(([foodId, quantity]) => {
    const part = recipes
      .flatMap((recipe) => recipe.ingredients)
      .find((ingredient) => ingredient.foodId === foodId);
    return part
      ? [
          {
            id: `demo-pantry-${foodId}`,
            foodId,
            key: part.key,
            unit: part.unit,
            quantity,
            expiry: addDays(day, 60),
          },
        ]
      : [];
  });
  const shopping = quoteBasket({
    plan,
    logs,
    pantry,
    prices,
    stores: profile.stores,
    policy: profile.storePolicy,
    week,
    budget: 140000,
  });
  await Journal.findOneAndUpdate(
    { owner, onboarded: { $ne: true } },
    {
      $set: {
        owner,
        profile,
        targets,
        onboarded: true,
        plan,
        logs,
        progress,
        pantry,
        shopping,
        stepLogs: [{ id: "demo-steps", date: day, steps: 6240 }],
        activities: [
          {
            id: "demo-activity",
            date: addDays(day, -1),
            type: "walk",
            minutes: 35,
            calories: 134,
            weight: 82,
            notes: "Evening walk",
          },
        ],
        favorites: pricedRecipes.slice(0, 3).map((row) => row.id),
        goalHistory: [
          {
            id: "demo-goal",
            date: addDays(day, -35),
            ...profileSnapshot(profile),
          },
        ],
        targetHistory: [
          {
            id: "demo-target",
            date: addDays(day, -35),
            targets,
            reason: "Fictional setup",
          },
        ],
        notifications: [
          {
            id: "demo-welcome",
            title: "Welcome to Wellora",
            text: "John Smith is a shared, fictional classroom account.",
            date: day,
            read: false,
          },
        ],
      },
    },
    { upsert: true },
  ).catch((error) => {
    if (error.code !== 11000) throw error;
  });
}

async function enrichDemoJournal(owner) {
  const journal = await Journal.findOne({ owner, onboarded: true }).lean();
  if (!journal) return;
  const day = today();
  const changes = {};
  if (
    journal.profile.firstName !== "John" ||
    journal.profile.lastName !== "Smith"
  ) {
    changes["profile.firstName"] = "John";
    changes["profile.lastName"] = "Smith";
  }
  function add(field, records, uniqueDate = false) {
    const existing = journal[field] || [];
    const added = records.filter(
      (row) =>
        !existing.some(
          (previous) =>
            previous.id === row.id ||
            (uniqueDate && previous.date === row.date),
        ),
    );
    if (added.length) changes[field] = [...existing, ...added];
  }
  add(
    "stepLogs",
    [6840, 7210, 8645, 6320, 7950, 9230, 7680, 8120].map((steps, i) => ({
      id: `john-step-${i}`,
      steps,
      date: addDays(day, i - 7),
    })),
    true,
  );
  add(
    "activities",
    [
      ["walk", 40, 154, "Walk by the park"],
      ["cycle", 30, 123, "Easy weekend ride"],
      ["walk", 26, 100, "Lunchtime walk"],
      ["walk", 35, 135, "Walk home"],
    ].map(([type, minutes, calories, notes], i) => ({
      id: `john-activity-${i}`,
      date: addDays(day, -2 * i),
      type,
      minutes,
      calories,
      weight: 82,
      notes,
    })),
  );
  add(
    "progress",
    [82.6, 82.3, 82].map((weight, i) => ({
      id: `john-progress-${i}`,
      date: addDays(day, -7 * (2 - i)),
      weight,
      frequency: "weekly",
      notes: [
        "Walked more this week.",
        "Packed lunch on three days.",
        "Kept a steadier routine.",
      ][i],
    })),
    true,
  );
  add(
    "logs",
    [
      ["Breakfast", "Date and oat porridge", 365, 13, 56, 10],
      ["Lunch", "Chickpea and tomato bowl", 485, 18, 70, 15],
      ["Dinner", "Chicken and vegetable couscous", 610, 36, 70, 20],
      ["Breakfast", "Yogurt, apple and almonds", 315, 15, 35, 13],
      ["Lunch", "Tomato lentil soup and bread", 460, 20, 69, 11],
      ["Dinner", "Roasted vegetables and rice", 510, 13, 78, 16],
      ["Snack", "Apple and peanut butter", 230, 6, 30, 10],
      ["Lunch", "Egg and harissa toast", 385, 17, 43, 16],
    ].map(([slot, name, calories, protein, carbs, fat], i) => ({
      id: `john-food-${i}`,
      date: addDays(day, -Math.floor(i / 2)),
      slot,
      name,
      emoji: "🍽️",
      servings: 1,
      nutrition: { calories, protein, carbs, fat },
      source: "Fictional demo meal",
    })),
  );
  if (!journal.plan.some((entry) => entry.id.startsWith("john-plan-"))) {
    const [{ recipes }, prices] = await Promise.all([
      loadCatalogue(),
      availablePrices(),
    ]);
    const { stores, storePolicy } = journal.profile;
    const next = [0, 1, 2].flatMap((offset) => {
      const date = addDays(day, offset);
      return ["Breakfast", "Dinner"].flatMap((slot) => {
        if (
          journal.plan.some(
            (entry) => entry.date === date && entry.slot === slot,
          )
        )
          return [];
        const choices = recipes.filter(
          (recipe) =>
            recipe.category === slot &&
            recipe.reviewStatus !== "rejected" &&
            hasRecipeAccess({ demo: true }, recipe.id) &&
            recipeCanBePriced(recipe, prices, stores, storePolicy),
        );
        const recipe = choices[offset % choices.length];
        return recipe
          ? [
              {
                id: `john-plan-${offset}-${slot}`,
                date,
                slot,
                recipeId: recipe.id,
                recipeVersion: recipe.version,
                servings: 1,
                extra: 0,
                snapshot: recipe,
                goalRevisionId: journal.goalHistory[0]?.id,
                targetRevisionId: journal.targetHistory[0]?.id,
              },
            ]
          : [];
      });
    });
    if (next.length) {
      changes.plan = [...journal.plan, ...next].sort((a, b) =>
        a.date.localeCompare(b.date),
      );
      const week = weekStart();
      if (!journal.shopping || journal.shopping.week < week) {
        changes.shopping = quoteBasket({
          plan: changes.plan,
          logs: changes.logs || journal.logs,
          pantry: journal.pantry,
          prices,
          stores,
          policy: storePolicy,
          week,
          budget: Math.round(journal.profile.budget * 1000),
        });
        if (journal.shopping)
          changes.shoppingHistory = [
            journal.shopping,
            ...journal.shoppingHistory.filter(
              (row) => row.week !== journal.shopping.week,
            ),
          ].slice(0, 14);
      }
    }
  }
  const notifications = journal.notifications.map((row) =>
    row.id === "demo-welcome" && row.text.includes("Amine")
      ? { ...row, text: "John Smith is a shared, fictional classroom account." }
      : row,
  );
  if (notifications.some((row, i) => row !== journal.notifications[i]))
    changes.notifications = notifications;
  if (Object.keys(changes).length)
    await Journal.updateOne(
      { owner, revision: journal.revision },
      { $set: changes, $inc: { revision: 1 } },
    );
}

export async function seedAccounts() {
  await User.init();
  const entries = [
    !config.production &&
      process.env.SEED_DEMO === "true" && {
        email: "amine@wellora.com",
        username: "amine",
        firstName: "John",
        lastName: "Smith",
        demo: true,
        role: "user",
        password: process.env.DEMO_PASSWORD || "12345678",
      },
    process.env.SEED_ADMIN === "true" && {
      email: (process.env.ADMIN_EMAIL || "admin@wellora.com").toLowerCase(),
      username: "admin",
      firstName: "Wellora",
      lastName: "Admin",
      role: "admin",
      password:
        process.env.ADMIN_PASSWORD || (!config.production ? "12345678" : ""),
    },
  ].filter(Boolean);
  for (const { password, ...entry } of entries) {
    if (password.length < (config.production ? 16 : 8))
      throw new Error("Configure a valid seed password.");
    const existing = await User.findOne({ email: entry.email });
    if (existing) {
      if (existing.role !== entry.role || existing.demo !== Boolean(entry.demo))
        throw new Error("Seed identity already belongs to another account.");
      if (entry.demo) {
        await User.updateOne(
          { _id: existing._id, demo: true },
          {
            $set: { firstName: "John", lastName: "Smith" },
            $unset: { subscription: "" },
          },
        );
        await seedDemoJournal(existing._id);
        await enrichDemoJournal(existing._id);
      }
      continue;
    }
    const user = await User.create({
      ...entry,
      adultConfirmedAt: new Date(),
      passwordHash: await hashPassword(password),
    });
    if (entry.demo) {
      await seedDemoJournal(user._id);
      await enrichDemoJournal(user._id);
    }
  }
  return entries.length;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  await connectDatabase();
  try {
    console.log(`Seed identities enabled: ${await seedAccounts()}`);
  } finally {
    await mongoose.disconnect();
  }
}
