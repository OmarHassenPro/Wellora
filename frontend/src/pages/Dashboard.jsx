import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Empty, Icon, WeightChart } from "../components/UI";
import { LogRecipeDialog, RecipeDetails } from "../components/RecipeDetails";
import TodayTools from "../components/TodayTools";
import RecipeArtwork from "../components/RecipeArtwork";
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
import "../dashboard.css";

const macros = [
  ["protein", "Protein", "var(--journal-leaf)"],
  ["carbs", "Carbs", "var(--journal-gold)"],
  ["fat", "Fat", "var(--journal-clay)"],
];
const number = (value) => round(value).toLocaleString("en-GB");
const weekday = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
  });

function Meter({ value, target, color }) {
  return (
    <div className="journal-track" aria-hidden="true">
      <span
        style={{
          width: `${Math.min(100, (value / (target || 1)) * 100)}%`,
          backgroundColor: color,
        }}
      />
    </div>
  );
}

function Nutrition({ total, target, date }) {
  const balance = round(target.calories - total.calories);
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
          {balance >= 0 ? "remaining" : "over target"}
        </span>
      </div>
    </section>
  );
}

function Movement({ user, date, days, selectDate }) {
  const [metric, setMetric] = useState("steps");
  const showSteps = metric === "steps";
  const values = days.map((day) =>
    showSteps
      ? user.stepLogs.find((row) => row.date === day)?.steps || 0
      : user.activities
          .filter((row) => row.date === day)
          .reduce((sum, row) => sum + Number(row.minutes), 0),
  );
  const maximum = Math.max(1, ...values);
  const activities = user.activities.filter((row) => row.date === date);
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
            key={key}
            aria-pressed={metric === key}
            onClick={() => setMetric(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="journal-movement-stats">
        <div>
          <strong>{number(values[days.indexOf(date)])}</strong>
          <span>{showSteps ? "steps" : "active minutes"}</span>
        </div>
        <div className="journal-bars" aria-label="Last seven days">
          {days.map((day, i) => (
            <button
              key={day}
              aria-pressed={day === date}
              aria-label={`${niceDate(day)}, ${values[i]} ${showSteps ? "steps" : "minutes"}`}
              title={`${niceDate(day)} · ${number(values[i])} ${showSteps ? "steps" : "min"}`}
              onClick={() => selectDate(day)}
            >
              <span>
                <i style={{ height: `${(values[i] / maximum) * 100}%` }} />
              </span>
              <small>{weekday(day)[0]}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="journal-movement-foot">
        <Icon name={showSteps ? "steps" : "activity"} size={16} />
        {showSteps
          ? `Daily goal · ${number(user.profile.stepGoal)} steps`
          : `${number(calories)} kcal estimated from logged activities`}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { user, db } = useApp();
  const { foods } = db;
  const current = today();
  const [date, setDate] = useState(current);
  const [detail, setDetail] = useState(null);
  const [log, setLog] = useState(null);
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
  const days = Array.from({ length: 7 }, (_, i) => addDays(current, i - 6));
  const logs = user.logs.filter((entry) => entry.date === date);
  const total = sumNutrition(logs.map((entry) => entry.nutrition));
  const planned = user.plan.filter((entry) => entry.date === date);
  const nextCook =
    date === current && !user.profile.allergies.length
      ? planned.find(
          (entry) =>
            !entry.leftoverFrom &&
            entry.snapshot &&
            !logs.some((log) => log.planId === entry.id),
        )
      : null;
  const streak = currentStreak(user.logs, date);
  const progress = [...user.progress].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const latest = progress.at(-1);
  const shopping = user.shopping?.totals;
  const pastBasket = shoppingIsPast(user.shopping);
  const staleBasket = shoppingEstimateStale(user.shopping);
  const target =
    [...(user.targetHistory || [])]
      .reverse()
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
          state={{ date, add: true }}
          className="btn-primary"
        >
          <Icon name="plus" size={16} /> Log food
        </Link>
      </header>
      <div
        className="journal-calendar"
        role="group"
        aria-label="Select a journal day"
      >
        {days.map((day) => (
          <button
            key={day}
            aria-label={niceDate(day, { weekday: "long", year: "numeric" })}
            aria-pressed={day === date}
            onClick={() => setDate(day)}
          >
            <span>{day === current ? "Today" : weekday(day)}</span>
            <strong>{Number(day.slice(-2))}</strong>
          </button>
        ))}
      </div>
      <div className="journal-grid">
        <Nutrition total={total} target={target} date={date} />
        <Movement user={user} date={date} days={days} selectDate={setDate} />
        <TodayTools user={user} date={date} />
        <section className="journal-card journal-meals">
          <header className="journal-card-head">
            <h2>On the menu</h2>
            <Link className="journal-link" to="/planner" state={{ date }}>
              Meal planner <Icon name="arrow" size={15} />
            </Link>
          </header>
          {nextCook && (
            <div className="journal-next-cook">
              <div>
                <small>Next to cook</small>
                <strong>{nextCook.snapshot.name}</strong>
              </div>
              <button
                className="btn-soft"
                type="button"
                onClick={() =>
                  setDetail({
                    recipe: nextCook.snapshot,
                    entry: nextCook,
                    cooking: true,
                  })
                }
              >
                Start cooking <Icon name="arrow" size={16} />
              </button>
            </div>
          )}
          {planned.length ? (
            planned.map((entry) => {
              const recipe =
                entry.snapshot ||
                db.recipes.find((r) => r.id === entry.recipeId);
              if (!recipe)
                return (
                  <p className="journal-empty" key={entry.id}>
                    {entry.slot} recipe unavailable.
                  </p>
                );
              const logged = logs.some((item) => item.planId === entry.id);
              const safe = isSafeRecipe(recipe, foods, user.profile.allergies);
              return (
                <div className="journal-meal" key={entry.id}>
                  <button
                    className="journal-recipe"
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
                  {logged ? (
                    <span className="journal-logged">
                      <Icon name="check" size={14} /> Logged
                    </span>
                  ) : (
                    <button
                      className="journal-add"
                      disabled={!safe}
                      aria-label={`Log ${recipe.name}`}
                      title={safe ? "Log meal" : "Allergy conflict"}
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
                    {shopping.total === null
                      ? "known costs only"
                      : "remaining estimate"}
                  </span>
                </div>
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
      </div>
      {detail && (
        <RecipeDetails
          initialServings={detail.entry?.servings}
          recipe={detail.recipe}
          startCooking={detail.cooking}
          planEntry={
            detail.entry?.date >= current &&
            !detail.entry.leftoverFrom &&
            !logs.some((item) => item.planId === detail.entry.id)
              ? detail.entry
              : null
          }
          onHide={() => setDetail(null)}
          onLog={
            logs.some((item) => item.planId === detail.entry.id)
              ? undefined
              : (_recipe, servings) => {
                  setLog({ ...detail, servings });
                  setDetail(null);
                }
          }
        />
      )}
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
