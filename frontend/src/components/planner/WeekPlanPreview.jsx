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

const shortDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  timeZone: "UTC",
});
const weekday = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  timeZone: "UTC",
});
const mealOrder = ["Breakfast", "Lunch", "Dinner", "Snack"];
const dateOf = (date) => new Date(`${date}T12:00:00Z`);
const format = (value) =>
  new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(value);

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
  const recipe = meal.snapshot;
  const nutrition = recipeNutrition(recipe, food, meal.servings);
  return (
    <article className="week-preview-meal">
      <button
        className="week-preview-image"
        type="button"
        onClick={() => onOpen(meal)}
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
                value={servings}
                required
                onChange={(event) => setServings(event.target.value)}
              />
              <button
                className="btn-soft"
                type="submit"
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
  const week = preview.input.week;
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const [activeDay, setActiveDay] = useState(week);
  const [detail, setDetail] = useState(null);
  const sections = useRef(new Map());
  const [nav, setNav] = useState(null);
  const returnToDay = useRef(null);
  // Exclude empty meal slots from the weekly statistics.
  const activeMeals = preview.entries.filter(({ snapshot }) => snapshot);
  const groups = days.map((date) =>
    activeMeals
      .filter((meal) => meal.date === date)
      .sort((a, b) => mealOrder.indexOf(a.slot) - mealOrder.indexOf(b.slot)),
  );
  // Repeated servings of one recipe count as a single dish.
  const uniqueRecipes = new Set(activeMeals.map((meal) => meal.recipeId)).size;
  const cuisines = new Set(
    activeMeals.map((meal) => meal.snapshot.origin).filter(Boolean),
  ).size;
  const daysPlanned = groups.filter((meals) => meals.length).length;
  const nutrition = sumNutrition(
    activeMeals.map((meal) =>
      recipeNutrition(meal.snapshot, foods, meal.servings),
    ),
  );
  // Average nutrition across diners and days with planned meals.
  const dinerDays = Math.max(1, daysPlanned * (preview.input.people || 1));
  const { budget, totals } = preview.quote;
  const canSave =
    !busy &&
    !preview.outdated &&
    totals.total !== null &&
    totals.total <= budget;

  useEffect(() => {
    const body = nav?.closest(".modal-body");
    if (!body) return;
    function getDay() {
      const boundary = nav.getBoundingClientRect().bottom + 34;
      let current = week;
      for (const [date, section] of sections.current)
        if (section.getBoundingClientRect().top <= boundary) current = date;
      setActiveDay(current);
    }
    body.addEventListener("scroll", getDay, { passive: true });
    return () => body.removeEventListener("scroll", getDay);
  }, [nav, week]);

  function jump(date, smooth = true) {
    const body = nav?.closest(".modal-body");
    const section = sections.current.get(date);
    if (!body || !section || !nav) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    body.scrollTo({
      top:
        body.scrollTop +
        section.getBoundingClientRect().top -
        body.getBoundingClientRect().top -
        nav.offsetHeight -
        12,
      behavior: smooth && !reduced ? "smooth" : "instant",
    });
    setActiveDay(date);
  }

  useEffect(() => {
    if (nav && returnToDay.current && !detail) {
      jump(returnToDay.current, false);
      returnToDay.current = null;
    }
  }, [nav, detail]);

  function openRecipe(meal, cook = false) {
    returnToDay.current = meal.date;
    const current = recipes.find((recipe) => recipe.id === meal.recipeId);
    setDetail({
      ...meal,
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
              key={date}
              type="button"
              aria-pressed={activeDay === date}
              aria-label={`Jump to ${weekday.format(dateOf(date))}`}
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
              onClick={onRefresh}
              disabled={busy}
            >
              Refresh meals
            </button>
            <button
              className="btn-primary"
              type="button"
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
