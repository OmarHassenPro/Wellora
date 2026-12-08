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

## Achievements and the Wellora Tree

Progress displays 100 stable collectible achievements, recent awards, category and status filters, and the ten-stage Wellora Tree. Express calculates unlocks from owner-scoped journal records. Validated days, weeks, recipes, stock types and culture entries are deduplicated. A separate optimistic version prevents duplicate awards while leaving the journal edit revision independent. The tree uses earned habit badges and never loses growth during a break. Membership earns the illustrated Going Premium badge once. It adds no growth points.

The shared classroom account receives a 16-badge sample collection at first use. The demo uses the Young tree stage and keeps its seeded badges separate from ordinary member records. The app announces new badges or growth without adding notifications to the notification center. Unit checks and an isolated Atlas integration check passed.

## Shopping, onboarding and dashboard

Shopping compares priceable alternatives at the selected stores using the remaining quantity after pantry deductions. The comparison shows the original pack total, replacement total, savings and revised weekly budget. Choosing a package sends its catalogue ID and quantity to the existing shopping mutation. Express checks the revision, required quantity and saved price before accepting it. Reducing the basket cost does not require approving the old shortfall. Meal swaps already reprice the full week, and the alternatives now favor lower checkout and comparable estimated macros before final confirmation.

Today ranks pantry ideas by additional checkout and the value of on-hand ingredients. The quick-cook action opens the next unlogged meal for the selected current day. The onboarding wizard saves completed sections in an authenticated MongoDB draft. Final setup applies the existing full profile and age validation before clearing that draft. The recipe grid progressively renders 24 matching recipes at a time. The Pro comparison shows the actual collection sizes, personalized recipe editing and immersive cooking. The checkout activates the project entitlement in MongoDB without collecting payment data.

## Presentation reference

| Area | Where to show it | How it works |
| --- | --- | --- |
| Catalogue and ingredients | Recipes, Groceries, then a recipe's price panel | A stable recipe ID identifies the edition and its photo. A canonical ingredient key includes the food ID, unit and preparation basis. Reviewed IngredientLink records connect keys to Product packs. Legacy unpriced, out-of-date or unmatched observations stay outside checkout. |
| Pricing and shopping | Use what I have, Shopping, Cheaper packages | Staff-reviewed prices use integer millimes. Pantry and recorded purchases offset compatible quantities. Whole packs round up after aggregation, while weighed products use their minimum quantity and increment. The recipe panel distinguishes ingredient value per serving from the additional whole-basket checkout. |
| Weekly planner | Meal plan, generate, inspect a day, resize or swap a meal, then confirm | Eligible recipes are filtered for entitlement, selected stores, diet, appliances, and the existing conservative allergy rule. Within a week, the score balances pantry coverage, nutrition, checkout, time and diversity. Recent IDs and similar meals carry penalties. A projected inventory spends existing stock and carries estimated extra pack quantities forward. The renderer uses snapshots and a checkout fingerprint. Confirmation uses the database revision and recalculates the quote. |
| Private AI editing | Pro recipe details, Customize with AI, My recipe variations | Express authorizes the user, builds candidates from compatible measured catalogue ingredients, then invokes the configured provider only for a proposed edit. The JSON response must validate and retain required cooking temperatures. Prices and nutrition are calculated from reviewed input. The expiring preview is signed and bound to the owner and journal revision. Personal recipe snapshots never overwrite the official recipe. |
| Cooking timers | Open Cook now as Free or Pro | Both modes scale the recipe and show preparation steps. Pro stores the current checklist, step and up to six timers in the current browser tab. Timers count from wall-clock deadlines so they recover after switching tabs. The device may support an optional screen wake lock. |
| Progress | Progress, Wellora Tree, Browse badges | Member activity is grouped into meaningful days, weeks or unique recipes. Awards are written once and kept after breaks. The dashboard and Progress UI read the member's persisted achievements, including the demo's starter collection. |
| Access and privacy | Sign in, change sessions, export, view Pro comparison | Express enforces session ownership, admin roles, account status and Pro entitlements. Journals are owned by User IDs. Atlas stores user journals and edited snapshots separately from the shared catalogue. Render keeps configuration private. |

## Final catalogue and deployment checks

- **Atlas catalogue** · 5,281 active Carrefour products and 536 active Monoprix products. The expansion added 177 products and four canonical grocery measurement bases to the audited baseline. The final catalogue uses 143 recipe ingredient bases, and 202 bases have reviewed grocery links. All 500 recipes passed complete checkout pricing individually at Carrefour and Monoprix, with zero gaps in the audit.
- **Planner with the published catalogue** · In an independent test of the same pantry and unrestricted preferences, both Free and Pro produced 21 different meals in week one and another 21 different meals in week two. Neither tier reused a dish between those two weeks. Under a 1.000 TND budget, the Free search still found a priceable 21.265 TND basket and identified the 20.265 TND shortfall. These scenarios used deterministic pricing and selection.
- **Render** · The hosted API returned ready, authenticated the shared classroom member, returned the 150/350 catalogue split, and served both new recipe artwork and the Going Premium illustration as WebP. The shared account had 16 badges and a Young tree. Its existing Pro term remained active. The production recipe editor loaded eligible options, and Today returned four priced pantry ideas.
- **Test boundaries** · Unit and integration checks use disabled providers or local fixtures. No live AI quota or email delivery was used for this release verification. The password-reset integration tested a one-time emailed link through a local capture service. Grocery prices are reviewed reference estimates with no live store-stock guarantees. Planner variety depends on the available choices after preferences and budget constraints are applied.

### Published milestones

| Commit | Milestone |
| --- | --- |
| a8d371d | Static Carrefour and Monoprix expansion |
| 5433a77 | Weekly menu, pricing and planning variety |
| f20ffc0 | Persistent mobile navigation |
| 3e26e83 | 154 international recipes and artwork |
| 7909df3 | Private recipe editor and immersive cooking |
| 0e18044 | Achievement collection and Wellora Tree |
| 6afc547 | Shopping savings, onboarding and dashboard |
| ab6ff6c | Classroom starter badge count |
| 42a8c55 | Route fixes, catalogue queries and focused regression coverage |

### Regression results

The local production build succeeded. All 61 unit tests and 16 Atlas-backed API integration tests passed. Fifteen browser scenarios passed across the suite and focused reruns, including the full signup-to-logging flow, mobile navigation, meal swaps and serving changes, account deletion, membership cancellation, private avatar upload, offline shopping synchronization, and the new saved setup and Pro timer flow. The browser ran against a local HTTP server backed by Atlas with the external AI providers disabled. The three-second intro measured 3.01 seconds. The live Shopping asset also verified the final fix for repeating the stale-estimate message.
