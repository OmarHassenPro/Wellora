import { achievements, treeStages } from "../../frontend/src/data/achievements.js";
import { addDays, today, weekStart } from "../../frontend/src/lib/core.js";
import { Journal } from "../../database/models.js";

// Count distinct nonempty values across repeated records.
const count = (values) => new Set(values.filter(Boolean)).size;
const dayRows = (rows, date) =>
  rows.filter((row) => row.date && row.date <= date);
// Group activity dates by their week start.
const weekKeys = (rows) => [
  ...new Set(rows.map(({ date }) => weekStart(date))),
];
// Define the sample collection independently of live awards.
const demoAwards = [
  "food-1",
  "food-3",
  "food-5",
  "planning-1",
  "planning-3",
  "cooking-1",
  "cooking-3",
  "pantry-1",
  "pantry-3",
  "pantry-8",
  "shopping-1",
  "cuisines-1",
  "cuisines-2",
  "movement-1",
  "checkins-1",
  "balanced-1",
];
const optionalDemoAward = "balanced-1";

// Derive eligibility from recorded activity.
export function assessProgress(journal, user, date = today()) {
  const logs = dayRows(journal.logs ?? [], date);
  const plan = [
    ...(journal.plan ?? []),
    ...(journal.planHistory ?? []).flatMap((week) => week.entries ?? []),
  ];
  // Combine activity records into day-based progress.
  const movement = dayRows(
    [
      ...(journal.activities ?? []),
      ...(journal.stepLogs ?? []).filter(({ steps }) => steps > 0),
    ],
    date,
  );
  const baskets = [journal.shopping, ...(journal.shoppingHistory ?? [])].filter(
    Boolean,
  );
  // A completed basket needs a purchase and no outstanding quantities.
  const closed = baskets.filter(
    ({ items }) =>
      items?.some((item) => item.purchased) &&
      items.every((item) => item.purchased || item.needed <= 0),
  );
  // Use distinct weeks to avoid rewarding duplicate logs.
  const foodWeeks = weekKeys(logs);
  // Sets make it inexpensive to check whether a week includes both kinds of activity.
  const movementWeeks = new Set(weekKeys(movement));
  const leftovers = new Set(
    plan.filter((entry) => entry.leftoverFrom).map(({ id }) => id),
  );
  // Use metric keys shared with the achievement definitions.
  const metrics = {
    food: count(logs.map(({ date }) => date)),
    planning: count(
      plan.filter(({ snapshot }) => snapshot).map(({ date }) => date),
    ),
    // Cooking progress counts distinct dishes across repeat logs.
    cooking: count(logs.map(({ snapshot }) => snapshot?.id)),
    pantry: count(
      (journal.pantry ?? [])
        // Depleted batches no longer count as available stock.
        .filter(({ quantity }) => quantity > 0)
        .map(({ key }) => key),
    ),
    shopping: count(
      baskets
        // Only baskets containing a purchase count as shopping activity.
        .filter(({ items }) => items?.some((item) => item.purchased))
        .map(({ week }) => week),
    ),
    // Count distinct origins from logged snapshots so later catalogue changes do not rewrite history.
    cuisines: count(logs.map(({ snapshot }) => snapshot?.origin)),
    // Several activities on one date count as one active day.
    movement: count(movement.map(({ date }) => date)),
    checkins: weekKeys(dayRows(journal.progress ?? [], date)).length,
    // Count weeks shared by food and movement records.
    balanced: foodWeeks.filter((week) => movementWeeks.has(week)).length,
    budget: count(
      closed
        // Require recorded spending before comparing against budget.
        .filter(
          ({ totals, budget }) =>
            Number.isFinite(totals?.actual) &&
            budget > 0 &&
            totals.actual <= budget,
        )
        .map(({ week }) => week),
    ),
    leftovers: count(
      logs.filter((log) => leftovers.has(log.planId)).map(({ date }) => date),
    ),
    variations: count(
      (journal.recipeVariations ?? []).map(
        ({ recipe }) => recipe?.baseRecipeId,
      ),
    ),
    // A recorded start captures historical membership.
    premium: user.subscription?.startedAt ? 1 : 0,
  };
  return metrics;
}

export function growthStage(awards) {
  // Premium membership alone adds no growth points.
  const points = awards.filter(({ id }) => id !== "going-premium").length;
  const stage = treeStages.findLastIndex(([, required]) => points >= required);
  return { points, stage, next: treeStages[stage + 1]?.[1] ?? null };
}

export function progressionFor(journal, user, date = today()) {
  // Allow journals created before badges were introduced.
  const stored = journal.progression ?? {};
  const metrics = assessProgress(journal, user, date);
  // Each badge supplies its own metric and threshold.
  const eligible = achievements.filter(
    ({ metric, target }) => metrics[metric] >= target,
  );
  // Seed sample badges once per demo journal.
  const seeded = user.demo && !stored.demoSeeded;
  // The membership badge can use the recorded plan start instead of today's date.
  const premiumDate = user.subscription?.startedAt
    ? new Date(user.subscription.startedAt).toISOString().slice(0, 10)
    : null;
  // Keep previously awarded milestones across recalculations.
  const previous = stored.awards ?? [];
  const latestSeedDate = previous.find(
    ({ id }) => id === optionalDemoAward,
  )?.date;
  // Recognize older sample accounts by their original award pattern.
  const enrolledBeforeSeeding =
    user.demo &&
    stored.version === 1 &&
    latestSeedDate &&
    previous.length === demoAwards.length + 1 &&
    previous.every(
      ({ id }) => demoAwards.includes(id) || id === "going-premium",
    ) &&
    previous.some(
      ({ id, date: earned }) =>
        id === "going-premium" && earned <= addDays(latestSeedDate, 1),
    );
  // Keep the sample consistent with prior enrollment.
  const usePremiumInSample = (seeded && premiumDate) || enrolledBeforeSeeding;
  const awards = seeded
    ? demoAwards
        // Make space for the premium award in the sample set.
        .filter((id) => !usePremiumInSample || id !== optionalDemoAward)
        .map((id, index) => ({
          id,
          // Spread sample awards over earlier dates.
          date: addDays(date, index - demoAwards.length),
        }))
    : previous.filter(
        ({ id }) => !enrolledBeforeSeeding || id !== optionalDemoAward,
      );
  // Index awarded IDs to avoid repeat unlocks.
  const known = new Set(awards.map(({ id }) => id));
  const demoBaseline = seeded
    ? eligible.filter(({ id }) => id !== "going-premium").map(({ id }) => id)
    : [...(stored.demoBaseline ?? [])];
  if (usePremiumInSample && !demoBaseline.includes(optionalDemoAward))
    demoBaseline.push(optionalDemoAward);
  for (const entry of eligible) {
    // Skip awards already earned or included in the demo baseline.
    if (!known.has(entry.id) && !demoBaseline.includes(entry.id)) {
      const earned = entry.metric === "premium" ? premiumDate : date;
      awards.push({ id: entry.id, date: earned });
    }
  }
  // Recompute tree progress after adding awards.
  const growth = growthStage(awards);
  const changed = seeded || awards.length !== (stored.awards?.length ?? 0);
  // Skip persistence when the award state is unchanged.
  const persisted = changed
    ? {
        awards,
        ...growth,
        // Remember whether sample initialization has run.
        demoSeeded: Boolean(user.demo),
        demoBaseline,
        version: (stored.version ?? 0) + 1,
      }
    : null;
  // Expose current metrics separately from fields requiring storage.
  return { current: { awards, metrics, ...growth }, persisted };
}

export async function memberProgress(journal, user) {
  let visible = progressionFor(journal, user);
  // Avoid a database write when the visible state needs no update.
  if (!visible.persisted) return visible.current;
  // Preserve an award earned in another request without changing the journal's edit revision.
  const result = await Journal.updateOne(
    {
      _id: journal._id,
      // Detect journal edits during badge calculation.
      revision: journal.revision,
      // Match missing versions on journals created before progression tracking.
      "progression.version": journal.progression?.version ?? { $exists: false },
    },
    { $set: { progression: visible.persisted } },
    { timestamps: false },
  );
  // Only accept the calculated awards immediately when the expected document matched.
  if (result.matchedCount) return visible.current;
  // Recalculate from the winning write after a revision conflict.
  const newer = await Journal.findById(journal._id).lean();
  if (!newer) return { awards: [], metrics: {}, ...growthStage([]) };
  visible = progressionFor(newer, user);
  if (!visible.persisted) return visible.current;
  // Use committed awards after a concurrent update.
  const known = newer.progression?.awards ?? [];
  return { ...visible.current, awards: known, ...growthStage(known) };
}
