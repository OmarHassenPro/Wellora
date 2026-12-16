import { useEffect, useRef, useState } from "react";
import { Dialog, Field, Icon, WorkingStatus } from "../shared/UI";
import RecipeArtwork from "../recipes/RecipeArtwork";
import RecipeFlag from "../recipes/RecipeFlag";
import { RecipeDetails } from "../recipes/RecipeDetails";
import {
  addDays,
  money,
  niceDate,
  recipeNutrition,
  sumNutrition,
} from "../../lib/core";
import "./week-plan-preview.css";

// Reuse the short formatter across all seven navigation labels.
const shortDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  timeZone: "UTC",
});
// Keep weekday labels consistent across the preview.
const weekday = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  timeZone: "UTC",
});
// Order each day by meal slot rather than insertion time.
const mealOrder = ["Breakfast", "Lunch", "Dinner", "Snack"];
// Use noon UTC to avoid day-label shifts around midnight.
const dateOf = (date) => new Date(`${date}T12:00:00Z`);
const format = (value) =>
  new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(value);

// Use the preview's meal snapshot while the proposed week is still unsaved.
function MealCard({
  meal,
  food,
  editable,
  busy,
  pantry,
  onOpen,
  onSwap,
  onServings,
}) {
  const [servings, setServings] = useState(String(meal.servings));
  // Render the exact dish included in the quote.
  const recipe = meal.snapshot;
  // Base the card totals on the quoted portion.
  const nutrition = recipeNutrition(recipe, food, meal.servings);
  return (
    <article className="week-preview-meal">
      <button
        className="week-preview-image"
        type="button"
        onClick={() => onOpen(meal)}
        // Name each image action after the quoted dish.
        aria-label={`View ${recipe.name}`}
      >
        <RecipeArtwork recipe={recipe} />
        <span className="week-preview-image-slot">{meal.slot}</span>
        <RecipeFlag recipe={recipe} className="recipe-image-flag" />
      </button>
      <div className="week-preview-meal-copy">
        <p className="week-preview-origin">
          {recipe.origin || "Recipe"} · {recipe.time ?? recipe.minutes} min
        </p>
        <h4>
          <button type="button" onClick={() => onOpen(meal)}>
            {recipe.name}
          </button>
        </h4>
        <p>
          {format(meal.servings)} {meal.servings === 1 ? "serving" : "servings"}{" "}
          · {format(nutrition.calories)} kcal · {format(nutrition.protein)} g
          protein
        </p>
        {pantry?.length > 0 && (
          <p className="week-preview-pantry">
            <Icon name="leaf" size={15} /> Pantry · {pantry.join(", ")}
          </p>
        )}
        <details className="week-preview-meal-actions">
          <summary>Meal options</summary>
          <div className="action-row">
            <button
              className="btn-soft"
              type="button"
              onClick={() => onOpen(meal, true)}
            >
              Start cooking
            </button>
            {editable && (
              <button
                className="btn-soft"
                type="button"
                // Lock swaps while a previous change is being priced.
                disabled={busy}
                aria-label={`Replace ${meal.slot.toLowerCase()} on ${niceDate(meal.date)}`}
                onClick={() => onSwap(meal)}
              >
                Swap meal
              </button>
            )}
          </div>
          {editable && (
            <form
              className="week-preview-servings"
              onSubmit={(event) => {
                event.preventDefault();
                onServings(meal, Number(servings));
              }}
            >
              <Field
                name={`servings-${meal.date}-${meal.slot}`}
                label="Servings"
                type="number"
                min=".1"
                max="30"
                step="any"
                // Retain intermediate text while editing portions.
                value={servings}
                required
                onChange={(event) => setServings(event.target.value)}
              />
              <button
                className="btn-soft"
                type="submit"
                // Skip recalculation for numerically identical portions.
                disabled={busy || Number(servings) === meal.servings}
              >
                Update
              </button>
            </form>
          )}
        </details>
      </div>
    </article>
  );
}

export default function WeekPlanPreview({
  preview,
  user,
  foods,
  recipes,
  busy,
  error,
  onClose,
  onSave,
  onRefresh,
  onSwap,
  onServings,
}) {
  // Anchor the dates to the quoted week even across month boundaries.
  const week = preview.input.week;
  // Build seven calendar positions even when the proposed plan leaves some empty.
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const [activeDay, setActiveDay] = useState(week);
  const [detail, setDetail] = useState(null);
  // Index section elements without triggering a render for each ref.
  const sections = useRef(new Map());
  const [nav, setNav] = useState(null);
  const returnToDay = useRef(null);
  // Exclude empty meal slots from the weekly statistics.
  const activeMeals = preview.entries.filter(({ snapshot }) => snapshot);
  // Keep a group for each calendar day so tab positions remain stable.
  const groups = days.map((date) =>
    activeMeals
      // Group entries by calendar date before ordering slots.
      .filter((meal) => meal.date === date)
      .sort((a, b) => mealOrder.indexOf(a.slot) - mealOrder.indexOf(b.slot)),
  );
  // Repeated servings of one recipe count as a single dish.
  const uniqueRecipes = new Set(activeMeals.map((meal) => meal.recipeId)).size;
  // Exclude missing origins from the cuisine count.
  const cuisines = new Set(
    activeMeals.map((meal) => meal.snapshot.origin).filter(Boolean),
  ).size;
  // Exclude empty days from the nutrition denominator.
  const daysPlanned = groups.filter((meals) => meals.length).length;
  // Aggregate meal totals before dividing across diners.
  const nutrition = sumNutrition(
    activeMeals.map((meal) =>
      recipeNutrition(meal.snapshot, foods, meal.servings),
    ),
  );
  // Average nutrition across diners and days with planned meals.
  const dinerDays = Math.max(1, daysPlanned * (preview.input.people || 1));
  // Read the budget and totals from the same server quote.
  const { budget, totals } = preview.quote;
  // Enable confirmation only for a current, fully priced plan within budget.
  const canSave =
    !busy &&
    !preview.outdated &&
    totals.total !== null &&
    totals.total <= budget;

  useEffect(() => {
    // Observe the scrolling modal rather than the page behind it.
    const body = nav?.closest(".modal-body");
    if (!body) return;
    // Synchronize the active day while the user scrolls manually.
    function getDay() {
      // Use the area below the sticky navigation to identify the active day.
      const boundary = nav.getBoundingClientRect().bottom + 34;
      let current = week;
      // The last heading above the boundary determines the active tab.
      for (const [date, section] of sections.current)
        // Compare viewport coordinates to identify which day is currently in view.
        if (section.getBoundingClientRect().top <= boundary) current = date;
      setActiveDay(current);
    }
    body.addEventListener("scroll", getDay, { passive: true });
    // Detach the old listener when the preview changes weeks.
    return () => body.removeEventListener("scroll", getDay);
  }, [nav, week]);

  // Use the same jump logic for navigation and scroll restoration.
  function jump(date, smooth = true) {
    const body = nav?.closest(".modal-body");
    // Look up the live element because meal edits can remount sections.
    const section = sections.current.get(date);
    // Wait until all scroll coordinates are available.
    if (!body || !section || !nav) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    body.scrollTo({
      top:
        // Convert viewport coordinates to a scroll offset inside the dialog.
        body.scrollTop +
        section.getBoundingClientRect().top -
        body.getBoundingClientRect().top -
        nav.offsetHeight -
        12,
      // Restore position instantly even when animated jumps are enabled.
      behavior: smooth && !reduced ? "smooth" : "instant",
    });
    setActiveDay(date);
  }

  // Resume navigation only after the detail overlay closes.
  useEffect(() => {
    if (nav && returnToDay.current && !detail) {
      jump(returnToDay.current, false);
      // Consume the saved day once so later renders keep the scroll position.
      returnToDay.current = null;
    }
  }, [nav, detail]);

  // Share the detail dialog between preview and direct cooking.
  function openRecipe(meal, cook = false) {
    // Remember where to return when the recipe dialog closes.
    returnToDay.current = meal.date;
    const current = recipes.find((recipe) => recipe.id === meal.recipeId);
    // Carry the quoted meal into the nested view.
    setDetail({
      ...meal,
      // Apply current access rules to the saved recipe snapshot.
      snapshot: { ...meal.snapshot, locked: current?.locked },
      cook,
    });
  }

  return (
    <>
      <Dialog
        show={!detail}
        onHide={() => !busy && onClose()}
        title="Your weekly menu"
        wide
        scrollable
        className="week-preview"
      >
        <header className="week-preview-overview">
          <div className="week-preview-intro">
            <p className="eyebrow">
              {niceDate(week)} –{" "}
              {niceDate(addDays(week, 6), { year: "numeric" })}
            </p>
            <h3>
              {user.firstName ? `${user.firstName}’s week` : "Your week"} at a
              glance
            </h3>
            <p>
              {activeMeals.length} meals · {uniqueRecipes} different recipes
              {cuisines > 0 &&
                ` · ${cuisines} ${cuisines === 1 ? "origin" : "origins"}`}
            </p>
          </div>
          <dl className="week-preview-totals">
            <div>
              <dt>Estimated weekly checkout</dt>
              <dd>
                {totals.total === null
                  ? "Estimate incomplete"
                  : money(totals.total)}
              </dd>
              <small>Weekly budget {money(budget)}</small>
            </div>
            <div>
              <dt>Pantry savings</dt>
              <dd>
                {preview.pantrySavings == null
                  ? "—"
                  : money(preview.pantrySavings)}
              </dd>
              <small>Estimated packages you can skip</small>
            </div>
          </dl>
          <div className="week-preview-nutrition">
            <strong>Daily average per person</strong>
            <span>{format(nutrition.calories / dinerDays)} kcal</span>
            <span>{format(nutrition.protein / dinerDays)} g protein</span>
            <span>{format(nutrition.carbs / dinerDays)} g carbs</span>
            <span>{format(nutrition.fat / dinerDays)} g fat</span>
          </div>
        </header>

        <nav
          className="week-preview-days"
          ref={setNav}
          aria-label="Jump to day"
        >
          {days.map((date) => (
            <button
              // Key days by date so meal replacements preserve navigation.
              key={date}
              type="button"
              aria-pressed={activeDay === date}
              aria-label={`Jump to ${weekday.format(dateOf(date))}`}
              // Scroll within the preview instead of changing routes.
              onClick={() => jump(date)}
            >
              <span>{shortDay.format(dateOf(date))}</span>
              <strong>{Number(date.slice(-2))}</strong>
            </button>
          ))}
        </nav>
        <div className="week-preview-sections" aria-busy={busy}>
          {days.map((date, index) => (
            <section
              key={date}
              ref={(node) => {
                // Register mounted day elements for direct navigation.
                if (node) sections.current.set(date, node);
                else sections.current.delete(date);
              }}
              aria-labelledby={`week-preview-day-${date}`}
            >
              <div className="week-preview-day-heading">
                <h3 id={`week-preview-day-${date}`}>
                  {weekday.format(dateOf(date))}
                </h3>
                <time dateTime={date}>{niceDate(date)}</time>
              </div>
              {groups[index].length ? (
                <div className="week-preview-meals">
                  {groups[index].map((meal) => (
                    <MealCard
                      key={`${meal.date}/${meal.slot}/${meal.recipeId}/${meal.servings}`}
                      meal={meal}
                      food={foods}
                      pantry={preview.pantryByMeal?.[meal.id]}
                      editable={preview.picks.some(
                        (pick) => pick.date === date && pick.slot === meal.slot,
                      )}
                      busy={busy}
                      onOpen={openRecipe}
                      onSwap={onSwap}
                      onServings={onServings}
                    />
                  ))}
                </div>
              ) : (
                <p className="muted">No meals planned for this day.</p>
              )}
            </section>
          ))}
        </div>
        <footer className="week-preview-footer">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {busy && (
            <WorkingStatus>Rechecking your weekly basket…</WorkingStatus>
          )}
          {totals.total === null && (
            <p className="form-hint">
              A complete basket estimate is needed before saving.
            </p>
          )}
          <div className="week-preview-footer-actions">
            <button
              className="btn-soft"
              type="button"
              // Request a replacement draft without confirming this one.
              onClick={onRefresh}
              disabled={busy}
            >
              Refresh meals
            </button>
            <button
              className="btn-primary"
              type="button"
              // Apply the same budget and freshness checks to confirmation.
              disabled={!canSave}
              onClick={onSave}
            >
              Save plan and shopping list <Icon name="arrow" size={17} />
            </button>
          </div>
        </footer>
      </Dialog>
      {detail && (
        <RecipeDetails
          recipe={detail.snapshot}
          initialServings={detail.servings}
          startCooking={detail.cook}
          onHide={() => setDetail(null)}
        />
      )}
    </>
  );
}
