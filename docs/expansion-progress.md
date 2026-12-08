# Wellora expansion progress

## Phase 1 · Static grocery catalogue

The initial Atlas audit found 5,242 active Carrefour products and 398 active Monoprix products. The official collection had 346 recipes, including 113 Free recipes and 233 Premium recipes. Of these, 340 had a complete current basket across the two stores. Baguette, small avocado and cream cheese accounted for the missing prices.

The December 8 reference snapshot contains 43 Carrefour and 168 Monoprix packs. It preserves historical source observations and promotion dates. Explicitly matched products keep their existing IDs, and generic reference packs use stable IDs based on store, ingredient and pack size. Retail listings and earlier reviewed snapshots inform the price estimates. Generic products are academic reference entries with no stock claims.

Run `npm run import:static-prices -- --dry-run` to validate the source and existing matches. Run `npm run import:static-prices` to apply it to the Atlas database configured in `.env`. Run `npm run audit:catalogue` for coverage and `npm run audit:catalogue -- --target` to enforce the final recipe counts as well. The app calculates checkout from stored prices. The migration does not contact a retailer.

References include [Carrefour Tunisia’s Asian groceries](https://www.carrefour.tn/epicerie-salee/produits-asiatiques.html), [Carrefour Tunisia’s dairy catalogue](https://www.carrefour.tn/cremerie-et-produits-laitiers.html), and [Droovo’s Monoprix listings in Tunis](https://food.droovo.tn/).

Applied to Atlas. The migration added 39 Carrefour and 138 Monoprix products, reused 34 active product records, and added 4 canonical measurement bases. The catalogue contains 5,817 active products. All 346 existing recipes now have a priceable basket at each store, with zero gaps across 126 recipe bases. The second import added zero records. Eight catalogue tests passed.

## Remaining expansion phases

The recipe expansion to 500 with corresponding artwork, planning and shopping improvements, Premium customization and cooking, the remaining interface refinements, achievements, the Wellora Tree and final production regression checks are pending.
