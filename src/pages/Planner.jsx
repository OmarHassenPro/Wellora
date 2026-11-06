import { useState } from "react";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Pill,
  Empty,
  Dialog,
  Field,
} from "../components/UI";
import { RecipeDetails, LogRecipeDialog } from "../components/RecipeDetails";
import {
  today,
  weekStart,
  addDays,
  niceDate,
  recipeNutrition,
  isSafeRecipe,
  round,
  buildShopping,
  uid,
} from "../lib/core";
import { foods } from "../data/catalog";
export default function Planner() {
  const { user, db, updateUser, notify } = useApp();
  const [view, setView] = useState("day"),
    [date, setDate] = useState(today()),
    [selected, setSelected] = useState(null),
    [log, setLog] = useState(null),
    [portion, setPortion] = useState(null),
    [servings, setServings] = useState(1),
    [history, setHistory] = useState(false);
  const monday = weekStart(date),
    days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  function editPortion(e) {
    e.preventDefault();
    if (servings <= 0 || servings > 10) return;
    updateUser((u) => {
      const plan = u.plan.map((p) =>
        p.id === portion.id ? { ...p, servings } : p,
      );
      return {
        ...u,
        plan,
        planHistory: [
          {
            id: uid(),
            date: today(),
            label: `Servings changed for ${portion.snapshot.name}`,
            entries: u.plan,
          },
          ...u.planHistory,
        ].slice(0, 30),
        shopping: u.shopping ? { ...u.shopping, needsRefresh: true } : null,
      };
    });
    notify(
      "Plan updated. Refresh your shopping list to apply the new quantities.",
    );
    setPortion(null);
  }
  const card = (p, small = false) => {
    const r = p.snapshot || db.recipes.find((r) => r.id === p.recipeId),
      safe = isSafeRecipe(r, foods, user.profile?.allergies || []),
      done = user.logs.some((l) => l.planId === p.id);
    return (
      <article className={`plan-card ${small ? "compact" : ""}`} key={p.id}>
        <button
          className={`plan-emoji emoji-${p.slot.toLowerCase()}`}
          onClick={() => setSelected(r)}
          aria-label={`View ${r.name}`}
        >
          {r.emoji}
        </button>
        <div className="plan-card-copy">
          <span className="eyebrow">{p.slot}</span>
          <h3>
            <button onClick={() => setSelected(r)}>{r.name}</button>
          </h3>
          <p>
            {round(recipeNutrition(r, foods, p.servings).calories)} kcal ·{" "}
            {r.time} min
          </p>
          <div className="plan-actions">
            <button
              className="text-button"
              onClick={() => {
                setPortion(p);
                setServings(p.servings);
              }}
            >
              {p.servings} serving{p.servings !== 1 ? "s" : ""}
              <Icon name="edit" size={13} />
            </button>
            {done ? (
              <Pill>
                <Icon name="check" size={13} />
                Logged
              </Pill>
            ) : (
              <button
                className="btn-soft"
                disabled={!safe || p.date > today()}
                onClick={() => setLog(p)}
              >
                <Icon name="plus" size={15} />
                Log meal
              </button>
            )}
          </div>
          {!safe && (
            <small className="field-error">
              Allergy conflict. Choose another meal in your food log.
            </small>
          )}
        </div>
      </article>
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="A LITTLE STRUCTURE"
        title="Your week, well nourished."
        description="One less thing to think about. A little more time to enjoy."
        action={
          <button className="btn-soft" onClick={() => setHistory(true)}>
            <Icon name="clock" size={17} />
            Plan history
          </button>
        }
      />
      <div className="planner-toolbar">
        <div className="date-switch">
          <button
            className="icon-btn"
            aria-label="Previous week"
            onClick={() => setDate(addDays(date, -7))}
          >
            <Icon name="chevron" style={{ transform: "rotate(180deg)" }} />
          </button>
          <strong>
            {niceDate(monday)} –{" "}
            {niceDate(addDays(monday, 6), { year: "numeric" })}
          </strong>
          <button
            className="icon-btn"
            aria-label="Next week"
            onClick={() => setDate(addDays(date, 7))}
          >
            <Icon name="chevron" />
          </button>
          <button className="text-button" onClick={() => setDate(today())}>
            Today
          </button>
        </div>
        <div className="segmented slim">
          <button
            className={view === "day" ? "selected" : ""}
            onClick={() => setView("day")}
          >
            Day
          </button>
          <button
            className={view === "week" ? "selected" : ""}
            onClick={() => setView("week")}
          >
            Week
          </button>
        </div>
      </div>
      <div className="note-box">
        <Icon name="info" />
        <span>
          {user.plan.length
            ? "This is a sample meal plan for exploring the demo. Serving edits are saved as versions."
            : "Your personal meal plans will appear when planning is connected. Food logging is ready to use today."}
        </span>
      </div>
      {view === "day" ? (
        <>
          <div className="week-tabs">
            {days.map((d) => (
              <button
                key={d}
                className={date === d ? "selected" : ""}
                onClick={() => setDate(d)}
              >
                <span>
                  {
                    niceDate(d, { weekday: "short" })
                      .split(",")[0]
                      .split(" ")[0]
                  }
                </span>
                <strong>{Number(d.slice(-2))}</strong>
                {d === today() && <i />}
              </button>
            ))}
          </div>
          <div className="day-plan">
            {user.plan.filter((p) => p.date === date).map((p) => card(p))}
          </div>
          {!user.plan.some((p) => p.date === date) && (
            <Empty
              emoji="🗓️"
              title="A little room in your week"
              text="There’s no plan saved for this day. Sample plans are available in the current demo week."
            />
          )}
        </>
      ) : (
        <div className="week-plan">
          {days.map((d) => (
            <section key={d}>
              <h3>{niceDate(d, { weekday: "short" })}</h3>
              {user.plan.filter((p) => p.date === d).map((p) => card(p, true))}
              {!user.plan.some((p) => p.date === d) && (
                <p className="muted">No meals planned</p>
              )}
            </section>
          ))}
        </div>
      )}
      <RecipeDetails
        recipe={selected}
        onHide={() => setSelected(null)}
        onLog={(r) => {
          setSelected(null);
          setLog({
            recipeId: r.id,
            snapshot: r,
            slot: r.category,
            servings: 1,
          });
        }}
      />
      {log && (
        <LogRecipeDialog
          key={log.id || log.recipeId}
          recipe={log.snapshot}
          entry={log}
          onHide={() => setLog(null)}
        />
      )}
      <Dialog
        show={!!portion}
        onHide={() => setPortion(null)}
        title="Adjust your serving"
      >
        <form onSubmit={editPortion}>
          <p>{portion?.snapshot.name}</p>
          <Field
            label="Servings"
            name="plan-servings"
            type="number"
            min="0.1"
            max="10"
            step="0.1"
            value={servings}
            onChange={(e) => setServings(Number(e.target.value))}
            required
          />
          <p className="form-hint">
            Past food logs keep the portions you actually ate. Shopping
            quantities can be refreshed separately.
          </p>
          <button className="btn-primary" type="submit">
            Save serving
          </button>
        </form>
      </Dialog>
      <Dialog
        show={history}
        onHide={() => setHistory(false)}
        title="Previous plan versions"
      >
        {user.planHistory.length ? (
          user.planHistory.map((v) => (
            <details className="history-entry" key={v.id}>
              <summary>
                {v.label} · {v.date}
              </summary>
              {v.entries.map((p) => (
                <p key={p.id}>
                  {p.date} · {p.slot} · {p.snapshot.name} · {p.servings}{" "}
                  serving(s)
                </p>
              ))}
            </details>
          ))
        ) : (
          <Empty
            title="Your first chapter"
            text="Serving changes preserve the previous plan here."
          />
        )}
      </Dialog>
    </>
  );
}
