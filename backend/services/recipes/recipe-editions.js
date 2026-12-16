import { round } from "../../../frontend/src/lib/core.js";
import groceryIngredients from "../../../database/data/recipes/grocery-ingredients.json" with { type: "json" };
import groceryEditions from "../../../database/data/recipes/grocery-editions.json" with { type: "json" };
import { createHash } from "node:crypto";

// Reuse this source across Tunisian recipe stories.
const tunisia = [
  "Discover Tunisia",
  "https://www.discovertunisia.com/uk/en/treat-your-taste-buds-in-tunisia",
];

export const groceryEditionIngredients = [
  ...groceryIngredients,
  {
    ingredient_id: "chickpeas_dry",
    name: "dried chickpeas",
    unit: "g",
    weight_basis: "dry/uncooked",
    quantity: 100,
    nutrition_calculation_weight_g: 100,
    known_allergens: [],
    source_id: "USDA_FDC_173756",
    source_url:
      "https://fdc.nal.usda.gov/fdc-app.html#/food-details/173756/nutrients",
    reference_nutrients_per_100g: {
      calories_kcal: 378,
      protein_g: 20.47,
      carbohydrates_g: 62.95,
      fat_g: 6.04,
      fibre_g: 12.2,
      sugar_g: 10.7,
      sodium_mg: 24,
    },
  },
];

const editions = {
  "WEL-B-001": {
    story:
      "In Tunisia, ojja can be breakfast, lunch or supper. Bread is part of the ritual. Tear off a piece and scoop up the tomato sauce and eggs straight from the pan.",
    source: tunisia,
  },
  "WEL-B-006": {
    story:
      "Slata mechouia belongs to the Tunisian table as a grilled salad. Charring peppers and tomatoes gives it its smoky character, and olive oil is a familiar finishing touch. Putting it on toast with egg turns that side dish into a breakfast.",
    source: tunisia,
  },
  "WEL-B-011": {
    swaps: [["basil", "parsley"]],
    steps: {
      3: "Lay sliced tomato over the ricotta and scatter over the chopped parsley.",
    },
    story:
      "In Tuscany, a slice of bread with good olive oil is a dish in its own right. This ricotta and tomato toast takes its cue from bruschetta and finishes with fresh parsley.",
    source: [
      "Italia.it",
      "https://www.italia.it/en/tuscany/things-to-do/pdo-and-pgi-foods-in-tuscany",
    ],
  },
  "WEL-B-012": {
    story:
      "At a Spanish tapas bar, you can order a pincho de tortilla, a small portion of potato omelette. Potatoes and eggs are the familiar base, and many cooks add onion before turning the tortilla in the pan.",
    source: [
      "Spain's official tourism website",
      "https://www.spain.info/en/top/recommended-popular-spanish-tapas/",
    ],
  },
  "WEL-B-042": {
    name: "Canadian-Inspired Apple and Honey Oats",
    swaps: [["maple_syrup", "honey"]],
    steps: {
      2: "Dice the apple and gently soften it in a covered skillet over low heat.",
      4: "Top the bowls with walnuts and the measured honey.",
    },
    story:
      "In Canada, spring sugaring marks the end of winter. The tradition of gathering and boiling maple sap comes from First Nations peoples. That breakfast association inspired these apple oats, which use honey for this Tunisian grocery version.",
    source: [
      "Parks Canada",
      "https://parks.canada.ca/culture/designation/evenement-event/erable-maple",
    ],
  },
  "WEL-D-053": {
    swaps: [
      ["chickpeas_cooked", "chickpeas_dry", 110],
      ["tomato_passata", "tomato"],
    ],
    add: ["lemon", 35],
    cook: 100,
    steps: {
      1: "Soak the dried chickpeas overnight. Drain them, then simmer in fresh water until fully tender, about 60 to 90 minutes. Drain again.",
      2: "Meanwhile, toss diced pumpkin and onion in half the oil and roast at 210 °C for about 25 minutes.",
      3: "Grate the tomatoes, add the harissa and cooked chickpeas, and simmer for 10 minutes. Add a splash of water if needed.",
      4: "Prepare the couscous according to the package with the remaining oil. Fluff it, divide it between two bowls, and top with the pumpkin, chickpea sauce and lemon wedges.",
    },
    story:
      "Couscous is shared across the Maghreb and has a place at everyday meals and celebrations in Tunisia. Rolling and steaming the grain can be a way for families to pass down kitchen skills. This version serves it with chickpeas and roasted pumpkin.",
    source: ["UNESCO", "https://ich.unesco.org/en/decisions/15.COM/8.B.14"],
  },
  "WEL-L-044": {
    name: "Japanese-Inspired Chilled Sesame Pasta",
    swaps: [["buckwheat_noodles_dry", "pasta_dry"]],
    steps: {
      2: "Cook the dry pasta according to the package, then drain and cool it under cold water.",
    },
    story:
      "In Japan, zaru soba is a summertime meal. The chilled noodles come on a tray with a dipping sauce on the side. This bowl borrows the idea of serving noodles cold and uses grocery pasta dressed with sesame.",
    source: [
      "Japan National Tourism Organization",
      "https://www.japan.travel/en/uk/inspiration/a-quick-guide-to-japanese-delicacies-noodles/",
    ],
  },
  "WEL-S-003": {
    story:
      "Bambalouni is a Tunisian fried dough treat, eaten as a sweet snack. The sugar-dusted ring is usually the main event. This recipe makes small rings so you can share a batch.",
    source: tunisia,
  },
  "WEL-S-026": {
    name: "Japanese Sunomono-Style Cucumber Salad",
    swaps: [["rice_vinegar", "white_vinegar"]],
    steps: {
      2: "Whisk the white vinegar, sugar and soy sauce until the sugar dissolves.",
    },
    story:
      "In Japanese cooking, sunomono is the name for a family of vinegared dishes. Here, thinly sliced cucumber carries the sweet-sour dressing. The Wellora version uses white vinegar and sugar.",
    source: [
      "Japan's Ministry of Agriculture, Forestry and Fisheries",
      "https://www.maff.go.jp/j/shokusan/export/e_washoku_try/pdf/h211012.pdf",
    ],
  },
  "WEL-S-029": {
    name: "Korean-Inspired Sesame Carrot Salad",
    swaps: [["rice_vinegar", "white_vinegar"]],
    add: ["sugar", 2],
    steps: {
      2: "Whisk the white vinegar and sugar, then mix in the soy sauce and sesame oil.",
    },
    story:
      "At a Korean meal, several small dishes called banchan can sit around the rice and the main dish. Seasoned vegetables are part of that tradition. This carrot salad takes its cue from those small dishes.",
    source: [
      "Korea.net",
      "https://www.korea.net/koreanet/fileDownload?fileUrl=pdfdata%2F2016%2F01%2F2015K-Food_en_0112.pdf",
    ],
  },
};

// Resolve edition dependencies without applying the edit.
export function editionIngredientIds(recipeId) {
  const edition = editions[recipeId];
  return [
    ...(edition?.swaps || []).map(([, to]) => to),
    ...(groceryEditions[recipeId]?.swaps || []).map(([, to]) => to),
    edition?.add?.[0],
  ].filter(Boolean);
}

// Share ingredient lookups across recipe editions.
export function editionIngredientReferences(records, ids) {
  // Collect the IDs needed by recipe edits before scanning ingredients.
  const wanted = new Set(
    ids ??
      [...Object.keys(editions), ...Object.keys(groceryEditions)].flatMap(
        editionIngredientIds,
      ),
  );
  // Index source ingredients for reuse across substitutions.
  const references = new Map(
    groceryEditionIngredients
      .filter((part) => wanted.has(part.ingredient_id))
      // Key replacements by source ingredient ID.
      .map((part) => [part.ingredient_id, part]),
  );
  // Fill gaps without overriding curated ingredient references.
  for (const record of records) {
    for (const part of record.raw.ingredients) {
      // Keep the first reference found for each requested ingredient.
      if (wanted.has(part.ingredient_id) && !references.has(part.ingredient_id))
        references.set(part.ingredient_id, part);
    }
  }
  return references;
}

function portion(reference, quantity) {
  // Copy the reference before applying a new portion.
  return {
    ...reference,
    quantity,
    nutrition_calculation_weight_g: round(
      (quantity * reference.nutrition_calculation_weight_g) /
        reference.quantity,
      4,
    ),
    substitutions: [],
  };
}

function calculateNutrition(previous, ingredients, servings) {
  const nutrition = {
    ...previous,
    calculation:
      "Recalculated from the revised ingredient list and serving yield.",
  };
  for (const nutrient of [
    "calories_kcal",
    "protein_g",
    "carbohydrates_g",
    "fat_g",
    "fibre_g",
    "sugar_g",
    "sodium_mg",
  ]) {
    // Rebuild nutrient contributions from the edited quantities.
    const values = ingredients.map(
      (part) => part.reference_nutrients_per_100g[nutrient],
    );
    // Keep missing nutrient values distinct from measured zeros.
    if (
      values.some((value) => value == null) ||
      (nutrient === "sodium_mg" && previous.sodium_mg == null)
    ) {
      nutrition[nutrient] = null;
      continue;
    }
    // Scale each per-100 g value before dividing the batch into servings.
    const total = values.reduce(
      (sum, value, index) =>
        sum + (value * ingredients[index].nutrition_calculation_weight_g) / 100,
      0,
    );
    nutrition[nutrient] = round(
      total / servings,
      nutrient === "calories_kcal" || nutrient === "sodium_mg" ? 0 : 1,
    );
  }
  // Return the recalculated nutrient totals together.
  return nutrition;
}

function applyFirstEdition(record, references) {
  // Look up changes by stable ID rather than title.
  const edition = editions[record.recipeId];
  // Leave recipes without an edition in their original form.
  if (!edition) return record;
  const raw = record.raw;
  // Keep cultural context alongside the revised dish.
  const cultural_background = {
    paragraph: edition.story,
    source_ids: [edition.source[0]],
    source_urls: [edition.source[1]],
    verification_status: "source_for_cultural_background",
  };
  const version = `${record.contentVersion}-grocery-1`;
  // Some editions change only descriptive content.
  if (!edition.swaps)
    return {
      ...record,
      contentVersion: version,
      raw: { ...raw, cultural_background },
    };

  // Resolve optional additions from the shared reference set.
  const added = edition.add && references?.get(edition.add[0]);
  // Avoid applying only part of an edit when the added ingredient is missing.
  if (edition.add && !added) return record;
  const replacements = new Map();
  // Track edits separately from the final ingredient list.
  const changes = [];
  for (const [from, to, quantity] of edition.swaps) {
    const original = raw.ingredients.find(
      (part) => part.ingredient_id === from,
    );
    // Look up the replacement before changing the original.
    const replacement = references?.get(to);
    // Abandon the whole swap set on a unit mismatch.
    if (!original || replacement?.unit !== original.unit) return record;
    replacements.set(from, portion(replacement, quantity ?? original.quantity));
    changes.push(`Uses ${replacement.name} in place of ${original.name}.`);
  }
  // Transform ingredients without changing the imported record.
  const ingredients = raw.ingredients.map(
    (part) => replacements.get(part.ingredient_id) || part,
  );
  if (added) {
    ingredients.push(portion(added, edition.add[1]));
    changes.push(`Adds ${edition.add[1]} ${added.unit} of ${added.name}.`);
  }

  return {
    ...record,
    contentVersion: version,
    adaptations: changes,
    raw: {
      ...raw,
      // Allow a renamed dish to retain its original identity.
      name: edition.name || raw.name,
      cook_time_minutes: edition.cook ?? raw.cook_time_minutes,
      cultural_background,
      ingredients,
      instructions: raw.instructions.map((step) =>
        edition.steps[step.step]
          ? { ...step, text: edition.steps[step.step] }
          : step,
      ),
      known_allergens: [
        ...new Set([
          ...raw.known_allergens,
          ...ingredients.flatMap((part) => part.known_allergens),
        ]),
      ],
      nutrition_per_serving: calculateNutrition(
        raw.nutrition_per_serving,
        ingredients,
        raw.yield.servings,
      ),
      uncertainties: [
        ...raw.uncertainties,
        "Nutrition was recalculated using the catalogue's ingredient estimates for this grocery version.",
      ],
    },
  };
}

// Apply successive edits in catalogue order.
export function applyRecipeEdition(record, references) {
  // Later grocery edits build on the result of the earlier edition.
  const first = applyFirstEdition(record, references);
  const edition = groceryEditions[record.recipeId];
  // Fall back to the first edition when no later edit exists.
  if (!edition) return first;
  const { raw } = first;
  // Index later substitutions for a single ingredient pass.
  const substitutions = new Map(
    edition.swaps.map(([from, to, quantity, use]) => [
      from,
      { to, quantity, use },
    ]),
  );
  const ingredients = [];
  // Start from the earlier adaptation history.
  const adaptations = [...(first.adaptations || [])];
  for (const original of raw.ingredients) {
    // Match against the original ingredient identifier.
    const swap = substitutions.get(original.ingredient_id);
    const ref = swap && references?.get(swap.to);
    if (swap && !ref) return first;
    // Keep the original portion unless this ingredient has a swap.
    const next = swap ? portion(ref, swap.quantity) : original;
    // Price the whole fruit but count only the zest for nutrition.
    if (swap?.use === "zest") {
      next.recipe_only_portion = true;
      next.name = `${ref.name} (purchase weight, use the zest)`;
      next.nutrition_calculation_weight_g =
        original.nutrition_calculation_weight_g;
      next.reference_nutrients_per_100g = original.reference_nutrients_per_100g;
    }
    if (swap)
      adaptations.push(
        `Uses ${next.quantity} ${next.unit} of ${next.name} in place of ${original.name}.`,
      );
    // Find an existing ingredient before adding another portion.
    const index = ingredients.findIndex(
      (part) =>
        part.ingredient_id === next.ingredient_id &&
        part.weight_basis === next.weight_basis &&
        part.unit === next.unit &&
        !part.recipe_only_portion && !next.recipe_only_portion,
    );
    // Merge quantities only when the ingredient, weight basis and units agree.
    if (index < 0) ingredients.push(next);
    else
      ingredients[index] = portion(
        next,
        ingredients[index].quantity + next.quantity,
      );
  }
  // Recompute per-serving values after combining portions.
  const nutrition = calculateNutrition(
    raw.nutrition_per_serving,
    ingredients,
    raw.yield.servings,
  );
  // Substitutions may change which allergens the finished recipe contains.
  const allergens = [
    ...new Set(ingredients.flatMap((part) => part.known_allergens || [])),
  ];
  // Review dietary claims after ingredient substitutions.
  const tags = raw.dietary_tags.filter(
    (tag) =>
      !(
        tag.startsWith("no gluten") &&
        allergens.some((a) => /gluten|wheat/i.test(a))
      ) &&
      !(
        tag === "vegetarian" &&
        ingredients.some((part) => part.ingredient_id === "grana")
      ),
  );
  const steps = [
    ...(edition.prepSteps || []),
    ...raw.instructions.map((step) => edition.steps?.[step.step] || step.text),
  ];
  // Hash the edited content to identify its version.
  const version = createHash("sha256")
    .update(JSON.stringify(edition))
    .digest("hex")
    .slice(0, 10);
  return {
    ...first,
    adaptations,
    // Include the source edition in the resulting version key.
    contentVersion: `${first.contentVersion}-market-${version}`,
    raw: {
      ...raw,
      // Keep the existing name when the edit omits one.
      name: edition.name || raw.name,
      cook_time_minutes: edition.cook ?? raw.cook_time_minutes,
      ingredients,
      instructions: steps.map((text, i) => ({ step: i + 1, text })),
      nutrition_per_serving: nutrition,
      dietary_tags: tags,
      known_allergens: allergens,
      suggested_portions: Object.fromEntries(
        Object.entries(raw.suggested_portions || {}).map(([key, portion]) => [
          key,
          {
            ...portion,
            estimated_calories_kcal: Math.round(
              nutrition.calories_kcal * portion.servings_of_base_portion,
            ),
          },
        ]),
      ),
      uncertainties: [
        ...(raw.uncertainties || []),
        "Grocery quantities use the listed purchase form. Nutrition uses estimated edible yields after peeling, deboning or draining.",
      ],
    },
  };
}
