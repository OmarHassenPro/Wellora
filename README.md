# Wellora

Wellora connects meal planning, grocery budgets and pantry stock with a food, activity and progress journal for adults in Tunisia. It uses React and Vite, Express, and MongoDB with Mongoose. Core features run with zero paid services or AI keys.

Copyright © 2026 Omar Hassen, Kmar Sahnoun, Khalil Fakhfakh, and Farah Tababi. All rights reserved. See [LICENSE](LICENSE).

## Project structure

[Run locally](#open-and-run-in-vs-code) · [Atlas setup](#use-mongodb-atlas) · [Catalogue imports](#import-the-catalogues-and-seed-accounts) · [Demo](#classroom-walkthrough) · [Tests](#tests-and-verification)

In VS Code, press **Ctrl+P** and type a filename such as `WeekRepair.jsx`, `planner.js` or `models.js` to open it directly.

| Feature | Source files |
| --- | --- |
| Screens and navigation | [React routes](frontend/src/App.jsx) · [Pages](frontend/src/pages/) · [Navigation](frontend/src/components/shared/Layout.jsx) |
| Reusable controls and styling | [Components](frontend/src/components/) · [Main styles](frontend/src/styles/styles.css) · [Images and logos](frontend/public/) |
| Data shared across pages | [App context](frontend/src/context/AppContext.jsx) · [API client](frontend/src/lib/api.js) |
| Accounts and sign-in | [Sign-in screen](frontend/src/pages/Auth.jsx) · [Authentication](backend/routes/auth.js) · [Profile](backend/routes/profile.js) |
| Recipes and meal plans | [Recipe search](frontend/src/pages/Recipes.jsx) · [Planner](frontend/src/pages/Planner.jsx) · [Planner routes](backend/routes/planner.js) · [Meal selection and pricing](backend/services/planning/planning-service.js) |
| Shopping and pantry | [Shopping page](frontend/src/pages/Shopping.jsx) · [Shopping routes](backend/routes/shopping.js) · [Pantry stock](backend/services/planning/pantry-stock.js) |
| Meal swaps | [Preview component](frontend/src/components/planner/WeekRepair.jsx) · [Planner routes](backend/routes/planner.js) · [Journal updates](backend/services/journal.js) |
| Activity, meals and progress | [Dashboard](frontend/src/pages/Dashboard.jsx) · [Food log](frontend/src/pages/FoodLog.jsx) · [Records](backend/routes/records.js) · [Badges](backend/services/progression.js) |
| Coach and AI | [Coach](frontend/src/pages/Coach.jsx) · [AI routes](backend/routes/ai.js) · [Recipe edits](backend/routes/recipe-variations.js) |
| Access control | [Authentication](backend/routes/auth.js) · [Administration](backend/routes/admin.js) · [Membership](backend/services/accounts/subscriptions.js) · [Validation](backend/utils/http.js) |
| Server and database | [Express entry point](backend/index.js) · [API routes](backend/app.js) · [MongoDB models](database/models.js) · [Import scripts](database/scripts/) |
| Development and testing | [Commands](package.json) · [VS Code tasks](.vscode/tasks.json) · [Tests](tests/) · [Browser tests](tests/browser/) |

### Following a request through Wellora

| What to inspect | Where to look |
| --- | --- |
| Navigation and permissions | [App.jsx](frontend/src/App.jsx) declares `/planner` and `/recipes/:recipeId?`. [Layout.jsx](frontend/src/components/shared/Layout.jsx) redirects signed-out visitors. [Admin.jsx](frontend/src/pages/Admin.jsx) handles member access in React. [admin.js](backend/routes/admin.js) independently enforces `requireUser` and `requireAdmin`. |
| Authentication and middleware | [auth.js](backend/routes/auth.js) signs and verifies JWTs and checks active sessions. [app.js](backend/app.js) connects the routers to [origin checks, database readiness and error handling](backend/middleware/api.js). |
| Form feedback and requests | [FoodLog.jsx](frontend/src/pages/FoodLog.jsx) displays the entry form, pending state and success or error messages. [AppContext.jsx](frontend/src/context/AppContext.jsx) queues writes with the latest journal revision. [api.js](frontend/src/lib/api.js) handles JSON and HTTP errors. |
| Storage and concurrent edits | [records.js](backend/routes/records.js) validates food entries. [journal.js](backend/services/journal.js) checks the revision before updating the member's journal. [models.js](database/models.js) defines the owner references and indexes. |

The food log uses `GET` and `POST` at `/api/records/food` to list and create entries. Append `/:id` to read, replace or delete one entry with `GET`, `PUT` or `DELETE`. Writes include the journal revision. A stale edit returns HTTP 409 so it cannot overwrite a newer change. [API tests](tests/api.integration.js) exercise these operations and check that another account cannot access the entry.

## Open and run in VS Code

Use Node.js 22.12 or newer, npm, and a MongoDB Atlas database. Python is optional for the catalogue cross-check and project PDF.

```powershell
code Wellora.code-workspace
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the generated value into `SESSION_SECRET` in the ignored `.env` and configure `MONGODB_URI` for Atlas. Select `Terminal → Run Task → Wellora: run local app` in VS Code, or run the following in its terminal.

```powershell
npm.cmd run dev
```

On Windows, open the project folder in VS Code and press **F5** with **Wellora in VS Code** selected. This starts or reuses the local app and opens it in an editor tab. You can also [open Wellora in your browser](http://127.0.0.1:5173).

The dev task starts Vite on port 5173 and Express on port 5000. Vite forwards `/api` to Express so the browser uses a same-origin HttpOnly session cookie. New sign-ins receive a signed, expiring JWT. Express verifies it and checks its Atlas session record on each protected request so sign-out takes effect immediately. The backend, imports and seeds require a TLS connection to a named Atlas database. Accounts, sessions, recipes, grocery records, journals and private photo bytes are stored in Atlas.

Run `npm run build` followed by `npm start` to serve the compiled frontend and API together on port 5000. Stop the dev task first if it already holds that port. `npm run api:watch` and `npm run web` are available as separate processes. Set `APP_ORIGIN` and `RESET_URL` to the actual browser origin and reset page URL when changing the local address.

## Use MongoDB Atlas

Wellora is a MERN app. React and Vite are in `frontend/`, Node.js and Express are in `backend/`, and the MongoDB connection, schemas and catalogue tools are in `database/`. Use Atlas for both the VS Code launcher and production startup.

1. The shared cluster address and database are already in `.env.example`. Copy it to the ignored `.env`, replace the username and password placeholders with credentials from your Atlas administrator, and have the administrator add your backend’s IP address in Atlas Network Access.
2. Run `npm run dev` and sign in to browse the full 500-recipe catalogue on the team cluster. For a separate empty Atlas database, use the starter import below. If your network fails to resolve Atlas SRV records, the Atlas Connect dialog offers a legacy URI. Keep TLS enabled and include the database name in that URI.
3. To move a pre-Atlas installation, stop its app writes and export its local database with `mongodump --archive`. Restore into an empty Atlas database using `mongorestore --archive` and verify the records before starting Wellora against Atlas. If the restored database contains photos from the old disk-based implementation, run `npm run migrate:photos -- path/to/old/uploads` once from the original computer. The script copies the WebP contents into Atlas and preserves originals.

[Connect to an Atlas cluster](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) · [Restore an existing database into Atlas](https://www.mongodb.com/docs/atlas/import/mongorestore/)

MongoDB Atlas shares data with a connected backend. A clone still needs its own ignored `.env`, and its Express server needs its own AI provider credentials if it will run live AI requests. Give teammates the app URL when you host a shared backend. A raw database login grants direct access to the collections, so keep it with database operators.

Earlier clones could show an empty recipe list because the original catalogue attachments are private and the clone used an unpopulated database. The shared Atlas cluster holds the full catalogue. A fresh clone needs authorization before it can read that cluster.

## Import the catalogues and seed accounts

Run `npm run setup:catalogue` once against a new Atlas database. It loads 155 bundled recipes, recipe photos already in the repo, and reviewed retailer observations. To use all 500 recipes, connect to the populated team database or follow the full import below. Price observations keep their dates and expire independently of recipe browsing.

Place the original attachments in `private/sources/` using the names below. This folder is ignored by Git. Keep the original attachments, database backups, cross-check output, and credentials outside GitHub.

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
npm.cmd run import:recipes -- database/data/recipes/goal-collection.json
npm.cmd run import:recipes -- database/data/recipes/budget-and-premium.json
npm.cmd run import:recipes -- database/data/recipes/kitchen-collection.json
npm.cmd run import:recipes -- database/data/recipes/tunisia-and-us.json
npm.cmd run import:recipes -- database/data/recipes/special-occasions.json
npm.cmd run import:links
npm.cmd run import:retail-prices -- database/data/retail-prices/carrefour-2026-11-19.json database/data/retail-prices/monoprix-2026-11-19.json database/data/retail-prices/carrefour-budget-and-premium.json database/data/retail-prices/carrefour-kitchen.json
npm.cmd run import:retail-prices -- database/data/retail-prices/monoprix-glovo-2026-11-28.json
npm.cmd run refresh:carrefour
npm.cmd run seed
```

The workbook import validates headers and types, preserves distinct duplicates and missing cells, stores BSON doubles for raw monetary and quantity values, and separates import provenance from the app’s price data. The displayed Excel `#N/A` in one text cell remains a literal string. Imports upsert by stable keys and rerunning the delivered source files inserted zero new documents. The recipe JSON is stored intact as `raw`. Approved admin presentation or price changes live alongside the source records.

Run the comparison independently of MongoDB. It reads PDF text and table geometry without OCR.

```powershell
py -m pip install -r database/scripts/catalogue-requirements.txt
py database/scripts/crosscheck_catalogue.py private/sources/grocery_database.xlsx private/sources/monoprix_carrefour_products.pdf private/sources/Wellora_Recipe_Catalogue_191.json private/sources/Wellora_Illustrated_Recipe_Cookbook_191.pdf .wellora/catalogue-crosscheck.json
```

- The 223-page grocery PDF reconciled all 5,507 rows and each section count. Compared fields differ in 99 Monoprix notes. Workbook-only fields and extracted rows are recorded in the local report.
- The import included 5,235 Carrefour rows and 272 Monoprix rows, with 279 low-confidence rows and 624 Carrefour rows with unknown sold-by-weight price bases. Monoprix flyer prices are stored as dated promotions. A current checkout estimate needs confirmed promotion start and end dates.
- The 205-page cookbook and JSON contain the same 191 stable IDs. The source catalogue has 54 breakfasts, 52 lunches, 54 dinners and 31 snacks. It includes 1,230 ingredient entries and 161 distinct ingredient, unit and preparation combinations. The grocery link importer checks these preparations and the ingredients used in curated editions. Retail observations can add reviewed matches independently. Package review does not establish allergen or cross-contact safety.
- Wellora adds 155 illustrated recipes, for 346 imported recipes. The kitchen collection adds 19 dishes, including microwave, blender, air-fryer and no-cook options. The goal collection includes 20 weight-loss, 20 muscle-building and weight-gain, and 10 vegan maintenance recipes. The price collection includes 30 budget-friendly and 10 premium dishes. Both use reviewed ingredient and package links.
- To add the price collection to an existing database, import `budget-and-premium.json`, rerun `import:links`, and import `carrefour-budget-and-premium.json` using the commands above. The Carrefour refresh checks those added products alongside the existing reviewed listings.

### Retail checkout prices

The retail price import records the seller, source URL, date checked, sale quantity, and applicable promotion dates. It uses a matching workbook product when there is a shared retailer ID or barcode. Rerunning either import retains the original source rows, the separate retail observations, and their reviewed links. Add `--dry-run` to validate new price files against the ingredient catalogue before writing to MongoDB.

The November 19 snapshot contains Carrefour Tunisia's online listings, Monoprix's November 2–29 flyer, and selected Monoprix Tunis delivery listings. Published prices depend on the listing's channel, location and stock. For undated online listings, Wellora uses the observed price for up to seven calendar days including the day checked. Flyer prices use their printed dates. A reference rate without an order quantity remains visible in Groceries and is excluded from checkout. [Carrefour Tunisia tomato listing](https://www.carrefour.tn/tomate-allongee-2800233000000.html) · [Monoprix November flyer](https://fliphtml5.com/hgrm/evoz/Catalogue_Monoprix_OC17_du_02_11_2026_au_29_11_2026/) · [Monoprix Tunis delivery listings](https://glovoapp.com/en/tn/tunis/stores/monoprix-tis)

The Recipes screen lists the complete active collection independently of store pricing. Filter by country, goal, meal, collection, access, kitchen or price availability. Checkout sorting uses the full recipe yield, whole packs and an empty pantry. The planner prices the actual portions and deducts usable stock. Unknown prices sort last. The 113 Free IDs are stable across imports and store changes.

The grocery editions in `database/data/recipes/grocery-editions.json` adapt purchase forms, quantities and cooking instructions while preserving the private source. The reviewed Carrefour kitchen snapshot contains 54 SKU observations. A can or jar is priced by its net pack weight. Drained yields and nutrition are estimates. Store-specific prices retain their own validity dates.

With MongoDB running, use `npm run refresh:carrefour` or the VS Code task **Wellora: refresh Carrefour prices**. It checks reviewed SKUs against the retailer, keeps a dated copy in `.wellora/retail-prices`, and imports the verified regular prices. Changed package labels, unverified discounts and out-of-stock listings are reported for review. Add newly verified Monoprix snapshots with `npm run import:retail-prices -- path/to/snapshot.json`.

The 28 November Monoprix snapshot has 91 price observations from the store’s Glovo listings in Tunis. Each item retains its listing, pack size and price date. Promotions with no published end date are usable for checkout on the observation date only. When checked, Monoprix alone could price the full Japanese Dorayaki-Inspired Date Pancakes recipe. Other recipes still lacked one or more reviewed Monoprix prices. [Monoprix Tunis storefront](https://glovoapp.com/en/tn/tunis/stores/monoprix-tis)

The collection shows every active dish and identifies those with a priced basket. The planner selects recipes with usable prices at the selected stores. A single-store plan must be priceable at one store. Existing plans, logs and original recipes remain in MongoDB. Remove an upcoming meal or generate a replacement week if an older basket still has unpriced lines. A government ceiling is a separate reference. For example, the November 11 announcement reported a 3.480 TND/kg retail ceiling for imported tomatoes. [Tunisian National Radio interview](https://www.radionationale.tn/article/6af454a424f658fa46f871aa/نائب-رئيس-المجمع-المهني-للخضر-الطماطم-الموردة-من-مصر-مراقبة-صحيا-وخلال-أسبوع-سيتوفر-المنتوج-الوطني-في-الأسواق)

Recipe ingredients link to matching grocery listings. Selected recipes use grocery adaptations with updated cooking steps and freshly calculated nutrition estimates. The original import and previous meal snapshots retain their original quantities and instructions. Recipe cards use the catalogue's cultural association and local public-domain flag images. [Flagpedia assets](https://flagpedia.net/download)

## Classroom walkthrough

| Sign-in                        | Classroom password | Scope                                                       |
| ------------------------------ | ------------------ | ----------------------------------------------------------- |
| `amine@wellora.com` or `amine` | `12345678`         | John Smith, a shared fictional Free member. Edits persist for other sessions. |
| `admin@wellora.com` or `admin` | `12345678`         | Development-only administrator default.                     |

1. Open the welcome screen and let the three-second logo reveal finish, or select **Skip intro**. A restored session opens directly into the app. Reduced-motion mode bypasses the reveal.
2. Sign in as John Smith, then visit Today, Recipes, and Planner. Open **Tunisian Ojja with Eggs** to see the cultural story, source, original recipe portions and nutrition estimate.
3. Preview a future week from Planner. Enter that week’s budget and the number of diners. Review the full checkout total and the appliances used. If the lower-cost attempt goes over budget, revise the weekly amount.
4. Open Shopping, My kitchen, and Grocery catalogue. Record a receipt and choose whether to add matching packages to pantry stock. Use the PDF or XLSX export to see known estimates and actual spending. Imported promotional prices, card prices and loyalty credits are presented separately.
5. Log a meal and choose whether to deduct matching pantry stock. Log steps or completed exercise, then add a progress check-in. Use your own account to test private photos. The demo account’s publicly known classroom credentials are designed for fictional records.
6. Register with a first name. Watch the panda think while checking your username, then react to the result. Complete the 18+ checkbox and Finish setup. Select your appliances and change your calorie target to see protein, carbs and fat adjust.

## How the application works

```text
React pages + AppProvider  →  same-origin Express API  →  Mongoose / MongoDB
                               Catalogue, accounts, journals and private WebP files live in Atlas.
```

`frontend/src/components` contains shared UI and profile forms. `frontend/src/pages` contains the feature screens. `frontend/src/context/AppContext.jsx` restores the cookie-based session, fetches the recipe catalogue, serializes record changes, and refreshes shared records on focus. Local storage holds appearance preferences. Each protected route derives the user from the server session.

`backend/app.js` mounts the routers. `backend/services/planning/planning-service.js` ranks saved recipes against meal slots, nutrition targets and dietary preferences, then tries a lower-cost candidate plan. `backend/services/journal.js` uses an owner and revision condition for every personal write. The MongoDB journal intentionally embeds the plan, grocery list, pantry and personal records so a purchase and its pantry update use one atomic document write in Atlas. Plan snapshots retain their recipe version and goal reference. Checkout stores the package and price snapshot separately.

Prices use integer millimes. Packaged goods round up to whole packs after pantry stock is deducted. For loose goods, the estimate rounds up to the retailer's advertised order increment and multiplies that weight by the listed rate. With 500 g order increments, a 640 g tomato requirement with an empty pantry needs 1 kg at checkout. Retail weights are as sold, and trims can affect the usable portion. Refresh stale checkout estimates from Shopping. Starting this week's list saves the previous list and receipts in Shopping history.

Targets start with a Mifflin–St Jeor resting-energy estimate, adjusted by usual activity and the user’s goal. Nutrition from the recipe catalogue is an illustrative proxy. Allergy safety requires verified package labels and cross-contact information. Members with saved allergies can browse these drafts and log manually after checking their ingredients. Steps and completed activity are tracked separately, with active calories estimated from logged exercise. [Original resting-energy study](https://pubmed.ncbi.nlm.nih.gov/2305711/)

## Free and Pro

Open **My plan → Explore Pro** on a member account, including the shared demo. Choose 9.99 TND per month, 99.99 TND per year or 299 TND for lifetime access. **Continue to checkout** shows the order total and billing period. Choose **Activate Pro** to complete the demo checkout. New monthly and yearly plans renew automatically in the simulation, anchored to the purchase date. No money moves. In **My plan**, members can turn off renewal and keep access through the displayed date, or end Pro immediately. Existing fixed-term purchases keep their original expiry. Lifetime access has no renewal. Both cancellation options open a skippable Bamboo farewell.

In **Profile → Sign-in details**, a personal account gets its first username change free. Pro can change it again for free seven days after the last successful change. Additional changes use a one-time 0.99 TND simulated checkout when enabled. The new username works for sign-in immediately and email sign-in continues to work. After a password change, members can keep current sessions, review them, or sign out everywhere. **View sign-in sessions** requires the current password each time it opens. It shows the browser and operating system, sign-in time, and approximate city or country where available. Older sessions can show only the original sign-in time. Location is looked up locally from a bundled database, and session records store only the resulting label. The classroom account keeps its shared credentials. [DB-IP location data](https://db-ip.com/db/download/ip-to-city-lite)

Free members can cook 150 recipes and preview the other 350. Pro unlocks those recipes, including full methods, quantities and food logging. Free members can use suggested Coach questions, generate and edit weekly meal plans, check a basket against their budget and log meals and activity. Pro includes personal AI recipe variations, immersive cooking with multiple timers, typed Coach conversations with follow-ups and calorie and macro estimates from meal photos. The Pro daily AI allowance is twice the Free allowance, capped at 50. Express checks the current membership on each protected operation, and MongoDB saves the selected plan. Simulation is enabled by default in development and off in production unless `BILLING_ALLOW_SIMULATION=true` is explicitly set.

Open **Meal plan → Generate week** to set that week’s budget in TND and how many people you’re cooking for. Next week and one person are the defaults. Wellora applies the saved diet, dislikes and nutrition targets before asking the configured AI to rank catalogue recipes. Only the shortlisted recipes, budget, headcount and derived fit scores go to the provider. Express calculates the actual checkout estimate from reviewed products, pantry stock and purchases, and uses its local planner when AI is unavailable. If the lower-cost attempt exceeds the budget, the member can raise it. Refresh the draft for another mix or replace a single meal before confirming. Confirming a preview saves the week’s meals, budget and shopping list together. The budget stays with that week when the list is refreshed.

Recipe photographs are visual illustrations generated from catalogue recipes. The featured couscous uses the existing editorial image. Ingredient details retain their quantities and labels next to the emoji.

## Optional email and AI

For the **hosted password-reset email** on Render Free, verify a sender in Brevo and enable transactional sending. In the Wellora service’s private **Environment** settings, save `BREVO_API_KEY` with transactional send permission and `RESET_FROM` with the verified address. Set `RESET_URL` to the public HTTPS reset page, or leave it unset to use the configured public app origin. Save and deploy. The API uses Brevo over HTTPS when the key is present. To verify delivery, request recovery for a personal account you control and use the link from its inbox. The shared classroom account has fixed credentials. [Render email restrictions](https://render.com/articles/can-i-send-email-over-smtp-from-render) · [Brevo API keys](https://help.brevo.com/hc/en-us/articles/40159485019794-Create-and-manage-your-API-keys)

- Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, optional SMTP credentials, `RESET_FROM`, and `RESET_URL` in `.env`. Recovery responses do not disclose whether a member exists. The email contains a reset link and a copyable one-time recovery code. Both use the same token, expire after 30 minutes, and a successful reset invalidates earlier sessions. To use the code, choose **I already have a recovery code** in the recovery form. The live sender stays off until it is configured. The test suite exercises delivery through a local SMTP capture.
- For Gmail, set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, and `SMTP_SECURE=true`. Use your Gmail address for `SMTP_USER` and `RESET_FROM`, and a Google App Password without spaces in `SMTP_PASSWORD`. Restart the API after updating the file. In local development, current email settings in `.env` override values inherited from an earlier launch. When hosting Wellora, configure email in the hosting environment and set `RESET_URL` to the public HTTPS reset page. [Gmail SMTP settings](https://support.google.com/mail/answer/7104828) · [Google App Passwords](https://support.google.com/mail/answer/185833)

### Terms and AI privacy

Signup requires acceptance of the versioned Terms of Service and Privacy Notice at `/terms`. The account stores the accepted version and timestamp. Existing accounts can accept once before sending content to AI. Wellora does not run a training pipeline on private messages, photos or journals.

### AI for Coach and food estimates

| Priority | Provider   | Model in `.env.example` |
| -------- | ---------- | ----------------------- |
| 1        | Gemini     | `gemini-4-hydrogen`     |
| 2        | Groq       | `openai/gpt-oss-120b`   |
| 3        | Cloudflare | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |
| 4        | OpenRouter | `openrouter/free`       |
| 5        | Z.ai       | `glm-4.7-flash`         |

Z.ai is an optional text backup. Create a standard API key and put it in `ZAI_API_KEY` in the ignored server `.env` or the private Render Environment settings. Enable `ZAI_ZERO_COST_CONFIRMED=true` after confirming the pinned `glm-4.7-flash` model is free for your account. Set `ZAI_ALLOW_PRIVATE_TEXT=true` only after reviewing the data terms and deciding to route member text and recipe edits there. Meal photos use the existing vision providers. [Z.ai setup](https://docs.z.ai/guides/overview/quick-start) · [Z.ai pricing](https://docs.z.ai/guides/overview/pricing) · [Z.ai data terms](https://docs.z.ai/legal-agreement/privacy-policy)

For Cloudflare Workers AI, set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` using a token scoped to Workers AI on the chosen account. Enable `CLOUDFLARE_ZERO_COST_CONFIRMED` only while the account uses Workers Free. The daily Free allowance is 10,000 neurons. Set `CLOUDFLARE_ALLOW_PRIVATE_TEXT=true` for member messages and `CLOUDFLARE_ALLOW_FOOD_PHOTOS=true` for meal photos using Llama 4 Scout. Set the same variables privately in Render for the hosted app. [Workers AI setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) · [Cloudflare Free limits](https://developers.cloudflare.com/workers-ai/platform/pricing/)

Add keys to the ignored server `.env` without a `VITE_` prefix and restart the API. Each provider requires its own `*_ZERO_COST_CONFIRMED=true`. Gemini and Groq offer free usage but also have billed tiers. Confirm that the Gemini project and Groq organization are on Free with paid billing disabled before enabling them. OpenRouter requests are restricted to its free router and sent with zero price ceilings for prompts, completions, images, and requests. The API skips disabled providers, tries the next one on errors or invalid replies, and stops on explicit safety refusals. Each member has a daily AI allowance. [Gemini Developer API pricing](https://aistudio.google.com/docs/pricing#gemini-4-hydrogen) · [Groq Free Plan limits](https://console.groq.com/docs/rate-limits) · [OpenRouter free routing](https://openrouter.ai/openrouter/free)

Free members can choose from 18 Coach suggestions. Each visit shows six, with priority given to topics relevant to the member’s saved data. **Show all suggestions** opens the other twelve. Pantry quantities, planned meals and other account details appear in the interface alongside practical next steps. Coach suggestions and food reference portions use preset prompts. After accepting the current Terms of Service and Privacy Notice, a Pro member can send a typed message with up to four recent exchanges for context. Preset questions use preset topics for context. The app never attaches the member’s profile, account details or journal. Enable private text with the corresponding provider’s `*_ALLOW_PRIVATE_TEXT` flag. OpenRouter private-input requests additionally require zero retention and deny data collection. [Gemini API terms](https://ai.google.dev/gemini-api/terms) · [Groq data controls](https://console.groq.com/docs/your-data) · [OpenRouter routing controls](https://openrouter.ai/docs/guides/routing/provider-selection)

For photo estimates with Groq, configure the confirmed Free account, set `GROQ_VISION_MODEL=qwen/qwen3.8-27b` and `GROQ_ALLOW_FOOD_PHOTOS=true`, then restart Express. The chat model stays separately configurable. In **Food log → Log food → Manual entry → Estimate from a photo**, a Pro member can select a meal photo, review the preview and use **Estimate from photo** to send it. The result includes a portion assumption, calories and macros. The member can adjust the estimate before saving it to the journal. From **Log food**, members can select a meal from their plan or enter calories manually without an image. Recipes, manual logging and planning work without any AI providers. [Groq vision documentation](https://console.groq.com/docs/vision)

### Cooking and shopping workflow

- **Meal planner** previews the full weekly checkout total and cost difference for swaps. **Schedule leftovers** puts extra portions in an open slot and counts groceries once. **Repeat a past week** previews copied dishes for a new headcount and budget, skips linked leftovers and occupied slots, and recalculates the basket.
- **Save my week** handles skipped meals, eating out, and 15-minute swaps. Review the affected meals and grocery quantities before confirming. The update preserves receipts and pantry stock.
- **Meal reviews** in the Food log teach the planner which dishes, ingredients, cuisines and cooking times you prefer. They use your own history inside Wellora and never override profile restrictions or the checkout budget.
- **Which meals use this?** on the Shopping list breaks down quantities by meal, pantry coverage and any likely extra from whole packages. These three features are available on Free.
- **Progress** shows your latest three earned badges. Use **Customize display** to pin up to three earned badges to your account, or choose **Show latest earned** to restore the default. **Browse badges** opens the full 100-badge collection.
- **Recipes and Groceries** recognize common ingredient names in English, French and Arabic. **Cook now** has cooking steps, scaled ingredients, a checklist and a timer. Cooking substitutions change the cooking checklist only. Private notes stay in your journal.
- **Today** includes pantry ideas and a weekly recap. **Shopping → Open offline checklist** saves a device copy. Checkmarks sync to the same account when connected. Record actual purchases through the main shopping list.
- **Tunisia & United States** adds 20 dishes from each country, 10 Free and 30 Pro. To add them to an existing catalogue, run `npm run import:recipes -- database/data/recipes/tunisia-and-us.json`.
- **Special occasions** has six four-serving dishes inspired by Tunisia, Morocco, Senegal and Jordan, with three Free and three Pro. Import this collection with `npm run import:recipes -- database/data/recipes/special-occasions.json`.

GitHub invitations give repository access. Each teammate running a local backend needs a privately shared Atlas database credential and their current public IP on the Atlas access list. Use individual database users scoped to a development database. Copy `.env.example` to `.env`, fill in the Atlas credential and a separate `SESSION_SECRET`, then run `npm ci` and `npm run dev`. When a shared Wellora backend is hosted, classmates can browse through normal app accounts without Atlas access. [Atlas connection guide](https://www.mongodb.com/docs/atlas/driver-connection/)


## Personal data

In **Profile → Account data**, JSON is a free full copy with private photos encoded as WebP data. CSV and Excel provide spreadsheet versions with photo details. They are included with Pro or a one-time 0.99 TND checkout. This version uses the existing simulated checkout and charges nothing. Deleting a personal account asks for confirmation and removes the account, sessions and owned records from Atlas.

## Tests and verification

The [expansion report](Documents/Archive/expansion-progress.md) records the published catalogue audit, planner checks, release commits and presentation walkthrough.

Run these commands from the repository root. The integration suite creates and drops a uniquely named database using `WELLORA_TEST_MONGODB_URI` if provided, or the configured Atlas cluster. The database user needs rights to create and drop that temporary database. The browser suite creates a temporary member and deletes it afterward. For the browser suite, run the app with the catalogues, current retailer prices, and the John Smith demo seed loaded.

```powershell
npm.cmd test
npm.cmd run test:api
npm.cmd run build
$env:WELLORA_BROWSER_CHANNEL = "msedge"
npm.cmd run test:browser
npm.cmd audit --omit=dev
```

To check the configured vision provider, set `$env:WELLORA_LIVE_VISION = "1"` and run `npx.cmd playwright test tests/browser/food-photo.spec.js`. This sends the public couscous photo, checks the editable estimate and verifies the saved calories after a reload. Clear the flag with `Remove-Item Env:WELLORA_LIVE_VISION` to use the offline fixture again.

The browser test task defaults to Edge on Windows. To use Playwright Chromium, run `npx.cmd playwright install chromium` and set `WELLORA_BROWSER_CHANNEL=chromium`. Override `WELLORA_TEST_URL` to run against the built app served by Express. Browser captures for the project guide can be regenerated by setting `WELLORA_CAPTURE=1` and running the browser suite. Install the PDF requirements with `py -m pip install -r scripts/guide/requirements.txt`, then run `py scripts/guide/build_guide.py` to produce the project guide under `output/pdf/`.

## Copyright

Original Wellora materials are all rights reserved. The license describes permitted collaborator use. See [LICENSE](LICENSE).

## Future public release

Deployment is a separate, strictly **$0** phase. Host the compiled frontend and Express API on a supported HTTPS runtime. Set `APP_ORIGIN`, `RESET_URL`, `SESSION_SECRET` and `MONGODB_URI` as server settings, then allow the host to connect in Atlas Network Access. Private images are compressed on upload and stored in Atlas with owner checks. Check Atlas storage, the host’s request size limit for photo uploads, and AI provider quotas before sharing the app. [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [Atlas network access](https://www.mongodb.com/docs/atlas/security/ip-access-list/)

### Kitchen and daily targets

Finish setup includes an illustrated appliance picker. The hotspots and checkboxes stay in sync and support keyboard and touch. Selecting no appliances admits no-cook dishes. Existing profiles without an inventory retain their previous choices until they set one. Each recipe lists required appliances and supported alternatives. Manual meal selection, AI shortlisting and final plan validation use the same equipment rule. Profiles with saved allergies require verified product and cross-contact evidence.

Setup and Settings rebalance calories, protein, carbohydrate and fat. The edited value is held fixed and macro edits preserve total calories. Express sends only those four numbers and the edit to an eligible private-text provider, then checks and reconciles the response with 4/4/9 kcal per gram. The panda shows when AI is working. Offline or exhausted quota uses a labelled local calculation. Turn off balancing to enter a clinician’s targets independently.

The panda flags calorie targets below Wellora’s 1,200 kcal setup minimum and warns when a weight-loss target meets or exceeds estimated maintenance. These checks run locally. A confirmed initial target is saved even if future updates after check-ins are enabled. [NIDDK Body Weight Planner](https://www.niddk.nih.gov/bwp)

Food log offers editable reference estimates for common meals when the server has no eligible provider, an allowance runs out, or a provider fails. The estimates are labelled in the log. Meal photos require Pro, acceptance of the current terms, and an enabled vision provider on the server.
