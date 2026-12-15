import { achievements, treeStages } from "../../frontend/src/data/achievements.js";
import { addDays, today, weekStart } from "../../frontend/src/lib/core.js";
import { Journal } from "../../database/models.js";

const count = (values) => new Set(values.filter(Boolean)).size;
const dayRows = (rows, date) =>
  rows.filter((row) => row.date && row.date <= date);
const weekKeys = (rows) => [
  ...new Set(rows.map(({ date }) => weekStart(date))),
];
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

export function assessProgress(journal, user, date = today()) {
  const logs = dayRows(journal.logs ?? [], date);
  const plan = [
    ...(journal.plan ?? []),
    ...(journal.planHistory ?? []).flatMap((week) => week.entries ?? []),
  ];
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
  const foodWeeks = weekKeys(logs);
  const movementWeeks = new Set(weekKeys(movement));
  const leftovers = new Set(
    plan.filter((entry) => entry.leftoverFrom).map(({ id }) => id),
  );
  const metrics = {
    food: count(logs.map(({ date }) => date)),
    planning: count(
      plan.filter(({ snapshot }) => snapshot).map(({ date }) => date),
    ),
    // Cooking progress counts distinct dishes across repeat logs.
    cooking: count(logs.map(({ snapshot }) => snapshot?.id)),
    pantry: count(
      (journal.pantry ?? [])
        .filter(({ quantity }) => quantity > 0)
        .map(({ key }) => key),
    ),
    shopping: count(
      baskets
        .filter(({ items }) => items?.some((item) => item.purchased))
        .map(({ week }) => week),
    ),
    cuisines: count(logs.map(({ snapshot }) => snapshot?.origin)),
    movement: count(movement.map(({ date }) => date)),
    checkins: weekKeys(dayRows(journal.progress ?? [], date)).length,
    balanced: foodWeeks.filter((week) => movementWeeks.has(week)).length,
    budget: count(
      closed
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
    premium: user.subscription?.startedAt ? 1 : 0,
  };
  return metrics;
}

export function growthStage(awards) {
  const points = awards.filter(({ id }) => id !== "going-premium").length;
  const stage = treeStages.findLastIndex(([, required]) => points >= required);
  return { points, stage, next: treeStages[stage + 1]?.[1] ?? null };
}

export function progressionFor(journal, user, date = today()) {
  const stored = journal.progression ?? {};
  const metrics = assessProgress(journal, user, date);
  const eligible = achievements.filter(
    ({ metric, target }) => metrics[metric] >= target,
  );
  const seeded = user.demo && !stored.demoSeeded;
  const premiumDate = user.subscription?.startedAt
    ? new Date(user.subscription.startedAt).toISOString().slice(0, 10)
    : null;
  const previous = stored.awards ?? [];
  const latestSeedDate = previous.find(
    ({ id }) => id === optionalDemoAward,
  )?.date;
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
  const usePremiumInSample = (seeded && premiumDate) || enrolledBeforeSeeding;
  const awards = seeded
    ? demoAwards
        .filter((id) => !usePremiumInSample || id !== optionalDemoAward)
        .map((id, index) => ({
          id,
          date: addDays(date, index - demoAwards.length),
        }))
    : previous.filter(
        ({ id }) => !enrolledBeforeSeeding || id !== optionalDemoAward,
      );
  const known = new Set(awards.map(({ id }) => id));
  const demoBaseline = seeded
    ? eligible.filter(({ id }) => id !== "going-premium").map(({ id }) => id)
    : [...(stored.demoBaseline ?? [])];
  if (usePremiumInSample && !demoBaseline.includes(optionalDemoAward))
    demoBaseline.push(optionalDemoAward);
  for (const entry of eligible) {
    if (!known.has(entry.id) && !demoBaseline.includes(entry.id)) {
      const earned = entry.metric === "premium" ? premiumDate : date;
      awards.push({ id: entry.id, date: earned });
    }
  }
  const growth = growthStage(awards);
  const changed = seeded || awards.length !== (stored.awards?.length ?? 0);
  const persisted = changed
    ? {
        awards,
        ...growth,
        demoSeeded: Boolean(user.demo),
        demoBaseline,
        version: (stored.version ?? 0) + 1,
      }
    : null;
  return { current: { awards, metrics, ...growth }, persisted };
}

export async function memberProgress(journal, user) {
  let visible = progressionFor(journal, user);
  if (!visible.persisted) return visible.current;
  // Preserve an award earned in another request without changing the journal's edit revision.
  const result = await Journal.updateOne(
    {
      _id: journal._id,
      revision: journal.revision,
      "progression.version": journal.progression?.version ?? { $exists: false },
    },
    { $set: { progression: visible.persisted } },
    { timestamps: false },
  );
  if (result.matchedCount) return visible.current;
  const newer = await Journal.findById(journal._id).lean();
  if (!newer) return { awards: [], metrics: {}, ...growthStage([]) };
  visible = progressionFor(newer, user);
  if (!visible.persisted) return visible.current;
  const known = newer.progression?.awards ?? [];
  return { ...visible.current, awards: known, ...growthStage(known) };
}
