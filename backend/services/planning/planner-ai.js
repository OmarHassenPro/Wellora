import { z } from "zod";
import { fallback, providerCall, providers, useQuota } from "../../routes/ai.js";
import { plannerShortlist } from "./planning-service.js";
import { hasAcceptedTerms } from "../../../frontend/src/lib/terms.js";

export async function rankWeeklyRecipes(user, state, recipes, prices, options) {
  const list = providers().filter((provider) => provider.privateText);
  if (!list.length || !hasAcceptedTerms(user)) return [];
  const shortlist = plannerShortlist(state, recipes, prices, options);
  // Skip ranking when a meal slot has no eligible recipes.
  if (shortlist.some(({ choices }) => choices.length === 0)) return [];
  const ids = new Set(
    shortlist.flatMap(({ choices }) => choices.map(({ id }) => id)),
  );
  // Reject duplicate IDs and recipes outside the shortlist.
  const shape = z.object({
    recipeIds: z
      .array(z.string())
      .min(1)
      .max(48)
      .refine(
        (ranked) =>
          new Set(ranked).size === ranked.length &&
          ranked.every((id) => ids.has(id)),
      ),
  });
  try {
    await useQuota(user);
    const result = await fallback(
      list,
      (provider) =>
        providerCall(
          { ...provider, privateInput: true },
          `Rank the candidates for each meal type in this weekly plan. They are already eligible for the kitchen equipment, diet, stores and ingredient preferences. Prefer lower nutritionFit scores. Prefer variety and shared ingredients so packages can cover multiple meals. A meal checkout estimate includes whole packages and cannot be multiplied by days to get the week's cost. Servings include all diners. Return {"recipeIds":["best-id","next-id"]} using only listed IDs, with the most suitable recipes first. Weekly budget: ${options.weeklyBudget / 1000} TND. Diners: ${options.people}. Days: ${options.days}. Prefer different dishes: ${!options.repeat}. Candidates: ${JSON.stringify(shortlist)}`,
        ),
      shape,
    );
    return result.recipeIds;
  } catch (error) {
    // An empty ranking lets the planner continue with its own scores.
    if (error.status === 422 || error.status === 429 || error.status === 503)
      return [];
    throw error;
  }
}
