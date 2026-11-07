# Wellora

Wellora is an English-language nutrition and fitness tracker for adults **18 and over** in Tunisia. Plan meals around local foods, compare a grocery basket in TND, record steps and activities, and follow progress over time.

This release is a **React frontend demo**. Recipes, nutrition values, retailer prices and Amine’s example records are sample data. Your own entries stay in the browser where you create them.

## Run the project

Use Node.js **22.12 or newer** and npm. Extract the project ZIP or clone the private repository with a GitHub account that has access.

```sh
git clone https://github.com/OmarHassenPro/Wellora.git
cd Wellora
code .
```

If you extracted the ZIP, open the folder containing `package.json` in VS Code. In the integrated terminal, run the following commands.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite, normally `http://localhost:5173`. Keep the terminal running during use. Press **Ctrl+C** to stop. VS Code also provides **Terminal → Run Task → Wellora: start**. No environment file, database or API key is required. `.env.example` identifies configuration reserved for a future server.

| Command | Result |
| --- | --- |
| `npm test` | Run the Node test suite. |
| `npm run build` | Build the production frontend into `dist/`. |
| `npm run preview` | Serve an existing production build locally, normally at `http://localhost:4173`. |
| `npm run format` | Format the frontend, tests and README with Prettier. |

The static build uses hash-based navigation. Serve `dist/` at the root of an HTTP or HTTPS site. Local password verification requires localhost or HTTPS.

## Try a profile

- **Explore demo** opens Amine Ben Ali’s fictional profile. It includes a sample week of meals, a pantry, purchases to plan, steps and weight history. Changing a serving updates the linked shopping list. Use the sample member’s Settings to reset the example records.
- **Get started** creates a local profile with first name, last name, email and a practice password of at least eight characters. Onboarding collects the date of birth, measurements, goal, diet, allergies, dislikes, stores, budget, step goal and check-in preferences. New profiles can add recipes to their own planner.
- **Sign in** uses the email and password from registration. The development administrator is available through `npm run dev` with **admin@wellora.com** and **12345678**. Development also accepts the `admin` username. Production builds disable administrator sign-in and administrator session restoration.

New profiles use Web Crypto PBKDF2-SHA-256 with a random 16-byte salt and 600,000 iterations. The browser stores the resulting password verifier. A per-tab session survives page refreshes. This frontend stores health records locally and can be inspected by someone with access to the browser. Use example records when demonstrating the app.

**Upgrading an older copy.** Earlier versions accepted practice passwords without saving a verifier. Those personal records stay in browser storage, but the previous sign-in cannot authenticate them. Create a new profile with a different email to use password-verified sign-in. The public sample remains available through **Explore demo**. Old remembered sessions are cleared. Previously onboarded profiles with a missing or under-18 birth date must complete the current age check.

## Features

| Screen | Actions |
| --- | --- |
| Welcome | Skip the animated introduction, switch between System, Light and Dark, open the featured recipe, or explore a tool in the sample profile. |
| Today | Review consumed and remaining calories/macros, meals, activity, shopping and weight trend. Navigate to a record to update it. |
| Planner and recipes | Browse day/week views. Pick an approved recipe, change servings, swap meals and log completed meals. Recipe details show emoji artwork, portions, nutrition, ingredients and ordered instructions. Plan edits retain earlier snapshots. |
| Food log | Record catalogue foods, drinks and custom meals, edit portions on past dates and save confirmed meals for reuse. Nutrition totals come from recorded ingredients and servings. |
| Shopping and pantry | Compare chain-level sample prices from Carrefour and Monoprix. Deduct usable pantry stock, round up to whole packages, add items, change quantities and record actual purchases. Review cheaper store prices or adjust the budget. Export PDF or XLSX. |
| Fitness | Replace the daily step total or log a timed activity. Listed activities display an approximate energy estimate. For other activities, enter a device reading or leave calories blank. Edit or delete past entries. |
| Progress | Make weekly or monthly weight check-ins with optional waist, notes and a real photo. Review trends, milestones, target revisions and goal history. |
| Settings | Edit your profile, targets and appearance. Replay the introduction, export your own records as JSON or delete a personal profile. |
| Development administration | Review local account status, products and price history, recipes, sample reports and statistics derived from browser records. |

The primary surfaces are white in light mode and near-black in dark mode. The navbar saves the selected theme. System mode follows the operating system. The app adapts navigation for smaller screens and honors the reduced-motion preference.

## How the calculations work

- **Nutrition.** Catalogue foods define nutrients per 100 g or ml. The recipe calculation sums ingredient amounts, divides by recipe yield and scales to the chosen servings. Food logs retain the nutrition snapshot at confirmation. Known catalogue allergens are checked against the profile. Custom meals depend on the ingredients and nutrition you enter.
- **Shopping.** Prices and totals use integer millimes, with 1,000 millimes per TND. Basket generation subtracts usable pantry quantities and compares the cost of whole packages. Missing catalogue prices are identified in the list. Sample prices describe a chain and carry no stock information.
- **Targets.** The demo uses the Mifflin–St Jeor resting-energy equation with activity and goal adjustments. Settings supports manual overrides. Revisions preserve history, and upcoming unlogged meal portions can adjust to a new calorie target. [Original equation](https://pubmed.ncbi.nlm.nih.gov/2305711/)
- **Active energy.** For a listed activity the estimate is `(MET − 1) × recorded weight in kg × duration in hours`. Steps are recorded separately to avoid double-counting timed walks. The calculation is approximate and uses no AI service. [Adult Compendium of Physical Activities](https://pacompendium.com/)

## Source and storage

- `src/pages/` holds the visitor experience and member screens. `src/components/` holds the brand, navigation, dialogs, fields and recipe details.
- `src/context/AppContext.jsx` manages local profiles, session selection, the theme and notifications. `src/lib/auth.js` handles password verification and demo access checks.
- `src/lib/core.js` implements nutrition, grocery, date and activity calculations. `src/lib/plans.js` manages plan versions and linked shopping updates.
- `src/data/catalog.js` defines the sample foods, recipes, products and store prices. `src/data/seed.js` creates the fictional member’s records relative to the current date in Tunisia.
- `src/lib/photos.js` stores avatar and check-in image files in IndexedDB, with a 5 MB limit per file. `src/lib/exports.js` generates downloads. JSON exports omit password verifiers and include photo references. Keep original images separately.
- `public/brand/` contains the supplied logo assets. `public/editorial/` contains the landing-page food image. Typography is bundled with the project.

Profile data is stored under `wellora-data-v1` in localStorage. The current tab uses `wellora-session-v2` in sessionStorage. Appearance, intro and onboarding draft preferences are stored per browser origin. A different hostname or port opens separate data. Clearing site data removes the local records and photo files.

## Verification and next phase

`npm test` exercises password verification, development-role restrictions, owner-scoped profile updates, the exact 18th birthday, allergy filtering, portion totals, pantry deductions, package rounding, store budgets and activity estimates. For a browser walkthrough, open **Explore demo**, adjust a meal serving, inspect Shopping, log steps and a timed activity, then switch themes and open the same views at a mobile width.

The planned backend uses Express and MongoDB/Mongoose with server-enforced ownership, role checks, secure sessions and protected uploads. AI meal generation, calorie-burn estimation by AI, photo estimates and coach chat belong to that phase. Community and family sharing are future features. The current tracker focuses on recorded movement and steps.
