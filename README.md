# Wellora

Wellora is Omar Hassen’s SMU MedTech MERN project for adults in Tunisia. It connects a meal planner, grocery basket and pantry with a food, activity and progress journal. The local build uses React and Vite, Express, and MongoDB with Mongoose. Core features run with zero paid services or AI keys.

## Open and run in VS Code

Use Node.js 22.12 or newer, npm, and MongoDB Community Server. The bundled Windows task finds a standard MongoDB installation. Python is optional for the catalogue cross-check and project PDF.

```powershell
code Wellora.code-workspace
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the generated value into `SESSION_SECRET` in the local `.env`. For the fictional classroom account, set `SEED_DEMO=true`. Set `SEED_ADMIN=true` to enable the local administration seed. Use `Terminal → Run Task → Wellora: run local app` in VS Code, or run the following in its terminal.

```powershell
npm.cmd run mongo:windows
npm.cmd run dev
```

On Windows, open the project folder in VS Code and press **F5** with **Wellora in VS Code** selected. This starts or reuses the local app and opens it in an editor tab. You can also [open Wellora in your browser](http://127.0.0.1:5173).

The dev task starts Vite on port 5173 and Express on port 5000. Vite forwards `/api` to Express so the browser uses a same-origin session cookie. On Windows, the project starts MongoDB on loopback port 27018 and keeps its existing database in `.wellora/mongo`. If an older local `.env` points to port 27017 and you use the project database, update `MONGODB_URI` to `mongodb://127.0.0.1:27018/wellora` and restart the app. Set `MONGOD_PATH` if MongoDB is installed in a custom location.

To inspect the Windows project database in MongoDB Compass, connect to `mongodb://127.0.0.1:27018` and open `wellora`. On macOS or Linux, start your MongoDB instance on port 27017 before running `npm run dev`. To use a different server on any platform, set `MONGODB_URI`, start that server and run `npm run dev`. Atlas is optional for a future hosted deployment.

Run `npm run build` followed by `npm start` to serve the compiled frontend and API together on port 5000. Stop the dev task first if it already holds that port. `npm run api:watch` and `npm run web` are available as separate processes. Set `APP_ORIGIN` and `RESET_URL` to the actual browser origin and reset page URL when changing the local address.

## Import the catalogues and seed accounts

Place the original attachments in `private/sources/` using the names below. This folder is ignored by Git. The four attachments, local database, cross-check output, private uploads, and credentials stay on the local PC.

| Local source name                             | Purpose                                               |
| --------------------------------------------- | ----------------------------------------------------- |
| `grocery_database.xlsx`                       | Import the `ALL` sheet only                           |
| `Wellora_Recipe_Catalogue_191.json`           | Import recipes by stable recipe ID                    |
| `monoprix_carrefour_products.pdf`             | Independently extract and compare existing text       |
| `Wellora_Illustrated_Recipe_Cookbook_191.pdf` | Verify recipe IDs and use as a presentation reference |

```powershell
npm.cmd run import:grocery -- private/sources/grocery_database.xlsx --dry-run
npm.cmd run import:recipes -- private/sources/Wellora_Recipe_Catalogue_191.json --dry-run
npm.cmd run import:grocery -- private/sources/grocery_database.xlsx
npm.cmd run import:recipes -- private/sources/Wellora_Recipe_Catalogue_191.json
npm.cmd run import:links
npm.cmd run import:retail-prices -- data/retail-prices/carrefour-2026-11-19.json data/retail-prices/monoprix-2026-11-19.json
npm.cmd run refresh:carrefour
npm.cmd run seed
```

The workbook import validates headers and types, preserves distinct duplicates and missing cells, stores BSON doubles for raw monetary and quantity values, and separates import provenance from the app’s price data. The displayed Excel `#N/A` in one text cell remains a literal string. Imports upsert by stable keys and rerunning the delivered source files inserted zero new documents. The recipe JSON is stored intact as `raw`. Approved admin presentation or price changes live alongside the source records.

Run the comparison independently of MongoDB. It reads PDF text and table geometry without OCR.

```powershell
py -m pip install -r scripts/catalogue-requirements.txt
py scripts/crosscheck_catalogue.py private/sources/grocery_database.xlsx private/sources/monoprix_carrefour_products.pdf private/sources/Wellora_Recipe_Catalogue_191.json private/sources/Wellora_Illustrated_Recipe_Cookbook_191.pdf .wellora/catalogue-crosscheck.json
```

- The 223-page grocery PDF reconciled all 5,507 rows and each section count. Compared fields differ in 99 Monoprix notes. Workbook-only fields and extracted rows are recorded in the local report.
- The import included 5,235 Carrefour rows and 272 Monoprix rows, with 279 low-confidence rows and 624 Carrefour rows with unknown sold-by-weight price bases. Monoprix flyer prices are stored as dated promotions. A current checkout estimate needs confirmed promotion start and end dates.
- The 205-page cookbook and JSON contain the same 191 stable IDs. The source catalogue has 54 breakfasts, 52 lunches, 54 dinners and 31 snacks. It includes 1,230 ingredient entries and 161 distinct ingredient, unit and preparation combinations. The grocery link importer checks these preparations and the ingredients used in curated editions. Retail observations can add reviewed matches independently. Package review does not establish allergen or cross-contact safety.

### Retail checkout prices

The retail price import records the seller, source URL, date checked, sale quantity, and applicable promotion dates. It uses a matching workbook product when there is a shared retailer ID or barcode. Rerunning either import retains the original source rows, the separate retail observations, and their reviewed links. Add `--dry-run` to validate new price files against the ingredient catalogue before writing to MongoDB.

The November 19 snapshot contains Carrefour Tunisia's online listings, Monoprix's November 2–29 flyer, and selected Monoprix Tunis delivery listings. Published prices depend on the listing's channel, location and stock. For undated online listings, Wellora uses the observed price for up to seven calendar days including the day checked. Flyer prices use their printed dates. A reference rate without an order quantity remains visible in Groceries and is excluded from checkout. [Carrefour Tunisia tomato listing](https://www.carrefour.tn/tomate-allongee-2800233000000.html) · [Monoprix November flyer](https://fliphtml5.com/hgrm/evoz/Catalogue_Monoprix_OC17_du_02_11_2026_au_29_11_2026/) · [Monoprix Tunis delivery listings](https://glovoapp.com/en/tn/tunis/stores/monoprix-tis)

With MongoDB running, use `npm run refresh:carrefour` or the VS Code task **Wellora: refresh Carrefour prices**. It checks reviewed SKUs against the retailer, keeps a dated copy in `.wellora/retail-prices`, and imports the verified regular prices. Changed package labels, unverified discounts and out-of-stock listings are reported for review. Add newly verified Monoprix snapshots with `npm run import:retail-prices -- path/to/snapshot.json`.

The collection and planner only offer recipes whose ingredients have usable prices at the selected stores. A single-store plan must be priceable at one store. Existing plans, logs and original recipes remain in MongoDB. Remove an upcoming meal or generate a replacement week if an older basket still has unpriced lines. A government ceiling is a separate reference. For example, the November 11 announcement reported a 3.480 TND/kg retail ceiling for imported tomatoes. [Tunisian National Radio interview](https://www.radionationale.tn/article/6af454a424f658fa46f871aa/نائب-رئيس-المجمع-المهني-للخضر-الطماطم-الموردة-من-مصر-مراقبة-صحيا-وخلال-أسبوع-سيتوفر-المنتوج-الوطني-في-الأسواق)

Recipe ingredients link to matching grocery listings. Selected recipes use grocery adaptations with updated cooking steps and freshly calculated nutrition estimates. The original import and previous meal snapshots retain their original quantities and instructions. Recipe cards use the catalogue's cultural association and local public-domain flag images. [Flagpedia assets](https://flagpedia.net/download)

## Classroom walkthrough

| Sign-in                        | Classroom password | Scope                                                       |
| ------------------------------ | ------------------ | ----------------------------------------------------------- |
| `amine@wellora.com` or `amine` | `12345678`         | Shared, fictional member. Edits persist for other sessions. |
| `admin@wellora.com` or `admin` | `12345678`         | Development-only administrator default.                     |

1. Open the welcome screen and let the three-second logo reveal finish, or select **Skip intro**. A restored session opens directly into the app. Reduced-motion mode bypasses the reveal.
2. Sign in as Amine, then visit Today, Recipes, and Planner. Open **Tunisian Ojja with Eggs** to see the cultural story, source, original recipe portions and nutrition estimate.
3. Preview a future week from Planner. Choose meals and servings and review the complete estimated total. When the lower-cost attempt still exceeds the budget, change the budget in Profile or choose fewer meals.
4. Open Shopping, My kitchen, and Grocery catalogue. Record a receipt and choose whether to add matching packages to pantry stock. Use the PDF or XLSX export to see known estimates and actual spending. Imported promotional prices, card prices and loyalty credits are presented separately.
5. Log a meal and choose whether to deduct matching pantry stock. Log steps or completed exercise, then add a progress check-in. Use your own account to test private photos. Amine’s publicly known classroom credentials are designed for fictional records.
6. Register a new account to demonstrate the 18+ checkbox, browsing with an incomplete profile, and the separate Finish setup checklist. An administrator can review reports and recipes, verify prices, and manage account access.

## How the application works

```text
React pages + AppProvider  →  same-origin Express API  →  Mongoose / MongoDB
                                    └──────────────────→  private WebP directory
```

`src/components` contains shared UI and profile forms. `src/pages` contains the feature screens. `src/context/AppContext.jsx` restores the cookie-based session, fetches the recipe catalogue, serializes record changes, and refreshes shared records on focus. Local storage holds appearance preferences. Each protected route derives the user from the server session.

`server/app.js` mounts the routers. `server/planning-service.js` ranks saved recipes against meal slots, nutrition targets and dietary preferences, then tries a lower-cost candidate plan. `server/journal.js` uses an owner and revision condition for every personal write. The MongoDB journal intentionally embeds the plan, grocery list, pantry and personal records so a purchase and its pantry update use one atomic document write on local standalone MongoDB. Plan snapshots retain their recipe version and goal reference. Checkout stores the package and price snapshot separately.

Prices use integer millimes. Packaged goods round up to whole packs after pantry stock is deducted. For loose goods, the estimate rounds up to the retailer's advertised order increment and multiplies that weight by the listed rate. With 500 g order increments, a 640 g tomato requirement with an empty pantry needs 1 kg at checkout. Retail weights are as sold, and trims can affect the usable portion. Refresh stale checkout estimates from Shopping. Starting this week's list saves the previous list and receipts in Shopping history.

Targets start with a Mifflin–St Jeor resting-energy estimate, adjusted by usual activity and the user’s goal. Nutrition from the recipe catalogue is an illustrative proxy. Allergy safety requires verified package labels and cross-contact information. Members with saved allergies can browse these drafts and log manually after checking their ingredients. Steps and completed activity are tracked separately, with active calories estimated from logged exercise. [Original resting-energy study](https://pubmed.ncbi.nlm.nih.gov/2305711/)

## Optional email and AI

- Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, optional SMTP credentials, `RESET_FROM`, and `RESET_URL` in `.env`. Recovery responses do not disclose whether a member exists. A reset link is valid for 30 minutes, works once, and invalidates earlier sessions. The live sender stays off until it is configured. The test suite exercises delivery through a local SMTP capture.

### AI for Coach and food estimates

| Priority | Provider   | Model in `.env.example` |
| -------- | ---------- | ----------------------- |
| 1        | Gemini     | `gemini-4-hydrogen`     |
| 2        | Groq       | `openai/gpt-oss-120b`   |
| 3        | OpenRouter | `openrouter/free`       |

Add keys to the ignored server `.env` without a `VITE_` prefix and restart the API. Each provider requires its own `*_ZERO_COST_CONFIRMED=true`. Gemini and Groq offer free usage but also have billed tiers. Confirm that the Gemini project and Groq organization are on Free with paid billing disabled before enabling them. OpenRouter requests are restricted to its free router and sent with zero price ceilings for prompts, completions, images, and requests. The API skips disabled providers, tries the next one on errors or invalid replies, and stops on explicit safety refusals. Each member has a daily AI allowance. [Gemini Developer API pricing](https://aistudio.google.com/docs/pricing#gemini-4-hydrogen) · [Groq Free Plan limits](https://console.groq.com/docs/rate-limits) · [OpenRouter free routing](https://openrouter.ai/openrouter/free)

Coach topics and food reference portions use preset prompts. They carry no profile, journal, account or photo data. Custom descriptions and food photos remain off by default and require an eligible provider and the member’s consent. OpenRouter private-input requests additionally require zero retention and deny data collection. Food estimates stay editable until the member confirms them in the log. Recipes, meal planning and manual logging work without any providers. [Gemini API terms](https://ai.google.dev/gemini-api/terms) · [OpenRouter routing controls](https://openrouter.ai/docs/guides/routing/provider-selection)

## Tests and verification

Run these commands from the repository root. The MongoDB integration suite creates and drops an isolated test database, and the browser suite uses a temporary classroom member that it deletes. For the browser suite, run the app with the catalogues, current retailer prices, and Amine seed loaded.

```powershell
npm.cmd test
npm.cmd run test:api
npm.cmd run build
$env:WELLORA_BROWSER_CHANNEL = "msedge"
npm.cmd run test:browser
npm.cmd audit --omit=dev
```

The browser test task defaults to Edge on Windows. To use Playwright Chromium, run `npx.cmd playwright install chromium` and set `WELLORA_BROWSER_CHANNEL=chromium`. Override `WELLORA_TEST_URL` to run against the built app served by Express. Browser captures for the project guide can be regenerated by setting `WELLORA_CAPTURE=1` and running the browser suite. Install the PDF requirements with `py -m pip install -r docs/requirements.txt`, then run `py docs/build_guide.py` to produce the project guide under `output/pdf/`.

## Copyright

Wellora is a private coursework project. The project authors reserve their rights and permit authorized collaborators to develop, test, and demonstrate Wellora. See [LICENSE](LICENSE).

## Future public release

Deployment is a separate, strictly **$0** phase. Evaluate a `vercel.app` Hobby frontend and a same-origin Express API on a supported free runtime, MongoDB Atlas Free, and Supabase Free private object storage as a candidate for photos. Keep owner checks and same-origin cookies, replace the local filesystem implementation with a private storage adapter, and use a configured HTTPS origin. Check free-tier eligibility, quotas, backup, inactivity, privacy and payload limits before enabling services. Vercel Functions provide writable temporary scratch space, which cannot hold persistent uploads. Keep SMTP and AI disabled until the intended account, data terms, and no-overage behavior are verified. If a free allowance runs out, pause the affected feature and keep manual workflows available. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel Functions runtime](https://vercel.com/docs/functions/runtimes) · [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [Supabase Storage pricing](https://supabase.com/docs/guides/storage/pricing) · [Supabase private storage](https://supabase.com/docs/guides/storage/buckets/fundamentals)
