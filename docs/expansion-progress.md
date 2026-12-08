# Wellora expansion progress

## Phase 1 · Static grocery catalogue

The initial Atlas audit found 5,242 active Carrefour products and 398 active Monoprix products. The official collection had 346 recipes, including 113 Free recipes and 233 Premium recipes. Of these, 340 had a complete current basket across the two stores. Baguette, small avocado and cream cheese accounted for the missing prices.

The December 8 reference snapshot contains 43 Carrefour and 168 Monoprix packs. It preserves historical source observations and promotion dates. Explicitly matched products keep their existing IDs, and generic reference packs use stable IDs based on store, ingredient and pack size. Retail listings and earlier reviewed snapshots inform the price estimates. Generic products are academic reference entries with no stock claims.

Run `npm run import:static-prices -- --dry-run` to validate the source and existing matches. Run `npm run import:static-prices` to apply it to the Atlas database configured in `.env`. Run `npm run audit:catalogue` for coverage and `npm run audit:catalogue -- --target` to enforce the final recipe counts as well. The app calculates checkout from stored prices. The migration does not contact a retailer.

References include [Carrefour Tunisia’s Asian groceries](https://www.carrefour.tn/epicerie-salee/produits-asiatiques.html), [Carrefour Tunisia’s dairy catalogue](https://www.carrefour.tn/cremerie-et-produits-laitiers.html), and [Droovo’s Monoprix listings in Tunis](https://food.droovo.tn/).

Applied to Atlas. The migration added 39 Carrefour and 138 Monoprix products, reused 34 active product records, and added 4 canonical measurement bases. The catalogue contains 5,817 active products. All 346 existing recipes now have a priceable basket at each store, with zero gaps across 126 recipe bases. The second import added zero records. Eight catalogue tests passed.

## Planner and recipe pricing

The weekly preview reuses the planner's revision and checkout fingerprint. It shows the seven days, actual recipe images and nutritional estimates, and keeps the save action accessible while scrolling. Each newly drafted meal can be swapped or resized independently. Revising a draft sends the existing picks for validation and re-quotation. Closing the preview leaves the saved week unchanged.

The planner gives immediately preceding weeks the strongest recency penalty and checks up to four weeks of saved plans. Regeneration also penalizes dishes in the current draft. Matching main ingredients, cuisine frequency and nutrition fit influence selection. A projected pantry is depleted as cooks are selected, and surplus from estimated packs can lower the cost of later meals. The final weekly quote still aggregates quantities, applies the actual pantry and prior purchases, and rounds up packages.

Recipe pricing distinguishes how much the ingredients used are worth, the amount per serving, and the extra whole-package checkout after pantry deductions. Each quotation uses a fresh copy of current pantry quantities. Weekly checkout is a separate calculation over the whole plan. An expired pantry batch cannot cover a future meal.

Shopping shows the weekly budget, remaining estimate, actual spend and full checkout in a two-by-two grid on phones. The usage indicator distinguishes an incomplete estimate, a stale estimate, and within, near or over budget.

Mobile keeps the existing Today, Meal plan, Recipes and Shopping shortcuts visible directly under the header while scrolling. The expanded navigation and dialogs retain their own layers.

On December 8, direct catalogue tests used the same published recipe data and static prices for both versions. The earlier algorithm repeated all 21 recipe IDs between the first and second weeks in a Free balanced profile, an unrestricted balanced profile and a Monoprix-only vegetarian profile with pantry stock. The revised algorithm selected 21 different recipe IDs in week two and on immediate refresh for all three profiles. Each week had 21 unique recipes. The two balanced profiles were also run for four consecutive weeks, with 21 different IDs between each adjacent pair. The explicit allergy guard rejected generation with a 422 response. These checks used local scoring without provider calls.

The classroom pantry migration added 28 batches to John Smith's three existing batches. The second run added zero. Run `npm run seed:classroom-pantry -- --dry-run` to inspect the planned additions and `npm run seed:classroom-pantry` to seed missing batches. Existing quantities are preserved.

## International recipe release

The international collection adds 154 individually authored recipes with measured ingredients, methods, nutrition estimates, country context, and dedicated illustrative food photography. Each recipe uses ingredient and package measurements already present in the Atlas grocery catalogue. The Free selection adds 37 stable IDs, and the other 117 are Premium.

Run `node database/scripts/prepare-international-recipes.js --write --target` against the populated team catalogue to regenerate the import from `international-expansion.psv`. The compiler checks for name collisions, valid nutrition references, a complete package quote, artwork, and the collection size. It does not write to MongoDB. Install the released site assets before importing with `npm run import:recipes -- database/data/recipes/international-expansion.json`, then run `npm run audit:catalogue -- --target`. New flags use the same [Flagpedia public-domain source](https://flagpedia.net/download) as the existing collection.

The live Atlas import added 154 records. The target audit verified exactly 500 official recipes (150 Free and 350 Pro), 5,817 active grocery products and a complete checkout quote for all 500 recipes at each store. Render serves the new photographs.

## Premium recipes and cooking

The recipe editor checks existing compatible grocery alternatives, ingredient nutrition and current checkout before requesting a revised method. It issues a short-lived signed draft linked to the current account and journal revision. A member can keep a personal variation, replace an eligible planned meal, or do both. Plans reprice and preserve a previous snapshot. Saved editions can be cooked, logged or planned later. The official collection is untouched. The editor needs an eligible configured AI provider, and no real provider calls were used during verification.

Free cooking retains scaled ingredients, step navigation and one timer. Pro adds an immersive display, an ingredient checklist, six named timers, per-tab session recovery and a screen wake lock where supported.

## Remaining expansion phases

Shopping substitutions, dashboard refinements, achievements, the Wellora Tree and final production checks are in progress.

## Achievements and the Wellora Tree

Progress displays 100 stable collectible achievements, recent awards, category and status filters, and the ten-stage Wellora Tree. Express calculates unlocks from owner-scoped journal records. Validated days, weeks, recipes, stock types and culture entries are deduplicated. A separate optimistic version prevents duplicate awards while leaving the journal edit revision independent. The tree uses earned habit badges and never loses growth during a break. Membership earns the illustrated Going Premium badge once. It adds no growth points.

The shared classroom account receives a 16-badge sample collection at first use. The demo uses the Young tree stage and keeps its seeded badges separate from ordinary member records. The app announces new badges or growth without adding notifications to the notification center. Unit checks and an isolated Atlas integration check passed.
