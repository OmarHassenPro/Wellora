import {
  buildShopping,
  isSafeRecipe,
  nutrients,
  round,
  toMillimes,
  today,
  uid,
  weekStart,
} from "./core.js";

export function fitsProfile(recipe, foods, profile) {
  if (
    recipe.reviewStatus !== "approved" ||
    !isSafeRecipe(recipe, foods, profile?.allergies)
  )
    return false;
  const ingredients = recipe.ingredients.map((part) =>
    foods.find((food) => food.id === part.foodId),
  );
  if (ingredients.some((food) => !food)) return false;
  const ids = ingredients.map((food) => food.id);
  if (
    profile?.diet === "Vegetarian" &&
    ids.some((id) => ["chicken", "tuna"].includes(id))
  )
    return false;
  if (
    profile?.diet === "Vegan" &&
    ids.some((id) => ["chicken", "tuna", "egg", "milk", "yogurt"].includes(id))
  )
    return false;
  if (profile?.diet === "Pescatarian" && ids.includes("chicken")) return false;
  const names = [
    recipe.name,
    ...ingredients.flatMap((food) => [food.name, food.id]),
  ]
    .join(" ")
    .toLowerCase();
  const dislikes = (profile?.dislikes || "")
    .toLowerCase()
    .split(/[,;\n]/)
    .map((name) => name.trim().replace(/s$/, ""))
    .filter(Boolean);
  return !dislikes.some((word) => names.includes(word));
}

export function listFromPlan(user, catalog, week, stores, policy) {
  const previous = user.shopping;
  const sameWeek = previous?.week === week;
  const purchased = sameWeek
    ? previous.items.filter((item) => item.purchased && !item.custom)
    : [];
  const extras = sameWeek ? previous.items.filter((item) => item.custom) : [];
  // Purchases kept outside the pantry still cover this week's requirement.
  const outsidePantry = purchased
    .filter((item) => item.addedToPantry === false)
    .map((item) => ({
      foodId: item.foodId,
      quantity: (item.actualCount ?? item.count) * item.packageSize,
    }));
  const needed = buildShopping(
    user.plan.filter((entry) => weekStart(entry.date) === week),
    catalog.recipes,
    catalog.products,
    [...user.pantry, ...outsidePantry],
    stores,
    policy,
  );
  const purchasedFoods = new Set(purchased.map((item) => item.foodId));
  const items = needed.filter(
    (item) => item.needed > 0 || !purchasedFoods.has(item.foodId),
  );
  // Give each receipt its own identity, including when another package of the same food is still needed.
  const receipts = purchased.map((item) => ({
    ...item,
    id: item.receiptId || item.id,
    receiptId: item.receiptId || item.id,
  }));
  const receiptIds = new Set(receipts.map((item) => item.id));
  return {
    week,
    stores,
    storePolicy: policy,
    budget: sameWeek
      ? previous.budget
      : toMillimes(user.profile?.budget || 120),
    createdAt: sameWeek ? previous.createdAt : today(),
    needsRefresh: false,
    items: [
      ...items.map((item) =>
        receiptIds.has(item.id) ? { ...item, id: uid() } : item,
      ),
      ...receipts,
      ...extras,
    ],
  };
}

export function revisePlan(user, catalog, entry, label) {
  const exists = user.plan.some((row) => row.id === entry.id);
  const plan = exists
    ? user.plan.map((row) => (row.id === entry.id ? entry : row))
    : [...user.plan, entry];
  const updated = {
    ...user,
    plan,
    planHistory: [
      { id: uid(), date: today(), label, entries: user.plan },
      ...user.planHistory,
    ],
  };
  const week = weekStart(entry.date);
  if (user.shopping ? user.shopping.week === week : week === weekStart()) {
    updated.shopping = listFromPlan(
      updated,
      catalog,
      week,
      user.shopping?.stores || user.profile.stores,
      user.shopping?.storePolicy || user.profile.storePolicy,
    );
    if (user.shopping)
      updated.shoppingHistory = [
        user.shopping,
        ...(user.shoppingHistory || []),
      ].slice(0, 15);
  }
  return updated;
}

export function reviseTargetPlan(
  user,
  catalog,
  previousTargets,
  effectiveDate = today(),
) {
  if (
    !previousTargets?.calories ||
    nutrients.every((key) => user.targets[key] === previousTargets[key])
  )
    return user;
  const logged = new Set(user.logs.map((log) => log.planId));
  const changedWeeks = new Set();
  const scale = user.targets.calories / previousTargets.calories;
  const revisionId = user.targetHistory[0]?.id || uid();
  const plan = user.plan.map((entry) => {
    if (entry.date < effectiveDate || logged.has(entry.id)) return entry;
    changedWeeks.add(weekStart(entry.date));
    return {
      ...entry,
      targetRevisionId: revisionId,
      targets: { ...user.targets },
      servings: Math.min(10, Math.max(0.1, round(entry.servings * scale, 1))),
    };
  });
  if (!changedWeeks.size) return user;
  const updated = {
    ...user,
    plan,
    planHistory: [
      {
        id: uid(),
        date: effectiveDate,
        label: "Targets revised",
        entries: user.plan,
      },
      ...user.planHistory,
    ],
  };
  if (user.shopping && changedWeeks.has(user.shopping.week)) {
    updated.shopping = listFromPlan(
      updated,
      catalog,
      user.shopping.week,
      user.shopping.stores,
      user.shopping.storePolicy,
    );
    updated.shoppingHistory = [
      user.shopping,
      ...(user.shoppingHistory || []),
    ].slice(0, 15);
  }
  return updated;
}
