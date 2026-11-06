# Wellora 🌱

An English-language nutrition and everyday activity frontend for adults **18+** in Tunisia. Built for Omar’s university web development project with **React JSX, JavaScript, CSS, Vite, React Router, Bootstrap and React Bootstrap**.

This delivery is a working **frontend demo**. It includes persistent local interactions and calculations, not a backend or simulated AI. The Carrefour and Monoprix prices, nutrition catalogue, recipes and fictional member are clearly labelled sample data. Real product data can be added later.

## Run it in VS Code

1. Install Node.js **22.12+** (or a newer supported LTS) and VS Code.
2. Download/clone this repository, then open the **Wellora** folder in VS Code. You can also open `Wellora.code-workspace`.
3. Choose **Terminal → New Terminal** and run:

```bash
npm ci
npm run dev
```

4. Open the localhost URL printed in the terminal (normally `http://localhost:5173`). Leave that terminal running. Stop it with **Ctrl+C**.

Do not open `index.html` directly: Vite serves the JSX application. No MongoDB, API key or environment variables are needed for this frontend. `.env.example` explains the future API configuration; never put secrets in a `VITE_` variable.

Useful commands:

```bash
npm test              # calculation and validation checks
npm run build        # create the production dist folder
npm run preview      # serve that production build locally
npm run format       # format the source code
```

VS Code also has **Terminal → Run Task → Wellora: start**. HashRouter keeps page refreshes working on simple static hosts. Root deployment is assumed; subfolder hosting needs Vite’s `base` and public asset paths adjusted.

## Explore the demo

- Choose **Explore the demo** for Amine Ben Ali’s fictional profile, current-week meals, food logs, pantry, shopping list and weight history.
- Member username: **amine**; any practice password of at least eight characters.
- Administrator username: **admin**; demo password: **12345678**. The `admin@wellora.com` alias also works.
- Create a profile with first/last name, unique username, email and an eight-character practice password. Complete the five onboarding steps. New profiles start with empty personal records rather than fabricated plans.
- Sign out from the account menu. Demo member reset is in **Settings → Demo & data**.

**These are demonstration accounts, not secure authentication.** Member passwords are deliberately not saved or verified; the form explains this. Roles, suspension and route guards demonstrate the interface only. Browser data can be inspected/changed by anyone using that browser. Do not use a real password or private health information. Server authentication, password hashing, authorization and ownership enforcement belong to the future Express/MongoDB phase.

## What works

| Area       | Current behavior                                                                                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome    | Skippable animated logo/tree introduction; reduced-motion support; replay in Settings                                                                                                           |
| Onboarding | Adult age validation, measurements, goals, diet/allergies/dislikes, weekly budget/stores, check-in frequency, editable targets, saved draft                                                     |
| Today      | Consumed/remaining calories and macros, meals, steps, logged activity energy, weight chart, shopping summary, streak                                                                            |
| Meal plan  | Sample daily/weekly views, recipe details, portion changes with historical versions, planned-meal completion                                                                                    |
| Recipes    | Search, categories, favourites, allergy filter, emoji artwork, portions, ingredients and cooking instructions                                                                                   |
| Food log   | Catalogue foods/drinks, custom meals, nutrition totals, editable portions/past dates, saved meals, deletion with Undo                                                                           |
| Shopping   | Single/multiple preferred stores, pantry deductions, whole packages, manual additions, quantity edits, purchase checks, actual spending, history, budget decisions, PDF and genuine XLSX export |
| Pantry     | Add/edit/remove quantities and expiry dates, optional purchase additions and meal deductions                                                                                                    |
| Activity   | Daily steps plus completed timed activity logging, edit/delete, estimated active calories; no workout planner                                                                                   |
| Progress   | Weekly/monthly check-ins, weight trend, optional waist/notes/photos, achievements, goal and target revision history                                                                             |
| Settings   | Editable profile, avatar, targets, system/light/dark appearance, JSON record export, demo reset and local account deletion                                                                      |
| Admin      | Local account suspension/deletion, product/price CRUD with history, recipe CRUD/review, sample report review, statistics calculated from records                                                |

The layout prioritizes laptops and adapts navigation, columns and controls for smaller screens. The supplied light/dark PNG logos are in `public/brand`. Poppins is bundled locally. Primary brand green is `#22A652`, dark neutral is `#1F2937`, and the dark wordmark color is `#F6FAFC`. Buttons use a darker green for readable white text.

## How the code fits together

| File/folder                        | Responsibility                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `index.html`                       | Mount point and early theme application                                                                                  |
| `src/main.jsx`                     | Starts React, imports CSS/fonts, wraps the app with router, shared state and an error boundary                           |
| `src/App.jsx`                      | Maps URLs to page components and updates page title/scroll position                                                      |
| `src/context/AppContext.jsx`       | Shared state, local persistence, demo session/roles, registration, profile updates, theme, notifications and Undo toasts |
| `src/components/Layout.jsx`        | Top navigation, mobile navigation, account menu, notifications and protected route layout                                |
| `src/components/UI.jsx`            | Reusable buttons’ icons, fields, dialogs, empty states, charts, photo renderer, brand and intro                          |
| `src/components/ProfileFields.jsx` | Shared form sections used by onboarding and settings                                                                     |
| `src/components/RecipeDetails.jsx` | Recipe details, logging and optional pantry consumption                                                                  |
| `src/pages/`                       | One React component for each main screen                                                                                 |
| `src/lib/core.js`                  | Pure date, nutrition, money, shopping, allergy, activity and target calculations                                         |
| `src/lib/photos.js`                | Local IndexedDB image storage and 5 MB upload validation                                                                 |
| `src/lib/exports.js`               | JSON download plus lazily loaded jsPDF/ExcelJS shopping exports                                                          |
| `src/data/catalog.js`              | Labelled example foods, recipes and chain-level product prices                                                           |
| `src/data/seed.js`                 | Creates a fresh fictional dataset relative to the current Tunis date                                                     |
| `src/styles.css`                   | Shared color tokens, component styling, light/dark modes and responsive breakpoints                                      |
| `tests/core.test.js`               | Node’s built-in tests for the shared calculations                                                                        |

### A simple data-flow example

When a user logs a meal, the form validates its date, portion and known allergens. `recipeNutrition()` calculates a nutrition snapshot. The page calls `updateUser()` from the context. React renders the updated food log and dashboard, and the context saves the changed database to localStorage. Existing nutrition snapshots remain unchanged if an administrator later edits a recipe.

This uses ordinary React components, props, event handlers, `useState`, `useEffect` and Context. Most forms keep temporary inputs in page state; confirmed records go into shared state. Functions such as `setDb(old => ...)` use the previous value so consecutive updates do not overwrite each other.

### Local storage and images

- `wellora-data-v1`: local demo database.
- `wellora-session`: current local profile ID; not an authentication token.
- `wellora-theme`: `system`, `light` or `dark`.
- `wellora-intro-seen`: first-visit intro preference.
- `wellora-onboarding-<id>`: incomplete onboarding draft.
- IndexedDB `wellora-photos`: avatar/check-in image blobs, limited to 5 MB per image.

Data belongs to the browser origin and does not sync between devices. A different localhost port has different data. Clearing site data removes it. JSON exports include record metadata and photo references, not the image files themselves. Keep original photos separately. Browser quota failures display an error. Refreshing a shopping list archives the previous basket, including its purchased/actual-cost fields, and creates a new unpurchased basket from the current plan and pantry.

## Calculations and assumptions

**Nutrition:** sample foods have nutrients per 100 g/ml. Ingredient quantities scale these values; total recipe nutrition is divided by the recipe yield and multiplied by the chosen servings. A saved log stores the result. Catalogue allergy matching uses its explicit allergen tags; user-entered custom meals require the user to check ingredients.

**Money:** amounts are integer **millimes** (`1 TND = 1,000 millimes`). Display and export use three decimal places. Shopping aggregates required ingredients, deducts non-expired pantry stock, rounds required packages upward and compares the full package cost across enabled products/stores. Single-store shopping selects one retailer for the generated ingredient basket. Custom additions retain the store the user chose. Missing products/prices are visibly flagged and excluded from numeric totals, so incomplete totals are not a full quote. No store availability is claimed.

**Energy targets:** a Mifflin–St Jeor resting-energy starting estimate uses age, sex, height and weight. Activity factors (1.2/1.375/1.55/1.725), goal adjustments (−300/0/+200/+250 kcal) and a 25% protein / 45% carbohydrate / 30% fat split are demo design assumptions, not personalized clinical prescriptions. Estimates have lower guards of 1,200 kcal for women and 1,500 for men; manual targets are allowed from 1,200–6,000 with internally consistent macros. The target date does not force a predicted rate of change. Manual target overrides pause automatic revisions. Changes retain previous target snapshots and notify the user; existing sample plans retain their portions rather than being presented as newly personalized plans.

**Activity:** estimated active kcal = `(MET − 1) × weight in kg × duration in hours`. Subtracting 1 removes estimated resting energy. The activity choice represents intensity. Height is used only for approximate walking distance, assuming step length is 41.3% of height. This stride ratio is a demo assumption. Steps do not add calories on top of timed walks, and activity calories do not increase the daily food target. Actual individual expenditure can differ substantially.

Primary references:

- [Mifflin et al., original resting-energy equation](https://pubmed.ncbi.nlm.nih.gov/2305711/)
- [2024 Adult Compendium of Physical Activities](https://pacompendium.com/)
- [Walking intensity values](https://pacompendium.com/walking/)
- [Running intensity values](https://pacompendium.com/running/)
- [Limitations of standard MET estimates](https://pacompendium.com/corrected-mets/)

## What is deliberately deferred

- Express APIs, MongoDB/Mongoose, real secure accounts, sessions, uploads and ownership enforcement.
- AI meal generation, coach chat, food-photo analysis and any pretend AI results.
- Personalized new meal plans and automated ingredient substitutions. The current cheaper-price action compares prices for the same ingredients.
- Real Carrefour/Monoprix product data and verified nutrition; these will be supplied later.
- Community and family features.
- Workout planning/routines (removed from this phase by request); completed activities remain loggable.

### Connecting the backend later

Keep each page’s UI and replace context persistence with API calls. Model separate user, goal, progress, plan, recipe, log, shopping, product and store records. Store recipe/price/target snapshots for history. Authenticate on the server, hash passwords there, use secure sessions, validate every request and enforce ownership/admin permissions on every endpoint. Move image uploads to protected server storage. Never trust local UI guards or client totals as authorization or authoritative calculations. Only then replace the demo sign-in behavior.

For real catalogue prices, the entry point is `src/data/catalog.js` (initial seed) or the admin product editor (current browser data). Existing saved demo state is not automatically replaced when seed files change; reset or clear the development origin if a clean seed is needed.

## Validation

`npm test` covers exact adult birthdays, date periods, streaks, nutrition scaling, allergy checks, integer money, package rounding, pantry expiry/batches, single versus multiple stores, product package comparisons, missing prices, actual spending and activity/target calculations. `npm run build` checks JSX/module compilation and produces the runnable production bundle. PDF and Excel libraries load only when exporting; the large ExcelJS export chunk is expected.

A useful presentation route: Explore demo → Today → Meal plan → adjust a serving → Shopping → refresh → record a purchase → Food log → Activity → Progress → Settings. For admin, sign out and use the displayed demo credentials.

### Browser smoke checks in this delivery

Verified the sample dashboard, meal logging and recalculated totals, timed activity saving, shopping purchase/actual spend, PDF/XLSX download completion, administrator sign-in, sample reset, dark mode, and mobile navigation in a 390-pixel frame. These are frontend checks, not server security tests.
