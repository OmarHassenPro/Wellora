import { useState } from "react";
import { useLocation } from "react-router-dom";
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
  uid,
} from "../lib/core";
import { foods } from "../data/catalog";
import { fitsProfile, revisePlan } from "../lib/plans";
const slots = ["Breakfast", "Lunch", "Dinner", "Snack"];
export default function Planner() {
  const { user, db, updateUser, notify } = useApp();
  const location = useLocation();
  const [view, setView] = useState("day"),
    [date, setDate] = useState(location.state?.date || today()),
    [selected, setSelected] = useState(null),
    [log, setLog] = useState(null),
    [portion, setPortion] = useState(null),
    [servings, setServings] = useState(1),
    [history, setHistory] = useState(false),
    [picker, setPicker] = useState(null);
  const monday = weekStart(date),
    days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const dayPlan = user.plan.filter((entry) => entry.date === date);
  const openSlots = slots.filter(
    (slot) => !dayPlan.some((entry) => entry.slot === slot),
  );
  const choices = picker
    ? db.recipes
        .filter(
          (recipe) =>
            recipe.id !== picker.recipeId &&
            fitsProfile(recipe, foods, user.profile),
        )
        .sort(
          (a, b) =>
            Number(b.category === picker.slot) -
            Number(a.category === picker.slot),
        )
    : [];
  function chooseRecipe(recipe) {
    const entry = {
      id: picker.id || uid(),
      date: picker.date,
      slot: picker.slot,
      servings: picker.servings || 1,
      recipeId: recipe.id,
      snapshot: recipe,
    };
    updateUser((u) =>
      revisePlan(
        u,
        db,
        entry,
        `${picker.id ? "Swapped" : "Added"} ${entry.slot.toLowerCase()} · ${recipe.name}`,
      ),
    );
    setPicker(null);
    notify("Meal plan saved.");
  }
  function editPortion(e) {
    e.preventDefault();
    if (servings <= 0 || servings > 10) return;
    updateUser((u) =>
      revisePlan(
        u,
        db,
        { ...portion, servings },
        `Servings changed for ${portion.snapshot.name}`,
      ),
    );
    notify("Serving saved.");
    setPortion(null);
  }
  const card = (p, small = false) => {
    const r = p.snapshot || db.recipes.find((r) => r.id === p.recipeId);
    if (!r)
      return <p key={p.id}>Recipe unavailable for {p.slot.toLowerCase()}.</p>;
    const safe = isSafeRecipe(r, foods, user.profile?.allergies || []),
      done = user.logs.some((l) => l.planId === p.id);
    return (
      <article className={`plan-card ${small ? "compact" : ""}`} key={p.id}>
        <button
          className={`plan-emoji emoji-${p.slot.toLowerCase()}`}
          onClick={() => setSelected({ ...p, snapshot: r })}
          aria-label={`View ${r.name}`}
        >
          {r.emoji}
        </button>
        <div className="plan-card-copy">
          <span className="eyebrow">{p.slot}</span>
          <h3>
            <button onClick={() => setSelected({ ...p, snapshot: r })}>
              {r.name}
            </button>
          </h3>
          <p>
            {round(recipeNutrition(r, foods, p.servings).calories)} kcal ·{" "}
            {r.time} min
          </p>
          <div className="plan-actions">
            <button
              className="text-button"
              onClick={() => {
                setPortion({ ...p, snapshot: r });
                setServings(p.servings);
              }}
            >
              {p.servings} serving{p.servings !== 1 ? "s" : ""}
              <Icon name="edit" size={13} />
            </button>
            {!done && (
              <button
                className="text-button"
                onClick={() => setPicker(p)}
                aria-label={`Swap ${r.name}`}
              >
                Swap
              </button>
            )}
            {done ? (
              <Pill>
                <Icon name="check" size={13} />
                Logged
              </Pill>
            ) : (
              <button
                className="btn-soft"
                disabled={!safe || p.date > today()}
                onClick={() => setLog({ ...p, snapshot: r })}
              >
                <Icon name="plus" size={15} />
                Log meal
              </button>
            )}
          </div>
          {!safe && (
            <small className="field-error">
              Contains a saved allergen. Swap this meal to choose another
              recipe.
            </small>
          )}
        </div>
      </article>
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="Nutrition"
        title="Meal planner"
        description="Choose your recipes, adjust servings and log the meals you eat."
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
            aria-pressed={view === "day"}
            onClick={() => setView("day")}
          >
            Day
          </button>
          <button
            className={view === "week" ? "selected" : ""}
            aria-pressed={view === "week"}
            onClick={() => setView("week")}
          >
            Week
          </button>
        </div>
      </div>
      {user.id === "demo" && (
        <p className="form-hint">
          The demo starts with a sample week. Adjust it using the recipe
          collection.
        </p>
      )}
      {view === "day" ? (
        <>
          <div className="week-tabs">
            {days.map((d) => (
              <button
                key={d}
                className={date === d ? "selected" : ""}
                aria-pressed={date === d}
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
          <div className="day-plan">{dayPlan.map((p) => card(p))}</div>
          {openSlots.length > 0 && (
            <button
              className="btn-soft planner-add"
              onClick={() =>
                setPicker({ date, slot: openSlots[0], servings: 1 })
              }
            >
              <Icon name="plus" size={16} /> Plan a meal
            </button>
          )}
        </>
      ) : (
        <div className="week-plan">
          {days.map((d) => (
            <section key={d}>
              <h3>{niceDate(d, { weekday: "short" })}</h3>
              {user.plan.filter((p) => p.date === d).map((p) => card(p, true))}
              {!user.plan.some((p) => p.date === d) && (
                <button
                  className="text-button"
                  onClick={() => {
                    setDate(d);
                    setView("day");
                    setPicker({ date: d, slot: slots[0], servings: 1 });
                  }}
                >
                  <Icon name="plus" size={14} /> Plan a meal
                </button>
              )}
            </section>
          ))}
        </div>
      )}
      <RecipeDetails
        recipe={selected?.snapshot}
        onHide={() => setSelected(null)}
        onLog={
          selected &&
          selected.date <= today() &&
          !user.logs.some((l) => l.planId === selected.id)
            ? () => {
                setLog(selected);
                setSelected(null);
              }
            : undefined
        }
      />
      <Dialog
        show={!!picker}
        onHide={() => setPicker(null)}
        title={picker?.id ? `Swap ${picker.slot.toLowerCase()}` : "Plan a meal"}
      >
        {picker && (
          <>
            {!picker.id && (
              <Field label="Meal" id="planned-slot">
                <select
                  id="planned-slot"
                  value={picker.slot}
                  onChange={(event) =>
                    setPicker({ ...picker, slot: event.target.value })
                  }
                >
                  {openSlots.map((slot) => (
                    <option key={slot}>{slot}</option>
                  ))}
                </select>
              </Field>
            )}
            <p className="muted small-text">
              Recipes that match your diet, allergies and ingredient dislikes.
            </p>
            <div className="planner-picker">
              {choices.map((recipe) => (
                <button key={recipe.id} onClick={() => chooseRecipe(recipe)}>
                  <span
                    className={`picker-emoji emoji-${recipe.category.toLowerCase()}`}
                  >
                    {recipe.emoji}
                  </span>
                  <span>
                    <strong>{recipe.name}</strong>
                    <small>
                      {recipe.category} · {recipe.time} min ·{" "}
                      {round(
                        recipeNutrition(recipe, foods, picker.servings)
                          .calories,
                      )}{" "}
                      kcal
                    </small>
                  </span>
                  <Icon name="plus" size={16} />
                </button>
              ))}
            </div>
            {!choices.length && (
              <p role="status" className="muted">
                No matching recipes are available in the catalogue.
              </p>
            )}
          </>
        )}
      </Dialog>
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
            This updates the plan and its weekly shopping quantities. Past food
            logs keep the portions you ate.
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
                  {p.date} · {p.slot} ·{" "}
                  {p.snapshot?.name ||
                    db.recipes.find((r) => r.id === p.recipeId)?.name ||
                    "Recipe unavailable"}{" "}
                  · {p.servings} serving(s)
                </p>
              ))}
            </details>
          ))
        ) : (
          <Empty
            title="No previous versions"
            text="Changing a meal or serving saves a copy of the previous plan here."
          />
        )}
      </Dialog>
    </>
  );
}
