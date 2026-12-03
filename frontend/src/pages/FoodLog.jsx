import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Pill,
  Empty,
  Dialog,
  Field,
  ProgressLine,
  Photo,
  Panda,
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
import PhotoField from "../components/PhotoField";
import FoodEstimate from "../components/FoodEstimate";
import { ingredientIcon } from "../data/ingredientIcons";
import RecipeArtwork from "../components/RecipeArtwork";
import { savePhoto, removePhoto } from "../lib/photos";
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
  const { user, db, mutate, notify } = useApp();
  const foods = db.foods.filter((food) => food.gramsPerUnit > 0);
  const firstFood = foods.find((food) => food.id === "apple") || foods[0];
  const { state } = useLocation();
  const [date, setDate] = useState(state?.date || today()),
    [form, setForm] = useState(() => (state?.add ? newLog(date) : null)),
    [mode, setMode] = useState("custom"),
    [foodRows, setFoodRows] = useState([]),
    [search, setSearch] = useState(""),
    [saveMeal, setSaveMeal] = useState(false),
    [error, setError] = useState("");
  const [file, setFile] = useState(null);
  const [crop, setCrop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const logs = user.logs.filter((l) => l.date === date),
    totals = sumNutrition(logs.map((l) => l.nutrition));
  function open(log) {
    setError("");
    setSearch("");
    setSaveMeal(false);
    setFile(null);
    setCrop(false);
    if (log) {
      setMode("custom");
      setForm({
        ...log,
        nutrition: scaleNutrition(log.nutrition, 1 / (log.servings || 1)),
        servings: log.servings || 1,
      });
    } else {
      setMode("custom");
      setFoodRows([]);
      setForm(newLog(date));
    }
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    let photo;
    try {
      if (file) photo = await savePhoto(file, "meal", crop);
      await mutate("/records/food", {
        id: form.id || uid(),
        edit: Boolean(form.id),
        date: form.date,
        slot: form.slot,
        name: form.name,
        servings: form.servings,
        mode:
          mode === "catalog"
            ? "catalog"
            : form.estimateSource
              ? "estimate"
              : "manual",
        foods: mode === "catalog" ? foodRows : undefined,
        nutrition: form.nutrition,
        estimateSource: form.estimateSource,
        estimateAssumptions: form.assumptions,
        savedMealId: form.savedMealId,
        saveMeal,
        photo: photo ?? form.photo ?? null,
      });
      setDate(form.date);
      setForm(null);
      notify(form.id ? "Food log updated." : "Food added to your day.");
    } catch (error) {
      if (photo) await removePhoto(photo).catch(() => {});
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  const catalogTotals = sumNutrition(
    foodRows.flatMap((row) => {
      const item = foods.find((food) => food.id === row.foodId);
      return item
        ? [
            scaleNutrition(
              item.nutrition,
              (row.quantity * (item.gramsPerUnit || 0)) / 100,
            ),
          ]
        : [];
    }),
  );
  return (
    <>
      <PageHeading
        eyebrow="Nutrition"
        title="Food log"
        description="Record your portions and see how they add up through the day."
        action={
          <div className="action-row">
            <button className="btn-primary" onClick={() => open()}>
              <Icon name="plus" size={18} /> Log food
            </button>
            <button className="btn-soft" onClick={() => setEstimating(true)}>
              <Icon name="spark" size={18} />
              AI estimate
            </button>
          </div>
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
            {user.targets ? (
              <>
                <ProgressLine
                  value={totals[key]}
                  max={user.targets[key]}
                  color={color}
                />
                <small>
                  {Math.max(0, round(user.targets[key] - totals[key]))} {unit}{" "}
                  remaining of {user.targets[key]}
                </small>
              </>
            ) : (
              <small>
                <Link to="/profile">Set a daily target</Link>
              </small>
            )}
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
                  <span className="food-log-emoji">
                    <Photo
                      id={l.photo}
                      alt="Meal photo"
                      className="food-row-photo"
                      fallback={
                        <RecipeArtwork
                          recipe={l.recipeId ? { id: l.recipeId } : null}
                        />
                      }
                    />
                  </span>
                  <div className="food-log-name">
                    <strong>{l.name}</strong>
                    <small>
                      {l.servings || 1} serving(s) ·{" "}
                      {l.estimateSource === "reference"
                        ? "Reference estimate"
                        : l.estimateSource
                          ? "Editable AI estimate"
                          : l.source}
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
                    onClick={async () => {
                      try {
                        await mutate("/records/food/remove", { id: l.id });
                        notify("Log removed.");
                      } catch (error) {
                        notify(error.message);
                      }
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
                  ...(firstFood && !user.profile?.allergies?.length
                    ? [["catalog", "Food catalogue"]]
                    : []),
                  ["custom", "Custom meal"],
                  ["saved", "Saved meals"],
                ].map(([v, t]) => (
                  <button
                    key={v}
                    className={mode === v ? "active" : ""}
                    onClick={() => {
                      setMode(v);
                      setError("");
                      if (v === "catalog" && !foodRows.length)
                        setFoodRows([
                          {
                            foodId: firstFood.id,
                            quantity: firstFood.unit === "piece" ? 1 : 100,
                          },
                        ]);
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
                        if (
                          user.profile?.allergies?.length &&
                          m.foods?.length
                        ) {
                          setError(
                            "Use a manual entry after checking the ingredients for your current allergies.",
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
                          savedMealId: m.id,
                          estimateSource: m.estimateSource,
                          assumptions: m.assumptions,
                        });
                        setMode("custom");
                      }}
                    >
                      <span className="food-log-emoji">
                        <RecipeArtwork
                          recipe={m.recipeId ? { id: m.recipeId } : null}
                        />
                      </span>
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
                      placeholder="Search the food catalogue"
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
                                  {ingredientIcon(f)} {f.name}
                                </option>
                              ))}
                          </select>
                        </Field>
                        <Field
                          label={`Portion (${foods.find((f) => f.id === row.foodId).unit})`}
                          name={`qty-${i}`}
                          type="number"
                          min="0.1"
                          max="5000"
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
                          {
                            foodId: firstFood.id,
                            quantity: firstFood.unit === "piece" ? 1 : 100,
                          },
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
                {form.estimateSource && (
                  <div className="note-box">
                    <Panda expression="happy" size={32} />
                    {form.estimateSource === "reference"
                      ? "Editable reference estimate."
                      : "Editable AI estimate."}{" "}
                    {form.assumptions}
                  </div>
                )}
                {!user.demo && (
                  <PhotoField
                    name="manual-meal-photo"
                    file={file}
                    onChange={setFile}
                    crop={crop}
                    onCrop={setCrop}
                    existing={form.photo}
                    onRemove={() => {
                      setFile(null);
                      setForm({ ...form, photo: null });
                    }}
                  />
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
                <button
                  className="btn-primary full-width"
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? "Saving…"
                    : form.id
                      ? "Save changes"
                      : "Add to food log"}
                  <Icon name="check" size={17} />
                </button>
              </form>
            )}
          </>
        )}
      </Dialog>
      {estimating && (
        <FoodEstimate
          onHide={() => setEstimating(false)}
          onManual={() => {
            setEstimating(false);
            open();
          }}
          onDraft={(draft) => {
            open();
            setMode("custom");
            setForm({
              ...newLog(date),
              name: draft.name,
              nutrition: draft.nutrition,
              estimateSource: draft.provider,
              assumptions: draft.assumptions,
            });
            setEstimating(false);
          }}
        />
      )}
    </>
  );
}
