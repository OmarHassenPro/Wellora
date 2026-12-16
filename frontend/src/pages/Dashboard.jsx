import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Empty, Icon, WeightChart } from "../components/shared/UI";
import { LogRecipeDialog, RecipeDetails } from "../components/recipes/RecipeDetails";
import TodayTools from "../components/journal/TodayTools";
import MealSkipButton from "../components/planner/MealSkipButton";
import RecipeArtwork from "../components/recipes/RecipeArtwork";
import {
  addDays,
  currentStreak,
  isSafeRecipe,
  money,
  niceDate,
  recipeNutrition,
  round,
  sumNutrition,
  today,
} from "../lib/core";
import { shoppingEstimateStale, shoppingIsPast } from "../lib/shoppingPrices";
import "./dashboard.css";

// Use one display order for nutrient labels and meters.
// Each tuple links a nutrition field to its display label and theme color.
const macros = [
  ["protein", "Protein", "var(--journal-leaf)"],
  ["carbs", "Carbs", "var(--journal-gold)"],
  ["fat", "Fat", "var(--journal-clay)"],
];
// Define chronological order for slots within a day.
const slots = ["breakfast", "lunch", "dinner", "snack"];
function mealOrder(a, b) {
  // Break same-day ties by meal slot instead of alphabetical order.
  return (
    // ISO dates sort chronologically as strings. Equal dates fall through to the slot comparison.
    a.date.localeCompare(b.date) ||
    slots.indexOf(a.slot.toLowerCase()) - slots.indexOf(b.slot.toLowerCase())
  );
}
// Round before applying thousands separators.
const number = (value) => round(value).toLocaleString("en-GB");
// UTC noon avoids a midnight date shift in Tunis.
const weekday = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
  });

// Reuse the same ratio calculation across nutrient types.
function Meter({ value, target, color }) {
  // Cap the bar at full width even when intake exceeds the target.
  return (
    <div className="journal-track" aria-hidden="true">
      <span
        style={{
          // A missing or zero target would otherwise cause division by zero.
          width: `${Math.min(100, (value / (target || 1)) * 100)}%`,
          backgroundColor: color,
        }}
      />
    </div>
  );
}

function Nutrition({ total, target, date }) {
  // A negative balance represents intake above the target.
  const balance = round(target.calories - total.calories);
  // Cap the ring at 100% while preserving the actual balance.
  const percent = Math.min(
    100,
    (total.calories / (target.calories || 1)) * 100,
  );
  return (
    <section className="journal-card journal-nutrition">
      <header className="journal-card-head">
        <h2>Daily nutrition</h2>
        <Link className="journal-link" to="/food-log" state={{ date }}>
          Food log <Icon name="arrow" size={15} />
        </Link>
      </header>
      <div className="journal-nutrients">
        <div className="journal-ring">
          {/* With pathLength set to 100, the stroke length is the percentage eaten. */}
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className="journal-ring-track" cx="60" cy="60" r="50" />
            <circle
              className="journal-ring-fill"
              cx="60"
              cy="60"
              r="50"
              pathLength="100"
              strokeDasharray={`${percent} 100`}
              transform="rotate(-90 60 60)"
              style={{ opacity: percent ? 1 : 0 }}
            />
          </svg>
          <div>
            <Icon name="fire" size={19} />
            <strong>{number(total.calories)}</strong>
            <span>kcal eaten</span>
          </div>
        </div>
        <div className="journal-macros">
          {/* Use the same nutrient keys for intake and daily targets. */}
          {macros.map(([key, label, color]) => (
            <div key={key}>
              <div className="journal-macro-label">
                <span>{label}</span>
                <small>
                  <strong>{round(total[key])}</strong> / {target[key]} g
                </small>
              </div>
              <Meter value={total[key]} target={target[key]} color={color} />
              <small className="journal-remainder">
                {round(Math.abs(target[key] - total[key]))} g{" "}
                {total[key] > target[key] ? "over target" : "left"}
              </small>
            </div>
          ))}
        </div>
      </div>
      <div className="journal-nutrition-foot">
        <span>
          Daily target <strong>{number(target.calories)} kcal</strong>
        </span>
        <span>
          <strong>{number(Math.abs(balance))} kcal</strong>{" "}
          {/* The balance sign distinguishes excess from remaining energy. */}
          {balance >= 0 ? "remaining" : "over target"}
        </span>
      </div>
    </section>
  );
}

// Share the selected date with the nutrition panel.
function Movement({ user, date, days, selectDate }) {
  // The chart owns its metric, while Dashboard owns the date shared by both cards.
  const [metric, setMetric] = useState("steps");
  const showSteps = metric === "steps";
  // Each bar represents one day of steps or activity minutes.
  const values = days.map((day) =>
    showSteps
      // Step logs store a daily total, whereas activities can have several rows per day.
      ? user.stepLogs.find((row) => row.date === day)?.steps || 0
      : user.activities
          // Group activity sessions by the bar's calendar date.
          .filter((row) => row.date === day)
          // Sum every activity on the day into one chart bar.
          .reduce((sum, row) => sum + Number(row.minutes), 0),
  );
  // Keep the chart scale usable when the week has no recorded activity.
  const maximum = Math.max(1, ...values);
  // The bar order matches the date picker.
  const selected = values[days.indexOf(date)];
  const stepsLeft = user.profile.stepGoal - selected;
  // Keep detail totals tied to the selected bar.
  const activities = user.activities.filter((row) => row.date === date);
  // Sum recorded activity estimates for the selected day.
  // Convert calorie values to numbers before adding them.
  const calories = activities.reduce(
    (sum, row) => sum + Number(row.calories || 0),
    0,
  );
  return (
    <section className="journal-card journal-movement">
      <header className="journal-card-head">
        <h2>Movement</h2>
        <Link to="/activity" state={{ date }} className="journal-link">
          Tracker <Icon name="arrow" size={15} />
        </Link>
      </header>
      <div className="journal-switch" role="group" aria-label="Movement chart">
        {[
          ["steps", "Steps"],
          ["activity", "Activity"],
        ].map(([key, label]) => (
          <button
            // Keep each metric button stable across chart updates.
            key={key}
            aria-pressed={metric === key}
            // Switch the chart series without changing the selected day.
            onClick={() => setMetric(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="journal-movement-stats">
        <div>
          <strong>{number(selected)}</strong>
          <span>{showSteps ? "steps" : "active minutes"}</span>
        </div>
        <div className="journal-bars" aria-label="Last seven days">
          {days.map((day, i) => (
            <button
              key={day}
              // Expose the selected bar independently of visual highlighting.
              aria-pressed={day === date}
              aria-label={`${niceDate(day)}, ${values[i]} ${showSteps ? "steps" : "minutes"}`}
              title={`${niceDate(day)} · ${number(values[i])} ${showSteps ? "steps" : "min"}`}
              // This callback updates the parent, so clicking a bar also changes the food summary.
              onClick={() => selectDate(day)}
            >
              <span>
                {/* Scale bars against the busiest day, independently of the daily goal. */}
                <i style={{ height: `${(values[i] / maximum) * 100}%` }} />
              </span>
              <small>{weekday(day)[0]}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="journal-movement-foot">
        <Icon name={showSteps ? "steps" : "activity"} size={16} />
        {/* Switch the summary units along with the active chart series. */}
        {showSteps ? (
          <>
            <span>Goal · {number(user.profile.stepGoal)} steps</span>
            <strong>
              {stepsLeft > 0
                ? `${number(stepsLeft)} ${date === today() ? "left" : "short"}`
                : "Goal reached"}
            </strong>
          </>
        ) : (
          `${number(calories)} kcal estimated from logged activities`
        )}
      </div>
    </section>
  );
}

// Dashboard derives its cards from shared records without fetching again on each date click.
export default function Dashboard() {
  // Read shared account and catalogue data from AppContext.
  const { user, db } = useApp();
  // The food lookup is needed to check ingredients when opening a planned meal.
  const { foods } = db;
  const current = today();
  const [date, setDate] = useState(current);
  // A non-null selection opens the corresponding dialog and supplies its initial values.
  const [detail, setDetail] = useState(null);
  const [log, setLog] = useState(null);
  // Avoid reading personalized targets until setup exists.
  if (!user.profile)
    return (
      <div className="panel">
        <Empty
          title={`Welcome, ${user.firstName}`}
          text="Finish setup to see your targets, meal plan and weight trend here. You can already browse recipes and record food or steps."
          action={
            <div className="action-row">
              <Link className="btn-primary" to="/profile">
                Finish setup <Icon name="arrow" />
              </Link>
              <Link className="btn-soft" to="/recipes">
                Browse recipes
              </Link>
              <Link className="btn-soft" to="/food-log">
                Food log
              </Link>
            </div>
          }
        />
      </div>
    );
  // Use the same seven dates for the day selector and the activity chart.
  // Offsets run from six days ago through today, even across a month boundary.
  const days = Array.from({ length: 7 }, (_, i) => addDays(current, i - 6));
  // Use the selected day for nutrition totals.
  const logs = user.logs.filter((entry) => entry.date === date);
  // Extract the nested nutrition objects before summing calories and grams.
  const total = sumNutrition(logs.map((entry) => entry.nutrition));
  // Read the schedule separately from actual intake.
  const planned = user.plan
    .filter((entry) => entry.date === date)
    // Use the same ordering as the next-meal panel.
    .sort(mealOrder);
  // Match completed meals by planned entry ID, even when a recipe repeats.
  const loggedIds = new Set(user.logs.map((entry) => entry.planId));
  // Show the next unlogged, unskipped meal only when viewing today.
  const upcoming =
    date === current
      ? user.plan
          // Exclude completed entries before picking the earliest match.
          .filter(
            (entry) =>
              entry.date >= current &&
              !entry.skipped &&
              !loggedIds.has(entry.id),
          )
          // Sorting across dates lets tomorrow supply the next meal.
          .sort(mealOrder)[0]
      : null;
  // Prefer the saved recipe snapshot so catalogue edits leave planned meals intact.
  const nextRecipe =
    upcoming &&
    (upcoming.snapshot ||
      db.recipes.find((row) => row.id === upcoming.recipeId));
  // Block direct cooking for locked dishes, leftovers, or profiles with allergies.
  const canCookNext =
    nextRecipe &&
    !nextRecipe.locked &&
    !upcoming.leftoverFrom &&
    !user.profile.allergies.length;
  // The streak is measured up to the date being viewed, which may be in the past.
  const streak = currentStreak(user.logs, date);
  // Sort a copy so rendering leaves the shared check-ins in their original order.
  const progress = [...user.progress].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  // The last sorted check-in supplies the latest weight.
  const latest = progress.at(-1);
  // This summary follows the saved shopping list independently of the journal date.
  const shopping = user.shopping?.totals;
  // Distinguish an archived week from a current price change.
  const pastBasket = shoppingIsPast(user.shopping);
  // A basket may need repricing even within the current week.
  const staleBasket = shoppingEstimateStale(user.shopping);
  // Use the targets in effect on the selected day.
  const target =
    // Reverse a copy so the last edit wins ties between changes on the same day.
    [...(user.targetHistory || [])]
      .reverse()
      // The first later change stores the targets used on this date.
      .filter((revision) => revision.date > date && revision.before)
      .sort((a, b) => a.date.localeCompare(b.date))[0]?.before || user.targets;
  return (
    <div className="journal">
      <header className="journal-heading">
        <div>
          <span className="journal-dateline">
            <i />
            {niceDate(date, {
              weekday: "long",
              month: "long",
              year: "numeric",
            })}
          </span>
          <h1>
            {/* Historical views use a journal heading instead of today's greeting. */}
            {date === current ? (
              <>
                Today, <em>{user.firstName}.</em>
              </>
            ) : (
              <>
                Your <em>journal.</em>
              </>
            )}
          </h1>
        </div>
        <Link
          to="/food-log"
          // Open the food editor directly on the selected journal day.
          state={{ date, add: true }}
          className="btn-primary"
        >
          <Icon name="plus" size={16} /> Log food
        </Link>
      </header>
      <div
        className="journal-calendar"
        role="group"
        // Name the calendar controls separately from activity navigation.
        aria-label="Select a journal day"
      >
        {days.map((day) => (
          <button
            key={day}
            // Announce the full day behind the abbreviated date.
            aria-label={niceDate(day, { weekday: "long", year: "numeric" })}
            aria-pressed={day === date}
            // Mark today even while another date is selected.
            aria-current={day === current ? "date" : undefined}
            // Updating this one state value recalculates the selected day's cards together.
            onClick={() => setDate(day)}
          >
            <span>{day === current ? "Today" : weekday(day)}</span>
            <strong>{Number(day.slice(-2))}</strong>
          </button>
        ))}
      </div>
      {date === current && (
        <section className="journal-upcoming" aria-label="Next planned meal">
          {/* Avoid loading artwork when the scheduled dish cannot be resolved. */}
          {nextRecipe && (
            <div className="journal-upcoming-art">
              <RecipeArtwork recipe={nextRecipe} />
            </div>
          )}
          <div className="journal-upcoming-head">
            <small>
              <Icon name="food" size={15} />
              Up next
              {upcoming &&
                " · " +
                  (upcoming.date === current
                    ? "Today"
                    : niceDate(upcoming.date)) +
                  " · " +
                  upcoming.slot}
            </small>
            {/* A future meal may belong to a different planner week. */}
            {upcoming && (
              <Link
                className="journal-link"
                to="/planner"
                // Carry the meal date through router state without altering the URL.
                state={{ date: upcoming.date }}
              >
                Meal planner <Icon name="arrow" size={15} />
              </Link>
            )}
          </div>
          <div className="journal-upcoming-copy">
            <h2>
              {nextRecipe?.name ||
                (upcoming
                  ? "View your scheduled meal"
                  : "What’s on the menu next?")}
            </h2>
            {/* Hide detailed meal facts for inaccessible recipes. */}
            {nextRecipe && !nextRecipe.locked ? (
              <p className="journal-meal-facts">
                <span>
                  <Icon name="clock" size={15} />
                  {upcoming.leftoverFrom ? "Leftovers" : nextRecipe.time + " min"}
                </span>
                <span>
                  <Icon name="users" size={15} />
                  {upcoming.servings} serving{upcoming.servings === 1 ? "" : "s"}
                </span>
                <span>
                  <Icon name="fire" size={15} />
                  {round(
                    recipeNutrition(nextRecipe, foods, upcoming.servings)
                      .calories,
                  )}{" "}
                  kcal
                </span>
              </p>
            ) : (
              <p>
                {upcoming
                  ? "Open the planner for meal details."
                  : "Plan a meal and it will appear here when it’s next."}
              </p>
            )}
          </div>
          <div className="journal-meal-actions">
            {/* Keep recipe viewing available even when cooking is restricted. */}
            {nextRecipe && (
              <button
                className="btn-primary"
                onClick={() =>
                  // Pass the entry along so cooking retains its planned portions.
                  setDetail({
                    recipe: nextRecipe,
                    entry: upcoming,
                    cooking: canCookNext,
                  })
                }
              >
                {canCookNext ? "Start cooking" : "View recipe"}{" "}
                <Icon name="arrow" size={15} />
              </button>
            )}
            {/* Direct logging requires a safe, unlocked meal scheduled for today. */}
            {nextRecipe &&
              !nextRecipe.locked &&
              upcoming.date === current &&
              isSafeRecipe(nextRecipe, foods, user.profile.allergies) && (
                <button
                  className="btn-soft"
                  // Open the log with the next meal's plan reference.
                  onClick={() =>
                    setLog({
                      recipe: nextRecipe,
                      entry: upcoming,
                      // Initialize the log with the planned serving count.
                      servings: upcoming.servings,
                    })
                  }
                >
                  <Icon name="plus" size={16} /> Log this meal
                </button>
              )}
            {upcoming && <MealSkipButton entry={upcoming} />}
            {!upcoming && (
              <Link className="btn-primary" to="/planner" state={{ date }}>
                Meal planner <Icon name="arrow" size={15} />
              </Link>
            )}
          </div>
        </section>
      )}
      <div className="journal-grid">
        {/* Both cards read the same date, but only Movement needs a callback to change it. */}
        <Nutrition total={total} target={target} date={date} />
        <Movement user={user} date={date} days={days} selectDate={setDate} />
        <section className="journal-card journal-meals">
          <header className="journal-card-head">
            <div>
              <h2>On the menu</h2>
              {/* Avoid a completion ratio when there are no planned slots. */}
              {planned.length > 0 && (
                <small className="muted">
                  {planned.filter((entry) => loggedIds.has(entry.id)).length} of{" "}
                  {planned.length} meals logged
                </small>
              )}
            </div>
            <Link className="journal-link" to="/planner" state={{ date }}>
              Meal planner <Icon name="arrow" size={15} />
            </Link>
          </header>
          {planned.length ? (
            planned.map((entry) => {
              // Resolve older entries that only carry a recipe ID.
              const recipe =
                entry.snapshot ||
                db.recipes.find((r) => r.id === entry.recipeId);
              // Keep the rest of the day visible if one recipe is missing.
              if (!recipe)
                return (
                  <p className="journal-empty" key={entry.id}>
                    {entry.slot} recipe unavailable.
                  </p>
                );
              // Match the planned slot so repeated dishes log independently.
              // Recheck the saved dish against current allergies because the profile may have changed.
              const logged = logs.some((item) => item.planId === entry.id);
              const safe = isSafeRecipe(recipe, foods, user.profile.allergies);
              return (
                <div className="journal-meal" key={entry.id}>
                  <button
                    className="journal-recipe"
                    // Pass both the recipe and its scheduled occurrence.
                    onClick={() => setDetail({ recipe, entry })}
                  >
                    <span
                      className={`journal-food-icon emoji-${entry.slot.toLowerCase()}`}
                      aria-hidden="true"
                    >
                      <RecipeArtwork recipe={recipe} />
                    </span>
                    <span>
                      <small>{entry.slot}</small>
                      <strong>{recipe.name}</strong>
                      <span>
                        {round(
                          recipeNutrition(recipe, foods, entry.servings)
                            .calories,
                        )}{" "}
                        kcal · {recipe.time} min
                      </span>
                    </span>
                  </button>
                  {entry.skipped ? (
                    <div className="action-row">
                      <span className="journal-logged">Skipped</span>
                      <MealSkipButton entry={entry} />
                    </div>
                  ) : logged ? (
                    <span className="journal-logged">
                      <Icon name="check" size={14} /> Logged
                    </span>
                  ) : (
                    <button
                      className="journal-add"
                      // Gate this shortcut using the member's current allergy checks.
                      disabled={!safe}
                      aria-label={`Log ${recipe.name}`}
                      title={safe ? "Log meal" : "Allergy conflict"}
                      // Carry the entry through to prevent duplicate meal tracking.
                      onClick={() => setLog({ recipe, entry })}
                    >
                      <Icon name="plus" size={17} />
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <div className="journal-empty">
              <Icon name="book" />
              <p>No meals planned for this day.</p>
              <Link to="/planner" state={{ date }} className="journal-link">
                Plan a meal <Icon name="arrow" size={15} />
              </Link>
            </div>
          )}
          {/* Only surface streak feedback after at least one qualifying day. */}
          {streak > 0 && (
            <div className="journal-streak">
              <Icon name="fire" size={16} /> {streak}-day food log streak
            </div>
          )}
        </section>
        <div className="journal-side">
          <section className="journal-card journal-weight">
            <header className="journal-card-head">
              <h2>Weight trend</h2>
              <Link className="journal-link" to="/progress">
                Progress <Icon name="arrow" size={15} />
              </Link>
            </header>
            {latest ? (
              <>
                <div className="journal-weight-reading">
                  <strong>
                    {Number(latest.weight).toFixed(1)} <small>kg</small>
                  </strong>
                  <span>Latest check-in · {niceDate(latest.date)}</span>
                </div>
                <WeightChart entries={progress} compact />
              </>
            ) : (
              <p className="journal-empty">
                Add a check-in to start your weight trend.
              </p>
            )}
          </section>
          <section className="journal-card journal-basket">
            <header className="journal-card-head">
              <h2>Grocery basket</h2>
              <Link to="/shopping" className="journal-link">
                List <Icon name="arrow" size={15} />
              </Link>
            </header>
            {/* Past baskets need a new list while stale prices need a refresh. */}
            {shopping && (pastBasket || staleBasket) ? (
              <p className="journal-empty">
                {pastBasket
                  ? "Start this week’s shopping list."
                  : "Refresh your shopping list to see the latest estimate."}
              </p>
            ) : shopping ? (
              <>
                <div className="journal-basket-value">
                  <strong>{money(shopping.estimated)}</strong>
                  <span>
                    {/* A partial estimate excludes items with missing prices. */}
                    {shopping.total === null
                      ? "known costs only"
                      : "remaining estimate"}
                  </span>
                </div>
                {/* The bar compares the estimated basket cost with the budget, not the number of items bought. */}
                <Meter
                  value={shopping.estimated}
                  target={user.shopping.budget}
                  color="var(--journal-gold)"
                />
                <small>
                  Week of {niceDate(user.shopping.week)} ·{" "}
                  {money(user.shopping.budget)} budget ·{" "}
                  {user.shopping.items.filter((item) => item.purchased).length}{" "}
                  checked off
                </small>
              </>
            ) : (
              <p className="journal-empty">
                Create a shopping list to track your weekly spending.
              </p>
            )}
          </section>
        </div>
        <TodayTools user={user} date={date} />
      </div>
      {detail && (
        <RecipeDetails
          initialServings={detail.entry?.servings}
          recipe={detail.recipe}
          startCooking={detail.cooking}
          // Only pass an actionable plan entry when this serving is still available to cook.
          planEntry={
            detail.entry?.date >= current &&
            !detail.entry.skipped &&
            !detail.entry.leftoverFrom &&
            !logs.some((item) => item.planId === detail.entry.id)
              ? detail.entry
              : null
          }
          onHide={() => setDetail(null)}
          // An undefined callback removes the logging action while leaving the details readable.
          onLog={
            detail.entry.skipped ||
            detail.entry.date > current ||
            !isSafeRecipe(detail.recipe, foods, user.profile.allergies) ||
            logs.some((item) => item.planId === detail.entry.id)
              ? undefined
              : (_recipe, servings) => {
                  setLog({ ...detail, servings });
                  // Hand off to the log without stacking two dialogs.
                  setDetail(null);
                }
          }
        />
      )}
      {/* Logging can start directly from a card or carry adjusted servings from the recipe dialog. */}
      {log && (
        <LogRecipeDialog
          recipe={log.recipe}
          entry={log.entry}
          initialServings={log.servings}
          onHide={() => setLog(null)}
        />
      )}
    </div>
  );
}
