import { foods, recipes, products } from "./catalog";
import {
  today,
  addDays,
  weekStart,
  recipeNutrition,
  scaleNutrition,
  buildShopping,
} from "../lib/core";
// Create independent empty collections for each sample account.
export function blankAccount(id, firstName, lastName, email, role = "user") {
  return {
    id,
    firstName,
    lastName,
    email,
    username: role === "admin" ? "admin" : email.split("@")[0],
    role,
    status: "active",
    onboarded: false,
    createdAt: today(),
    profile: null,
    targets: { calories: 2200, protein: 138, carbs: 248, fat: 73 },
    logs: [],
    activities: [],
    stepLogs: [],
    progress: [],
    pantry: [],
    plan: [],
    planHistory: [],
    shopping: null,
    targetHistory: [],
    goalHistory: [],
    notifications: [],
    favorites: [],
    savedMeals: [],
  };
}
// Build example dates relative to today so the sample journal remains recent.
export function createSeed() {
  const date = today(),
    monday = weekStart(date);
  const demo = blankAccount("demo", "Amine", "Ben Ali", "amine@wellora.demo");
  demo.onboarded = true;
  demo.profile = {
    firstName: "Amine",
    lastName: "Ben Ali",
    birthDate: "1999-05-18",
    sex: "male",
    height: 178,
    weight: 82,
    targetWeight: 78,
    startingWeight: 85,
    goal: "loss",
    targetDate: addDays(date, 100),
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
    avatar: null,
  };
  demo.plan = Array.from({ length: 7 }, (_, i) =>
    ["Breakfast", "Lunch", "Dinner", "Snack"].map((slot, j) => {
      const ids = [
        ["overnight", "ojja", "yogurt-bowl"],
        ["couscous-bowl", "tuna-salad", "lablabi"],
        ["lentil-soup", "chicken-rice", "potato-plate"],
        ["dates-snack", "yogurt-snack", "apple-snack"],
      ];
      // Rotate through sample recipes rather than repeating one dish on every date.
      const recipeId = ids[j][i % 3];
      return {
        id: `plan-${i}-${j}`,
        date: addDays(monday, i),
        slot,
        recipeId,
        servings: 1,
        snapshot: recipes.find((r) => r.id === recipeId),
      };
    }),
  ).flat();
  demo.logs = Array.from({ length: 5 }, (_, i) => {
    const r = recipes[i % 3];
    return {
      id: `history-${i}`,
      date: addDays(date, -i - 1),
      slot: "Breakfast",
      name: r.name,
      emoji: r.emoji,
      nutrition: recipeNutrition(r, foods),
      servings: 1,
      source: "Demo history",
    };
  });
  // Link today's sample entries to the same date used by the dashboard.
  const todays = demo.plan.filter((p) => p.date === date).slice(0, 2);
  demo.logs.push(
    ...todays.map((p) => ({
      id: `log-${p.id}`,
      date,
      slot: p.slot,
      name: p.snapshot.name,
      emoji: p.snapshot.emoji,
      nutrition: recipeNutrition(p.snapshot, foods),
      servings: 1,
      source: "Planned meal",
      planId: p.id,
    })),
  );
  demo.progress = Array.from({ length: 6 }, (_, i) => ({
    id: `weigh-${i}`,
    date: addDays(date, -35 + i * 7),
    weight: [85, 84.5, 84.1, 83.3, 82.7, 82][i],
    notes: i === 5 ? "Feeling more consistent." : "",
    frequency: "weekly",
    waist: null,
    photo: null,
  }));
  demo.stepLogs = [{ id: "steps-today", date, steps: 6240 }];
  demo.activities = [
    {
      id: "walk-yesterday",
      date: addDays(date, -1),
      type: "walk",
      minutes: 35,
      calories: 134,
      weight: 82,
      notes: "An evening walk",
      steps: 3500,
    },
  ];
  demo.pantry = [
    {
      id: "pantry-oats",
      foodId: "oats",
      quantity: 200,
      unit: "g",
      expiry: addDays(date, 90),
    },
    {
      id: "pantry-oil",
      foodId: "oil",
      quantity: 250,
      unit: "ml",
      expiry: addDays(date, 180),
    },
    { id: "pantry-rice", foodId: "rice", quantity: 150, unit: "g", expiry: "" },
  ];
  demo.shopping = {
    week: monday,
    budget: 140000,
    storePolicy: "multiple",
    stores: ["Carrefour", "Monoprix"],
    createdAt: date,
    items: buildShopping(
      demo.plan,
      recipes,
      products,
      demo.pantry,
      ["Carrefour", "Monoprix"],
      "multiple",
    ),
    extraItems: [],
    sourceVersion: 1,
  };
  demo.notifications = [
    {
      id: "welcome",
      title: "Welcome to your Wellora demo",
      text: "Meet Amine, a fictional member. Explore freely; reset the demo whenever you like.",
      date,
      read: false,
    },
    {
      id: "check-in",
      title: "A little moment for your progress",
      text: "Your weekly check-in is ready. You can update the entry for this week.",
      date,
      read: false,
    },
  ];
  const admin = blankAccount(
    "admin",
    "Wellora",
    "Admin",
    "admin@wellora.com",
    "admin",
  );
  admin.onboarded = true;
  return {
    version: 1,
    users: [demo, admin],
    recipes,
    products,
    reports: [
      {
        id: "report-1",
        reporter: "Demo member",
        target: "Sample catalogue entry",
        reason: "Check the example nutrition values",
        status: "open",
        date,
        notes: "",
      },
    ],
  };
}
