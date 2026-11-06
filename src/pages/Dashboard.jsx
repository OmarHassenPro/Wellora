import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  Icon,
  PageHeading,
  NutritionRing,
  ProgressLine,
  WeightChart,
  Pill,
  Empty,
} from "../components/UI";
import {
  today,
  niceDate,
  sumNutrition,
  round,
  recipeNutrition,
  shoppingTotals,
  money,
  currentStreak,
  activityCalories,
  stepDistance,
} from "../lib/core";
import { foods } from "../data/catalog";
export default function Dashboard() {
  const { user, db } = useApp();
  if (!user.profile)
    return (
      <div className="panel">
        <Empty
          title="Your administrator workspace"
          text="Manage the sample catalogue, accounts, reports and statistics."
          action={
            <Link className="btn-primary" to="/admin">
              Open administration <Icon name="arrow" />
            </Link>
          }
        />
      </div>
    );
  const date = today(),
    logs = user.logs.filter((l) => l.date === date),
    total = sumNutrition(logs.map((l) => l.nutrition)),
    steps = user.stepLogs.find((s) => s.date === date)?.steps || 0,
    planned = user.plan.filter((p) => p.date === date),
    lastWeight =
      [...user.progress].sort((a, b) => a.date.localeCompare(b.date)).at(-1)
        ?.weight || user.profile.weight,
    shopping = user.shopping ? shoppingTotals(user.shopping.items) : null,
    streak = currentStreak(user.logs),
    activities = user.activities.filter((a) => a.date === date);
  return (
    <>
      <PageHeading
        eyebrow={niceDate(date, { weekday: "long", year: "numeric" })}
        title={`Hello, ${user.firstName}.`}
        description="A fresh day to feel a little more like yourself."
        action={
          <Link className="btn-primary" to="/food-log">
            <Icon name="plus" size={18} />
            Log food
          </Link>
        }
      />
      <section className="welcome-banner">
        <div>
          <Pill>SMALL STEPS. GOOD DAYS.</Pill>
          <h2>
            Nourish your day.
            <br />
            <span>Make room for you.</span>
          </h2>
          <p>Your meals, movement and little wins, all in one place.</p>
        </div>
        <div className="banner-art" aria-hidden="true">
          <div className="art-circle" />
          <span className="art-bowl">🥗</span>
          <span className="art-tomato">🍅</span>
          <span className="art-avocado">🥑</span>
          <span className="art-sprig">🌿</span>
          <div className="art-note">
            <Icon name="leaf" size={15} /> Made for your everyday
          </div>
        </div>
      </section>
      <div className="dashboard-grid">
        <section className="panel nutrition-panel">
          <div className="panel-heading">
            <h2>Today’s nourishment</h2>
            <Pill tone="neutral">Daily overview</Pill>
          </div>
          <div className="nutrition-content">
            <NutritionRing value={total.calories} max={user.targets.calories} />
            <div className="macro-list">
              {[
                ["protein", "Protein", "var(--green)"],
                ["carbs", "Carbs", "var(--amber)"],
                ["fat", "Fats", "var(--lilac)"],
              ].map(([key, label, color]) => (
                <div className="macro" key={key}>
                  <div>
                    <span>
                      <i style={{ background: color }} />
                      {label}
                    </span>
                    <span>
                      <strong>{round(total[key])}</strong> / {user.targets[key]}{" "}
                      g
                    </span>
                  </div>
                  <ProgressLine
                    value={total[key]}
                    max={user.targets[key]}
                    color={color}
                  />
                  <small>
                    {Math.max(0, round(user.targets[key] - total[key]))} g
                    remaining
                  </small>
                </div>
              ))}
              <div className="nutrition-summary">
                <span>
                  {round(total.calories).toLocaleString()} kcal consumed
                </span>
                <Link to="/food-log">
                  View food log <Icon name="arrow" size={14} />
                </Link>
              </div>
            </div>
          </div>
          {total.calories > user.targets.calories && (
            <p className="muted small-text">
              {round(total.calories - user.targets.calories)} kcal above your
              target. One day is just one part of the picture.
            </p>
          )}
        </section>
        <section className="panel movement-panel">
          <div className="panel-heading">
            <h2>A little movement</h2>
            <span className="icon-tile">
              <Icon name="steps" />
            </span>
          </div>
          <div className="steps-number">
            {steps.toLocaleString()}
            <span>steps today</span>
          </div>
          <ProgressLine value={steps} max={user.profile.stepGoal} />
          <div className="steps-caption">
            <span>Goal: {user.profile.stepGoal.toLocaleString()}</span>
            <span>{round((steps / user.profile.stepGoal) * 100)}%</span>
          </div>
          <div className="activity-mini">
            <span>🔥</span>
            <div>
              <strong>
                {activities.reduce((n, a) => n + a.calories, 0)} kcal
              </strong>
              <small>estimated from logged activities</small>
            </div>
          </div>
          <Link className="btn-soft full-width" to="/activity">
            Log your movement <Icon name="arrow" size={16} />
          </Link>
        </section>
        <section className="panel meals-panel">
          <div className="panel-heading">
            <div>
              <h2>On your plate today</h2>
              <p>Simple meals. Something to look forward to.</p>
            </div>
            <Link className="text-link" to="/planner">
              View plan <Icon name="arrow" size={15} />
            </Link>
          </div>
          {planned.length ? (
            <div className="today-meals">
              {planned.map((p) => {
                const r =
                    p.snapshot || db.recipes.find((r) => r.id === p.recipeId),
                  done = logs.some((l) => l.planId === p.id);
                return (
                  <Link
                    key={p.id}
                    to="/planner"
                    className={`today-meal ${done ? "meal-done" : ""}`}
                  >
                    <div className={`meal-emoji emoji-${p.slot.toLowerCase()}`}>
                      {r.emoji}
                    </div>
                    <div className="meal-copy">
                      <span className="eyebrow">{p.slot}</span>
                      <h3>{r.name}</h3>
                      <small>
                        {round(recipeNutrition(r, foods, p.servings).calories)}{" "}
                        kcal · {r.time} min
                      </small>
                    </div>
                    <span className={done ? "meal-check" : "meal-pending"}>
                      {done ? (
                        <Icon name="check" size={16} />
                      ) : (
                        <Icon name="chevron" size={16} />
                      )}
                    </span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <Empty
              emoji="🥣"
              title="Your table is ready"
              text="Meal plans will appear here when planning is connected. You can already log the meals you enjoy."
              action={
                <Link to="/food-log" className="btn-soft">
                  Log a meal
                </Link>
              }
            />
          )}
        </section>
        <div className="dashboard-side">
          <section className="panel weight-panel">
            <div className="panel-heading">
              <h2>Your steady progress</h2>
              <Link
                to="/progress"
                className="icon-btn"
                aria-label="View progress"
              >
                <Icon name="arrow" size={18} />
              </Link>
            </div>
            <div className="weight-number">
              {lastWeight.toFixed(1)} <span>kg</span>
              <Pill>
                {user.profile.goal === "loss"
                  ? round(user.profile.startingWeight - lastWeight, 1)
                  : round(lastWeight - user.profile.startingWeight, 1)}{" "}
                kg change
              </Pill>
            </div>
            <WeightChart entries={user.progress} compact />
          </section>
          <section className="shopping-preview">
            <span className="shopping-bag">🛍️</span>
            <div>
              <h3>Your next grocery trip</h3>
              <p>
                {shopping
                  ? `${shopping.purchased} of ${user.shopping.items.length} items checked off`
                  : "A little planning goes a long way."}
              </p>
              <strong>
                {shopping ? money(shopping.estimated) : "Your budget, your way"}
              </strong>
            </div>
            <Link to="/shopping" aria-label="Open shopping list">
              <Icon name="arrow" />
            </Link>
          </section>
        </div>
      </div>
      <section className="encouragement">
        <span>🌱</span>
        <div>
          <h3>
            {streak
              ? `${streak} days of showing up for yourself.`
              : "Every good habit starts with one small step."}
          </h3>
          <p>
            Consistency grows from the little things. Keep going at your pace.
          </p>
        </div>
        <Pill>
          {streak ? `${streak}-day food log streak` : "Your journey, your pace"}
        </Pill>
      </section>
    </>
  );
}
