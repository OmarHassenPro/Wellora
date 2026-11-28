"""Build the professor overview, live demo walkthrough and developer guide."""
from pathlib import Path
import argparse
import os
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, PageBreak, Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle


ROOT = Path(__file__).resolve().parents[1]
GREEN = colors.HexColor("#22A652")
INK = colors.HexColor("#1F2937")
MUTED = colors.HexColor("#4C5B58")
FOREST = colors.HexColor("#185736")
PALE = colors.HexColor("#ECF7EE")
LINE = colors.HexColor("#D6E5DB")
PAPER = colors.HexColor("#F7FAF8")
PAGE_WIDTH, PAGE_HEIGHT = A4
MARGIN = 50
WIDTH = PAGE_WIDTH - 2 * MARGIN - 12
PAGE_COUNT = 10


def fonts():
    windows = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
    linux = Path("/usr/share/fonts/truetype/dejavu")
    for name, local, alternative, fallback in [
        ("Body", "segoeui.ttf", "DejaVuSans.ttf", "Helvetica"),
        ("Bold", "segoeuib.ttf", "DejaVuSans-Bold.ttf", "Helvetica-Bold"),
        ("Display", "georgia.ttf", "DejaVuSerif.ttf", "Times-Roman"),
        ("Mono", "consola.ttf", "DejaVuSansMono.ttf", "Courier"),
    ]:
        candidate = next((path for path in (windows / local, linux / alternative) if path.is_file()), None)
        if candidate:
            pdfmetrics.registerFont(TTFont(name, str(candidate)))
            yield name, name
        else:
            yield name, fallback


FONT = dict(fonts())
pdfmetrics.registerFontFamily(FONT["Body"], normal=FONT["Body"], bold=FONT["Bold"],
                             italic=FONT["Body"], boldItalic=FONT["Bold"])


def style(name, font, size, line, color, **kwargs):
    return ParagraphStyle(name, fontName=FONT[font], fontSize=size, leading=line,
                          textColor=color, alignment=TA_LEFT, **kwargs)


STYLES = {
    "cover": style("cover", "Display", 65, 69, INK, spaceAfter=11),
    "hero": style("hero", "Display", 25, 32, INK, spaceAfter=14),
    "title": style("title", "Display", 32, 38, INK, spaceAfter=13),
    "kicker": style("kicker", "Bold", 9, 14, FOREST, spaceAfter=8),
    "section": style("section", "Bold", 13, 17, FOREST, spaceBefore=10, spaceAfter=5, keepWithNext=True),
    "body": style("body", "Body", 10.4, 15.2, INK, spaceAfter=9),
    "compact": style("compact", "Body", 9.55, 13.35, INK),
    "small": style("small", "Body", 8.65, 12.1, MUTED, spaceAfter=7),
    "cell": style("cell", "Bold", 9.1, 12.5, FOREST),
    "code": style("code", "Mono", 8.4, 12.2, INK, spaceAfter=3),
    "metric": style("metric", "Display", 25, 31, FOREST),
}


def p(text, kind="body"):
    return Paragraph(text, STYLES[kind])


def heading(section, title, deck=None):
    result = [p(section.upper(), "kicker"), p(title, "title")]
    if deck:
        result.append(p(deck))
    return result


def table(rows, widths=None):
    widths = widths or [135, WIDTH - 135]
    values = [[p(escape(a), "cell"), p(b, "compact")] for a, b in rows]
    widget = Table(values, colWidths=widths, hAlign="LEFT")
    widget.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), PALE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), .35, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
    ]))
    return widget


def callout(title, body):
    widget = Table([[p(title, "cell")], [p(body, "compact")]], colWidths=[WIDTH], hAlign="LEFT")
    widget.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), PALE),
        ("LINEBEFORE", (0, 0), (0, -1), 2, GREEN),
        ("LEFTPADDING", (0, 0), (-1, -1), 13),
        ("RIGHTPADDING", (0, 0), (-1, -1), 13),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    return widget


def steps(items):
    return [p(f"<b>{index}. {title}</b> {text}") for index, (title, text) in enumerate(items, 1)]


def screenshot(captures, name, caption):
    path = captures / name
    if not path.exists():
        return []
    image = Image(str(path), width=WIDTH, height=242, kind="proportional")
    image.hAlign = "LEFT"
    return [Spacer(1, 8), image, Spacer(1, 5), p(caption, "small")]


def source(text, url):
    return f'<link href="{escape(url)}" color="#185736"><u>{escape(text)}</u></link>'


def commands(text):
    box = Table([[Preformatted(text, STYLES["code"])]], colWidths=[WIDTH], hAlign="LEFT")
    box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PAPER), ("BOX", (0, 0), (-1, -1), .5, LINE),
        ("LEFTPADDING", (0, 0), (-1, -1), 12), ("TOPPADDING", (0, 0), (-1, -1), 9),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
    ]))
    return box


def frame(canvas, doc):
    page = doc.page
    canvas.saveState()
    canvas.setTitle("Wellora | Project overview and developer guide")
    canvas.setAuthor("Omar Hassen | SMU MedTech")
    canvas.setSubject("A locally running nutrition, groceries and activity application")
    canvas.setFillColor(GREEN)
    canvas.rect(MARGIN + 6, PAGE_HEIGHT - 47, 27, 2.4, fill=1, stroke=0)
    canvas.setFillColor(MUTED)
    canvas.setFont(FONT["Bold"], 8)
    canvas.drawRightString(PAGE_WIDTH - MARGIN - 6, PAGE_HEIGHT - 46, "SMU MEDTECH  /  WEB DEVELOPMENT")
    canvas.setStrokeColor(LINE)
    canvas.line(MARGIN + 6, 49, PAGE_WIDTH - MARGIN - 6, 49)
    canvas.setFont(FONT["Body"], 8)
    canvas.drawString(MARGIN + 6, 34, "WELLORA    /    CLASSROOM EDITION")
    canvas.drawRightString(PAGE_WIDTH - MARGIN - 6, 34, f"{page:02d} / {PAGE_COUNT:02d}")
    if page == 1:
        mark = ImageReader(str(ROOT / "frontend/public/brand/mark.png"))
        canvas.drawImage(mark, MARGIN + 6, PAGE_HEIGHT - 158, width=49, height=37, mask="auto")
    canvas.restoreState()


def project_overview():
    metrics = Table([
        [p("300", "metric"), p("5,507", "metric"), p("2", "metric"), p("$0", "metric")],
        [p(label, "small") for label in ("Illustrated recipes", "Grocery source rows", "Tunisian retailers", "Local service fees")],
    ], colWidths=[WIDTH / 4] * 4, hAlign="LEFT")
    metrics.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PALE), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, 0), 11), ("BOTTOMPADDING", (0, 1), (-1, 1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
    ]))
    return [Spacer(1, 114), p("PROJECT OVERVIEW AND DEVELOPER GUIDE", "kicker"),
            p("Wellora", "cover"), p("Meal planning, grocery budgets and a daily journal for adults in Tunisia.", "hero"),
            p("<b>Omar Hassen</b> &nbsp; | &nbsp; South Mediterranean University, MedTech &nbsp; | &nbsp; November 2026", "small"),
            Spacer(1, 14), metrics, Spacer(1, 21),
            p("Members plan meals with priced ingredients, check what is already in the kitchen, and see which packages and order weights they need. The same account stores food, completed exercise, steps and weight check-ins."),
            p("The core app runs locally from VS Code with React, Express and MongoDB. The catalogue keeps the source evidence visible, including uncertain ingredient matches, historical promotions and draft nutrition estimates."),
            p("READING MAP", "kicker"),
            p("02-03 &nbsp; Classroom demonstration &nbsp;&nbsp; 04-06 &nbsp; React components<br/>07-08 &nbsp; API and data model &nbsp;&nbsp; 09-10 &nbsp; Calculation, setup and verification", "small")]


def demo_one(captures):
    return heading("Professor walkthrough", "Start with the member journey",
                   "Use Amine’s fictional classroom account to show an existing journal, then register a separate account to explain profile setup.") + steps([
        ("Open Wellora.", "Launch <b>Wellora: run local app</b> in VS Code and open <b>127.0.0.1:5173</b>. The wordmark reveal takes three seconds. Skip intro and reduced motion are both supported."),
        ("Sign in as Amine.", "Use <b>amine@wellora.com</b> and the classroom password <b>12345678</b>. Today shows the planned meals, food totals, activity, next basket and weight trend."),
        ("Show a new account.", "Register with a first name and try a taken username. Once the panda confirms an available username, finish signup. In Finish setup, select appliances and change a calorie target to see the macros adjust and the panda flag unsuitable targets."),
        ("Show persistence.", "Open the same fictional account in a second browser session after making a small permitted edit. The server returns the same MongoDB journal. Use personal accounts for private photos."),
    ]) + screenshot(captures, "today.png", "Wellora running locally. Today presents Amine’s fictional journal and daily targets.") + [
        callout("Suggested presentation time", "Spend about two minutes here. Use the next page for the main planning, checkout and logging demonstration.")]


def demo_two(captures):
    return heading("Professor walkthrough", "Plan, price and record",
                   "Show how the grocery estimate responds to recipes and pantry stock, then connect the plan to the daily journal.") + steps([
        ("Open a recipe.", "Find <b>Tunisian Ojja with Eggs</b>. Show the origin flag, story, fun fact and full-batch price. Filter by country or goal, sort by price and open a Pro preview from a Free account."),
        ("Preview a plan.", "Choose Generate week on a Pro account. Enter the week’s budget and number of diners. Check the recipes fit the selected appliances, then save the preview to add meals and groceries together."),
        ("Follow the products.", "Open Grocery catalogue and filter to Monoprix. Read a flyer’s label. In Shopping, record the cost of a purchase and choose whether to save its packs to My kitchen."),
        ("Try Food log and Coach.", "On Pro, open AI estimate, choose a meal photo, confirm sharing, then review the calories before saving. In Coach, use a suggested question on Free or write a follow-up on Pro."),
    ]) + screenshot(captures, "recipe.png", "The recipe detail dialog displays the dish’s story, source, preparation time and estimated nutrition.") + [
        callout("What the grocery estimate means", "The estimate shows retailer prices, the packages or order weights, and costs after pantry deductions. Saved receipts show actual spending.")]


def react_pages():
    sections = [
        ("main.jsx · ErrorBoundary", "Bootstraps React, Bootstrap and local fonts. BrowserRouter supports direct URLs. The boundary gives a recovery link if a render fails."),
        ("App.jsx · App, RouteEffects", "App waits for session restoration, then selects the screen. RouteEffects updates the document title and scroll position on navigation."),
        ("AppContext.jsx · AppProvider, useApp", "Cookie-session bootstrap, catalogue loading, theme state and success toasts. Queues mutations, passes the owner’s revision, and refreshes on focus or a timer."),
        ("Auth.jsx · Auth, AccountDialog", "Public landing and imported featured recipe. The dialog handles registration, username or email login, Remember me and recovery."),
        ("ResetPassword.jsx · ResetPassword", "Reads the reset token from the URL fragment and submits it with the new password. The fragment stays out of the initial HTTP request."),
        ("Onboarding.jsx · Onboarding", "Collects goals, dietary needs, stores, appliances and daily targets in a separate setup flow."),
        ("Dashboard.jsx · Dashboard", "Today’s view joins the member’s plans, logs, exercise, steps, shopping and check-ins. Meter, Nutrition and Movement are private components in the same file."),
        ("Planner.jsx · Planner", "Manual entries use unlocked recipes. Pro proposes a week for the diners, budget, diet, available equipment and pantry."),
        ("Recipes.jsx · Recipes", "Searches all 300 dishes. Filters by origin, goal, kitchen and membership, and sorts by name, time, calories or full-batch checkout."),
        ("Shopping.jsx · Shopping", "Three routes for the basket, My kitchen and catalogue. Supports package choices, actual spend, receipt undo, pantry edits, price provenance and exports."),
        ("FoodLog.jsx · FoodLog", "Logs foods, drinks, custom meals, reusable meals and approved estimates. Shows daily macros, remaining targets when available, and private meal photos."),
        ("Activity.jsx · Activity", "Records one daily step total and completed timed exercise. Uses activity type, intensity, duration and recorded weight for estimated active calories."),
        ("Progress.jsx · Progress", "Weekly/monthly check-in editing, private progress photos, trends, achievements, goal history and target revisions."),
        ("Settings.jsx · Settings", "Profile and avatar editing, targets, appearance, membership, account export and deletion."),
        ("Coach.jsx · Coach, ChatTurn", "Coach sends suggestions or consented Pro messages to the AI service. ChatTurn renders each question and reply in the conversation."),
        ("Admin.jsx · Admin", "Role-gated management of accounts, products, manual price verification, recipe reviews, ingredient flags, reports and aggregate counts."),
    ]
    first = heading("Developer guide 01 / React", "From login to meal planning",
                    "React uses the active session to load member data and turns each screen action into a validated request.") + [
        table(sections[:9], [157, WIDTH - 157]), Spacer(1, 16),
        callout("Follow a change in the planner", "Plan a meal calls /api/planner/entry/preview. Express quotes the recipe against prices and pantry stock. The member confirms the revision and AppProvider adopts the updated journal.")
    ]
    second = heading("Developer guide 02 / React", "Journal and administration") + [
        table(sections[9:], [157, WIDTH - 157]), Spacer(1, 16),
        p("Client modules", "section"),
        p("api.js handles JSON, multipart uploads and API errors. core.js contains date, energy, nutrition and money calculations. planningRules.js and kitchen.js share meal and appliance eligibility with Express. targetBalance.js preserves the edited value during linked adjustments. photos.js wraps photo routes. exports.js loads the shopping PDF and XLSX writers on demand."),
        p("State ownership", "section"),
        p("The journal and receipts live in MongoDB. React holds form inputs, the active view and fetched data in memory. The device theme is the browser’s one persistent UI preference."),
    ]
    return first, second


def react_components():
    return heading("Developer guide 03 / React", "Shared interface components") + [
        table([
            ("Layout", "Protected outlet, desktop links, mobile top navigation, account and notification menus, classroom banner and toast actions."),
            ("ProfileFields · KitchenPicker", "ProfileFields shares setup and settings inputs. KitchenPicker uses labelled picture hotspots and checkboxes to save available appliances."),
            ("ThemeControl", "Three-way system/light/dark control. AppProvider applies the chosen mode and frontend/public/theme.js sets it before React renders."),
            ("RecipeDetails · RecipeFlag", "RecipeFlag shows the country of origin. RecipeDetails shows the story, fact, kitchen needs, shopping links and allergens, or an upgrade preview."),
            ("LogRecipeDialog", "Confirms servings, date, private meal photo, pantry deduction and save-for-reuse for a catalogue recipe."),
            ("FoodEstimate · TargetEditor", "FoodEstimate produces an editable meal estimate. TargetEditor keeps the changed field fixed, requests an AI split and shows the panda while waiting."),
            ("PhotoField", "File picker, temporary preview, optional centre crop and removal controls. The local server validates, processes and stores the image."),
            ("Icon · Brand", "Icon draws the existing UI glyphs. Brand places the supplied PNG mark beside a theme-coloured wordmark."),
            ("PageHeading · Empty · Field", "Consistent screen headings and actions, helpful empty states, accessible labelled inputs, errors and hints."),
            ("WorkingStatus · RecipeArtwork · Membership", "Shows progress and the AI panda, displays recipe photos by ID and presents membership and simulated checkout."),
            ("Dialog · Confirm · Pill", "Modal wrapper around React Bootstrap, reusable confirmation action, and compact status label."),
            ("ProgressLine · NutritionRing", "Render accessible quantities against nutrient or activity targets."),
            ("WeightChart · Photo", "WeightChart draws a labelled trend of stored check-ins. Photo renders an owner-scoped server URL."),
            ("Intro", "Skippable native dialog. CSS draws the orbit, reveals the full lockup and fades to the landing screen. A 3,000 ms timer closes it."),
            ("Meter · Nutrition · Movement", "Dashboard helpers for target bars, the nutrition and macro panel, and a week of step logs and completed activity."),
        ], [150, WIDTH - 150]),
    ]


def express_routes():
    return heading("Developer guide 04 / Express", "Routes and server services",
                   "Every protected request resolves the member from the active cookie and server-side session. Admin routes additionally check the member’s role.") + [
        table([
            ("app.js · config.js · index.js", "Compose middleware and routers, load server-only settings, connect Mongoose and listen. GET /api/health reports connection readiness."),
            ("auth.js · /api/auth", "POST username-availability, register, login, logout, forgot-password and reset-password. GET session. Username checks are rate limited and registration enforces database uniqueness."),
            ("profile.js · /api/profile", "POST setup and save. Validates age, goals, kitchen equipment and daily targets. Relevant profile changes flag upcoming plans for review."),
            ("catalogue.js · /api/catalogue", "GET featured, recipes, products and ingredient-links. recipe-access.js assigns 100 Free titles. Other titles return previews to Free members. Unknown checkout costs stay visible."),
            ("planner.js · /api/planner", "All members can use choices and the entry routes. Weekly preview and apply require Pro. Saving checks the budget, stores and price snapshot."),
            ("shopping.js · /api/shopping", "POST refresh, item, custom, purchase, remove, pantry and pantry/remove. Rebuilds estimates, updates packages, records receipts and atomically changes stock."),
            ("records.js · /api/records", "POST update, food, food/remove, progress and report. Validates member changes, computes nutrition and exercise estimates, and updates check-in history."),
            ("photos.js · /api/photos", "POST an image, GET or DELETE by ID. Sharp validates format and dimensions, rotates, crops, resizes and writes metadata-free WebP. Owners retrieve their own files. New avatars live in MongoDB."),
            ("admin.js · /api/admin, /api/account", "GET aggregate counts and protected queues. POST account, product, product/hide, recipe and report moderation. DELETE /api/account removes the caller’s normal account."),
            ("ai.js · /api/ai · billing.js", "GET /api/ai reports capabilities. POST coach, food, food-photo and targets run the AI features. POST /api/billing/simulate records a practice Pro term."),
        ], [153, WIDTH - 153]),
        Spacer(1, 11),
        p("<b>Shared server services.</b> journal.js checks owner and revision. recipe-editions.js applies grocery substitutions. prices.js quotes packages and order weights. planning-service.js and planner-ai.js select eligible saved recipes under budget. http.js handles validation responses. seed.js creates classroom users and preserves existing edits.", "small"),
    ]


def data_model():
    layout = Table(
        [[p("React and browser cookie", "cell"), p("Express sessions and routes", "cell"), p("MongoDB and private files", "cell")],
         [p("Form or button sends a same-origin API request.", "compact"),
          p("Resolve user, validate input and check owner/role.", "compact"),
          p("Persist record, return updated user or catalogue projection.", "compact")]],
        colWidths=[WIDTH / 3] * 3, hAlign="LEFT")
    layout.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PALE), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("INNERGRID", (0, 0), (-1, -1), .5, LINE), ("BOX", (0, 0), (-1, -1), .5, LINE),
        ("LEFTPADDING", (0, 0), (-1, -1), 10), ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    return heading("Developer guide 05 / MongoDB", "Collections and relationships") + [layout, Spacer(1, 12),
        table([
            ("users and sessions", "User has unique normalized username/email, role, status and a scrypt hash. Each Session references User and has a unique digest and TTL. One-time reset digest and expiry live on User."),
            ("journals", "One Journal per owner. It embeds Profile, Goals, Progress, MealPlan, FoodLog, Activity, daily Steps, ShoppingList, Pantry, SavedMeals, favourites, notifications and histories."),
            ("recipes", "Unique recipeId, import payload, content version and review history. Plans retain snapshots. The server adds grocery editions, kitchen requirements and dish facts by stable ID."),
            ("products and stores", "Store names identify Carrefour and Monoprix. A Product preserves raw input, source coordinates and price history. Its separate retail observation carries an online source or flyer and validity details."),
            ("ingredientlinks", "Unique ingredient ID, unit and preparation key. Candidates reference Product source IDs. Reviewed retailer matches survive source reimports. Allergen verification is a separate field."),
            ("photofiles", "Private photo ID, owner and size. Avatars can include WebP bytes. Meal and progress photos use the private upload directory."),
            ("reports", "Owned reports link to a recipe ID. Admins see the issue and moderation status, without reading anyone’s private journal."),
            ("coachthreads and aiusages", "One bounded CoachThread per owner. AiUsage uses owner/day uniqueness for the quota and expires with a TTL."),
        ], [155, WIDTH - 155]), Spacer(1, 12),
        callout("Why embed the private journal?", "One revision-checked MongoDB write can save a receipt and its pantry batch together. Plan entries reference goal revisions and versioned recipes. Receipts, logs and previous versions keep their own snapshots."),
    ]


def import_and_budget():
    return heading("Developer guide 06 / Data", "Sources, rules and checkout") + [
        p("Imports and cross-check", "section"),
        p("database/scripts/import-catalogue.js imports the workbook ALL sheet by named headers. Source keys include store and row provenance plus an ordinal for duplicate identities. Raw prices and quantities remain distinct from normalized millimes and package bases."),
        p("The grocery PDF comparison extracted its existing text and reconciled 5,507 rows across all category sections. It found 99 Monoprix note differences. The cookbook comparison verified the same 191 IDs in the JSON and PDF."),
        table([
            ("5,235 Carrefour", "Site-price snapshots. The 624 Carrefour sold-by-weight rows with unknown units are kept and excluded from automatic pricing."),
            ("272 Monoprix", "Dated flyer prices. Non-card price, card price, discount, loyalty credit and reference are separate. A price enters a current quote only within a confirmed validity window."),
            ("300 pictured dishes", "191 source recipes and 109 additions. Everyone can browse all cards. Free includes 100 full recipes and Pro unlocks the other 200."),
            ("Ingredient links", "Reviewed retailer matches include package sizes, sale increments and validity dates. On 28 November 2026 all 300 dishes had a complete Carrefour quote. Cross-contact remains unverified."),
        ], [128, WIDTH - 128]),
        p("Whole-package example", "section"),
        commands("Need 600 g - use 200 g from pantry = 400 g remaining\nceil(400 / 500) = 1 pack\n1 × 6,250 millimes = 6.250 TND at checkout"),
        Spacer(1, 8),
        p("The quote deducts compatible stock by expiry and compares whole packs or advertised weight increments. With a 500 g order increment, 640 g of tomatoes requires ordering 1 kg. A new week archives previous estimates and receipts in Shopping history."),
        p("Nutrition and revisions", "section"),
        p("Generated meals respect portion guidance, dietary rules and the available appliances. A saved allergy blocks automatic choices while cross-contact evidence is missing. Only the selected days and meal types are replaced. The planner tries cheaper choices when needed and checks that checkout pricing still matches the preview when saving. Log snapshots preserve what was eaten."),
        p("Goal estimates use the Mifflin-St Jeor equation as a starting point. Logged steps stay separate from completed exercise estimates. " + source("Original resting-energy study", "https://pubmed.ncbi.nlm.nih.gov/2305711/"), "small"),
    ]


def operations():
    return heading("Developer guide 07 / Operations", "Run, verify and present") + [
        p("Run locally from the project root", "section"),
        commands("npm ci\n# Copy .env.example to .env and set a random SESSION_SECRET.\n# For the classroom accounts set SEED_DEMO and SEED_ADMIN.\nnpm run mongo:windows\nnpm run import:grocery -- private/sources/grocery_database.xlsx\nnpm run import:recipes -- private/sources/Wellora_Recipe_Catalogue_191.json\nnpm run import:recipes -- database/data/recipes/goal-collection.json\nnpm run import:recipes -- database/data/recipes/budget-and-premium.json\nnpm run import:recipes -- database/data/recipes/kitchen-collection.json\nnpm run import:links\nnpm run import:retail-prices -- database/data/retail-prices/monoprix-2026-11-19.json\nnpm run refresh:carrefour\nnpm run seed\nnpm run dev"),
        Spacer(1, 8),
        p("The README includes the 28 November Monoprix delivery snapshot and the full import commands. Run Wellora: refresh Carrefour prices in VS Code to check current listings. The dev app uses port 5173 and the Windows database uses port 27018. In Windows PowerShell, use npm.cmd.", "small"),
        p("Verification", "section"),
        commands("npm test           # Unit and deterministic calculation checks\nnpm run test:api   # Real MongoDB, isolation, uploads and local SMTP\nnpm run build      # Vite production bundle\nnpm run test:browser  # Browser-to-API flow on the running app"),
        Spacer(1, 8),
        p("Checks cover account setup, kitchen selection, Free and Pro access, the weekly budget, shopping, photos, logs and the three-second reveal. API tests exercise local SMTP and provider failures. The live coach was also tested with the configured providers."),
        p("Optional online services and the $0 requirement", "section"),
        p("Preset questions try Gemini, Groq and OpenRouter in order. Typed Pro chat needs an eligible private-text provider and consent. Meal photos use a separate Groq vision model or eligible OpenRouter route. The member reviews calories, macros and portion assumptions. Gemini and Groq require confirmed Free accounts. OpenRouter requests have zero price ceilings. Keys belong in the ignored server environment."),
        p("The project separates frontend, backend and database. Configure the ignored MONGODB_URI to use an Atlas Free cluster. Replace local disk uploads before any stateless deployment. Check eligibility and allowance behavior, and pause affected features when quotas run out to avoid charges. "
          + " · ".join([source("Vercel Hobby", "https://vercel.com/docs/plans/hobby"),
                        source("Atlas Free", "https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/"),
                        source("Supabase private buckets", "https://supabase.com/docs/guides/storage/buckets/fundamentals"),
                        source("Gemini terms", "https://ai.google.dev/gemini-api/terms")]), "small"),
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "output/pdf/Wellora_Project_and_Developer_Guide.pdf")
    parser.add_argument("--captures", type=Path, default=ROOT / ".wellora/qa")
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    document = SimpleDocTemplate(str(args.output), pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN,
                                 topMargin=70, bottomMargin=65, title="Wellora | Project overview and developer guide",
                                 author="Omar Hassen | SMU MedTech")
    pages = [project_overview(), demo_one(args.captures), demo_two(args.captures), *react_pages(),
             react_components(), express_routes(), data_model(), import_and_budget(), operations()]
    content = []
    for index, page in enumerate(pages):
        if index:
            content.append(PageBreak())
        content.extend(page)
    document.build(content, onFirstPage=frame, onLaterPages=frame)
    print(args.output)


if __name__ == "__main__":
    main()
