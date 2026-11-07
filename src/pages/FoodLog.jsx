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
  ProgressLine,
} from "../components/UI";
import {
  today,
  addDays,
  niceDate,
  sumNutrition,
  scaleNutrition,
  round,
  uid,
  emptyNutrition,
} from "../lib/core";
import { foods } from "../data/catalog";
function newLog(date) {
  return {
    date,
    slot: "Lunch",
    name: "",
    emoji: "🍽️",
    servings: 1,
    nutrition: emptyNutrition(),
  };
}
export default function FoodLog() {
  const { user, db, updateUser, notify } = useApp();
  const { state } = useLocation();
  const [date, setDate] = useState(state?.date || today()),
    [form, setForm] = useState(() => (state?.add ? newLog(date) : null)),
    [mode, setMode] = useState("catalog"),
    [foodRows, setFoodRows] = useState([{ foodId: "apple", quantity: 150 }]),
    [search, setSearch] = useState(""),
    [saveMeal, setSaveMeal] = useState(false),
    [error, setError] = useState("");
  const logs = user.logs.filter((l) => l.date === date),
    totals = sumNutrition(logs.map((l) => l.nutrition));
  function open(log) {
    setError("");
    setSearch("");
    setSaveMeal(false);
    if (log) {
      setMode("custom");
      setForm({
        ...log,
        nutrition: scaleNutrition(log.nutrition, 1 / (log.servings || 1)),
        servings: log.servings || 1,
      });
    } else {
      setMode("catalog");
      setFoodRows([{ foodId: "apple", quantity: 150 }]);
      setForm(newLog(date));
    }
  }
  function submit(e) {
    e.preventDefault();
    let nutrition, name, emoji;
    if (mode === "catalog") {
      const allergyConflict = foodRows.some((row) =>
        foods
          .find((f) => f.id === row.foodId)
          .allergens.some((a) => (user.profile?.allergies || []).includes(a)),
      );
      if (allergyConflict) {
        setError(
          "One of the foods conflicts with your saved allergies. Choose another food.",
        );
        return;
      }
      nutrition = sumNutrition(
        foodRows.map((row) =>
          scaleNutrition(
            foods.find((f) => f.id === row.foodId).nutrition,
            row.quantity / 100,
          ),
        ),
      );
      name =
        form.name.trim() ||
        foodRows
          .map((row) => foods.find((f) => f.id === row.foodId).name)
          .join(" + ");
      emoji = foods.find((f) => f.id === foodRows[0].foodId).emoji;
    } else {
      nutrition = scaleNutrition(form.nutrition, form.servings);
      name = form.name.trim();
      emoji = form.emoji || "🍽️";
      if (!name) {
        setError("Give this meal a name.");
        return;
      }
    }
    if (form.date > today() || !form.date) {
      setError("Choose today or a past date.");
      return;
    }
    const entry = {
      ...form,
      id: form.id || uid(),
      name,
      emoji,
      nutrition,
      source: form.source || "Manual log",
      servings: mode === "catalog" ? 1 : form.servings,
      foods: mode === "catalog" ? foodRows : form.foods,
    };
    const original = user.logs.find((item) => item.id === entry.id);
    const saved = saveMeal
      ? {
          id: uid(),
          name,
          emoji,
          nutrition,
          servings: 1,
          foods: entry.foods,
          recipeId: entry.recipeId,
        }
      : null;
    updateUser((u) => ({
      ...u,
      logs: form.id
        ? u.logs.map((l) => (l.id === form.id ? entry : l))
        : [...u.logs, entry],
      savedMeals: saved ? [...u.savedMeals, saved] : u.savedMeals,
    }));
    notify(form.id ? "Food log updated." : "Food added to your day.", () =>
      updateUser((u) => ({
        ...u,
        logs: original
          ? u.logs.map((item) => (item.id === entry.id ? original : item))
          : u.logs.filter((item) => item.id !== entry.id),
        savedMeals: saved
          ? u.savedMeals.filter((item) => item.id !== saved.id)
          : u.savedMeals,
      })),
    );
    setForm(null);
  }
  const catalogTotals = sumNutrition(
    foodRows.map((row) =>
      scaleNutrition(
        foods.find((f) => f.id === row.foodId).nutrition,
        row.quantity / 100,
      ),
    ),
  );
  return (
    <>
      <PageHeading
        eyebrow="Nutrition"
        title="Food log"
        description="Record your portions and see how they add up through the day."
        action={
          <button className="btn-primary" onClick={() => open()}>
            <Icon name="plus" size={18} />
            Log food
          </button>
        }
      />
      <div className="date-switch food-date">
        <button
          className="icon-btn"
          aria-label="Previous day"
          onClick={() => setDate(addDays(date, -1))}
        >
          <Icon name="chevron" style={{ transform: "rotate(180deg)" }} />
        </button>
        <input
          type="date"
          aria-label="Food log date"
          value={date}
          max={today()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <button
          className="icon-btn"
          aria-label="Next day"
          disabled={date === today()}
          onClick={() => setDate(addDays(date, 1))}
        >
          <Icon name="chevron" />
        </button>
        <button className="text-button" onClick={() => setDate(today())}>
          Today
        </button>
      </div>
      <div className="metric-grid nutrition-stats">
        {[
          ["calories", "Calories", "kcal", "var(--green)"],
          ["protein", "Protein", "g", "var(--green)"],
          ["carbs", "Carbohydrates", "g", "var(--amber)"],
          ["fat", "Fats", "g", "var(--lilac)"],
        ].map(([key, label, unit, color]) => (
          <section className="panel metric-card" key={key}>
            <span>{label}</span>
            <strong>
              {round(totals[key])} <small>{unit}</small>
            </strong>
            <ProgressLine
              value={totals[key]}
              max={user.targets[key]}
              color={color}
            />
            <small>
              {Math.max(0, round(user.targets[key] - totals[key]))} {unit}{" "}
              remaining of {user.targets[key]}
            </small>
          </section>
        ))}
      </div>
      <div className="food-log-sections">
        {["Breakfast", "Lunch", "Dinner", "Snack"].map((slot, i) => (
          <section className="panel log-section" key={slot}>
            <div className="panel-heading">
              <h2>
                <span>{["🌤️", "☀️", "🌙", "🍏"][i]}</span>
                {slot}
              </h2>
              <span className="muted">
                {round(
                  sumNutrition(
                    logs.filter((l) => l.slot === slot).map((l) => l.nutrition),
                  ).calories,
                )}{" "}
                kcal
              </span>
            </div>
            {logs
              .filter((l) => l.slot === slot)
              .map((l) => (
                <div className="food-log-row" key={l.id}>
                  <span className="food-log-emoji">{l.emoji}</span>
                  <div className="food-log-name">
                    <strong>{l.name}</strong>
                    <small>
                      {l.servings || 1} serving(s) · {l.source}
                      {l.planId ? " · planned meal" : ""}
                    </small>
                  </div>
                  <div className="log-macros">
                    <span>P {round(l.nutrition.protein)} g</span>
                    <span>C {round(l.nutrition.carbs)} g</span>
                    <span>F {round(l.nutrition.fat)} g</span>
                  </div>
                  <strong className="log-calories">
                    {round(l.nutrition.calories)} <small>kcal</small>
                  </strong>
                  <button
                    className="icon-btn"
                    aria-label={`Edit ${l.name}`}
                    onClick={() => open(l)}
                  >
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={`Delete ${l.name}`}
                    onClick={() => {
                      updateUser((u) => ({
                        ...u,
                        logs: u.logs.filter((x) => x.id !== l.id),
                      }));
                      notify("Log removed.", () =>
                        updateUser((u) => ({ ...u, logs: [...u.logs, l] })),
                      );
                    }}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              ))}
            {!logs.some((l) => l.slot === slot) && (
              <p className="empty-log">
                A little room for {slot.toLowerCase()}.
              </p>
            )}
            <button
              className="text-button add-to-meal"
              onClick={() => {
                open();
                setForm((f) => ({ ...f, slot }));
              }}
            >
              <Icon name="plus" size={15} />
              Add to {slot.toLowerCase()}
            </button>
          </section>
        ))}
      </div>
      <Dialog
        show={!!form}
        onHide={() => setForm(null)}
        title={form?.id ? "Edit food log" : "Log food"}
        wide
      >
        {form && (
          <>
            <div className="tab-row">
              {!form.id &&
                [
                  ["catalog", "Food catalogue"],
                  ["custom", "Custom meal"],
                  ["saved", "Saved meals"],
                ].map(([v, t]) => (
                  <button
                    key={v}
                    className={mode === v ? "active" : ""}
                    onClick={() => {
                      setMode(v);
                      setError("");
                    }}
                  >
                    {t}
                  </button>
                ))}
            </div>
            {mode === "saved" ? (
              <div>
                {user.savedMeals.length ? (
                  user.savedMeals.map((m) => (
                    <button
                      className="saved-meal-row"
                      key={m.id}
                      onClick={() => {
                        const ingredients =
                          m.foods ||
                          db.recipes.find((r) => r.id === m.recipeId)
                            ?.ingredients ||
                          [];
                        if (
                          ingredients.some((part) =>
                            foods
                              .find((f) => f.id === part.foodId)
                              ?.allergens.some((a) =>
                                user.profile?.allergies.includes(a),
                              ),
                          )
                        ) {
                          setError(
                            "This saved meal contains one of your current allergens.",
                          );
                          return;
                        }
                        setError("");
                        setForm({
                          ...form,
                          name: m.name,
                          emoji: m.emoji,
                          nutrition: m.nutrition,
                          servings: 1,
                          foods: m.foods,
                          recipeId: m.recipeId,
                        });
                        setMode("custom");
                      }}
                    >
                      <span>{m.emoji}</span>
                      <strong>{m.name}</strong>
                      <small>{round(m.nutrition.calories)} kcal</small>
                      <Icon name="plus" />
                    </button>
                  ))
                ) : (
                  <Empty
                    title="Your favourites, one tap away"
                    text="Save a meal when logging it, and it will appear here next time."
                  />
                )}
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
              </div>
            ) : (
              <form onSubmit={submit}>
                <div className="form-grid">
                  <Field
                    label="Date"
                    name="entry-date"
                    type="date"
                    max={today()}
                    value={form.date}
                    required
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                  <Field label="Meal" id="entry-slot">
                    <select
                      id="entry-slot"
                      value={form.slot}
                      onChange={(e) =>
                        setForm({ ...form, slot: e.target.value })
                      }
                    >
                      {["Breakfast", "Lunch", "Dinner", "Snack"].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                {mode === "catalog" ? (
                  <>
                    <Field
                      label="Find a food"
                      name="food-search"
                      value={search}
                      placeholder="Search the sample food catalogue"
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    {foodRows.map((row, i) => (
                      <div className="food-builder-row" key={i}>
                        <Field label="Food" id={`food-${i}`}>
                          <select
                            id={`food-${i}`}
                            value={row.foodId}
                            onChange={(e) =>
                              setFoodRows(
                                foodRows.map((x, j) =>
                                  j === i
                                    ? { ...x, foodId: e.target.value }
                                    : x,
                                ),
                              )
                            }
                          >
                            {foods
                              .filter(
                                (f) =>
                                  f.id === row.foodId ||
                                  f.name
                                    .toLowerCase()
                                    .includes(search.toLowerCase()),
                              )
                              .map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.emoji} {f.name}
                                </option>
                              ))}
                          </select>
                        </Field>
                        <Field
                          label={`Portion (${foods.find((f) => f.id === row.foodId).unit})`}
                          name={`qty-${i}`}
                          type="number"
                          min="0.1"
                          max="10000"
                          step="0.1"
                          value={row.quantity}
                          onChange={(e) =>
                            setFoodRows(
                              foodRows.map((x, j) =>
                                j === i
                                  ? { ...x, quantity: Number(e.target.value) }
                                  : x,
                              ),
                            )
                          }
                          required
                        />
                        {foodRows.length > 1 && (
                          <button
                            className="icon-btn"
                            type="button"
                            aria-label={`Remove food ${i + 1}`}
                            onClick={() =>
                              setFoodRows(foodRows.filter((_, j) => j !== i))
                            }
                          >
                            <Icon name="close" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        setFoodRows([
                          ...foodRows,
                          { foodId: "apple", quantity: 100 },
                        ])
                      }
                    >
                      <Icon name="plus" size={16} />
                      Add another food
                    </button>
                    <div className="note-box">
                      {round(catalogTotals.calories)} kcal ·{" "}
                      {round(catalogTotals.protein)} g protein ·{" "}
                      {round(catalogTotals.carbs)} g carbs ·{" "}
                      {round(catalogTotals.fat)} g fat
                    </div>
                    <Field
                      label="Meal name (optional)"
                      name="meal-name"
                      maxLength="100"
                      value={form.name}
                      onChange={(e) =>
                        setForm({ ...form, name: e.target.value })
                      }
                    />
                  </>
                ) : (
                  <>
                    <div className="form-grid">
                      <Field
                        label="Meal or drink name"
                        name="custom-meal-name"
                        value={form.name}
                        maxLength="100"
                        required
                        onChange={(e) =>
                          setForm({ ...form, name: e.target.value })
                        }
                      />
                      <Field
                        label="Servings eaten"
                        name="meal-servings"
                        type="number"
                        min="0.1"
                        max="20"
                        step="0.1"
                        value={form.servings}
                        required
                        onChange={(e) =>
                          setForm({ ...form, servings: Number(e.target.value) })
                        }
                      />
                    </div>
                    <p className="muted small-text">
                      Enter nutrition per serving. Use the label or information
                      you trust.
                    </p>
                    <div className="form-grid">
                      {[
                        ["calories", "Calories (kcal)"],
                        ["protein", "Protein (g)"],
                        ["carbs", "Carbohydrates (g)"],
                        ["fat", "Fats (g)"],
                      ].map(([key, label]) => (
                        <Field
                          key={key}
                          label={label}
                          name={`custom-${key}`}
                          type="number"
                          min="0"
                          max={key === "calories" ? 10000 : 1000}
                          step="0.1"
                          required
                          value={form.nutrition[key]}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              nutrition: {
                                ...form.nutrition,
                                [key]: Number(e.target.value),
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </>
                )}
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={saveMeal}
                    onChange={(e) => setSaveMeal(e.target.checked)}
                  />
                  Save this meal for next time
                </label>
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
                <button className="btn-primary full-width" type="submit">
                  {form.id ? "Save changes" : "Add to food log"}
                  <Icon name="check" size={17} />
                </button>
              </form>
            )}
          </>
        )}
      </Dialog>
    </>
  );
}
