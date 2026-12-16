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

// Check member restrictions before considering a recipe.
export function fitsProfile(recipe, foods, profile) {
  if (
    recipe.reviewStatus !== "approved" ||
    !isSafeRecipe(recipe, foods, profile?.allergies)
  )
    return false;
  // Resolve food references before inspecting dietary attributes.
  const ingredients = recipe.ingredients.map((part) =>
    foods.find((food) => food.id === part.foodId),
  );
  // Reject incomplete food references before dietary checks.
  if (ingredients.some((food) => !food)) return false;
  const ids = ingredients.map((food) => food.id);
  if (
    profile?.diet === "Vegetarian" &&
    ids.some((id) => ["chicken", "tuna"].includes(id))
  )
    return false;
  // Check animal ingredients independently of allergy rules.
  if (
    profile?.diet === "Vegan" &&
    ids.some((id) => ["chicken", "tuna", "egg", "milk", "yogurt"].includes(id))
  )
    return false;
  // Exclude chicken from the pescatarian path.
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
    // Normalize simple plurals before comparing disliked ingredients.
    .map((name) => name.trim().replace(/s$/, ""))
    .filter(Boolean);
  // Exclude dishes containing a normalized dislike.
  return !dislikes.some((word) => names.includes(word));
}

export function listFromPlan(user, catalog, week, stores, policy) {
  const previous = user.shopping;
  // Keep receipts attached to the week they were bought.
  const sameWeek = previous?.week === week;
  const purchased = sameWeek
    ? previous.items.filter((item) => item.purchased && !item.custom)
    : [];
  // Keep manual extras only when rebuilding the same week.
  const extras = sameWeek ? previous.items.filter((item) => item.custom) : [];
  // Purchases kept outside the pantry still cover this week's requirement.
  const outsidePantry = purchased
    .filter((item) => item.addedToPantry === false)
    .map((item) => ({
      foodId: item.foodId,
      // Convert purchased packs into ingredient units.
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
  // Track food identities separately from receipts because a food can be purchased twice.
  const purchasedFoods = new Set(purchased.map((item) => item.foodId));
  // Keep a purchased food on the list if more is still needed.
  const items = needed.filter(
    (item) => item.needed > 0 || !purchasedFoods.has(item.foodId),
  );
  // Give each receipt its own identity, including when another package of the same food is still needed.
  const receipts = purchased.map((item) => ({
    ...item,
    id: item.receiptId || item.id,
    // Preserve the original receipt identity across rebuilds.
    receiptId: item.receiptId || item.id,
  }));
  const receiptIds = new Set(receipts.map((item) => item.id));
  // Keep basket settings alongside the rebuilt rows.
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

// Apply entry and basket updates to a single returned state.
export function revisePlan(user, catalog, entry, label) {
  const exists = user.plan.some((row) => row.id === entry.id);
  // Replace by entry ID so repeated recipes stay independent.
  const plan = exists
    ? user.plan.map((row) => (row.id === entry.id ? entry : row))
    : [...user.plan, entry];
  // Keep the prior schedule available for history.
  const updated = {
    ...user,
    plan,
    planHistory: [
      // Save the pre-edit schedule for plan history.
      { id: uid(), date: today(), label, entries: user.plan },
      ...user.planHistory,
    ],
  };
  const week = weekStart(entry.date);
  // Rebuild only the basket associated with the edited week.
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
      // Retain the fifteen most recent basket snapshots.
      ].slice(0, 15);
  }
  return updated;
}

// Propagate changed targets only to eligible plan entries.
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
  // Preserve recorded meals when adapting the remaining portions to new targets.
  const logged = new Set(user.logs.map((log) => log.planId));
  // Track each affected week once even when several meals change.
  const changedWeeks = new Set();
  // Scale portions by the ratio of new to previous calories.
  const scale = user.targets.calories / previousTargets.calories;
  const revisionId = user.targetHistory[0]?.id || uid();
  const plan = user.plan.map((entry) => {
    // Preserve historical portions and meals already logged.
    if (entry.date < effectiveDate || logged.has(entry.id)) return entry;
    changedWeeks.add(weekStart(entry.date));
    return {
      ...entry,
      targetRevisionId: revisionId,
      targets: { ...user.targets },
      // Clamp scaled portions to the supported serving range.
      servings: Math.min(10, Math.max(0.1, round(entry.servings * scale, 1))),
    };
  });
  // Preserve object identity when no week needs updating.
  if (!changedWeeks.size) return user;
  const updated = {
    ...user,
    plan,
    planHistory: [
      {
        id: uid(),
        date: effectiveDate,
        label: "Targets revised",
        // Archive the schedule before applying the new targets.
        entries: user.plan,
      },
      ...user.planHistory,
    ],
  };
  // Only rebuild shopping if its week was affected.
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
