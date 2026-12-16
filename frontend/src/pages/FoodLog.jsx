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
} from "../components/shared/UI";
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
import FoodEstimate from "../components/journal/FoodEstimate";
import { LogRecipeDialog } from "../components/recipes/RecipeDetails";
import { ingredientIcon } from "../data/ingredientIcons";
import RecipeArtwork from "../components/recipes/RecipeArtwork";
import MealReview, { mealRatings } from "../components/journal/MealReview";
// Initialize a new entry for the day selected in the journal.
function newLog(date) {
  // Initialize a fresh log for the selected journal date.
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
  // Offer catalogue ingredients with a usable weight conversion.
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
  const [busy, setBusy] = useState(false);
  const [estimating, setEstimating] = useState(null);
  // Keep the selected plan entry separate from the manual food form.
  const [planLog, setPlanLog] = useState(null);
  const [reviewing, setReviewing] = useState(null);
  const mealReviews = new Map(
    (user.mealReviews ?? []).map((review) => [review.id, review]),
  );
  // Photo estimates are gated independently of ordinary manual entries.
  const canEstimatePhoto = user.membership?.tier === "pro";
  // Filter by day before summing nutrients across meal slots.
  const logs = user.logs.filter((l) => l.date === date),
    totals = sumNutrition(logs.map((l) => l.nutrition));
  // Only offer meals that still need a log for the selected day.
  const plannedMeals = user.plan.filter(
    (entry) =>
      // Follow the editor date when it differs from the open journal day.
      entry.date === (form?.date || date) &&
      entry.snapshot &&
      !entry.skipped &&
      // Match by plan ID so another serving of the same dish stays available.
      !user.logs.some((log) => log.planId === entry.id),
  );
  function open(log) {
    setError("");
    setSearch("");
    setSaveMeal(false);
    // Existing rows need editable per-serving values.
    if (log) {
      setMode("custom");
      // Convert the saved meal total back to one serving for editing.
      setForm({
        ...log,
        nutrition: scaleNutrition(log.nutrition, 1 / (log.servings || 1)),
        // Assume a single serving for older records missing portion data.
        servings: log.servings || 1,
      });
    } else {
      setMode("custom");
      // Discard ingredient rows from the previous draft.
      setFoodRows([]);
      setForm(newLog(date));
    }
  }
  // Save both edits and new meals through one form handler.
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // Address the existing record directly when editing a meal.
      const path = form.id
        ? "/records/food/" + encodeURIComponent(form.id)
        : "/records/food";
      // Keep the shared journal synchronized with the saved response.
      await mutate(
        path,
        {
          id: form.id || uid(),
          date: form.date,
          slot: form.slot,
          name: form.name,
          // Keep serving count separate from per-serving nutrient values.
          servings: form.servings,
          // The source tells the server how to interpret the nutrition values.
          mode:
            mode === "catalog"
              ? "catalog"
              : form.estimateSource
                ? "estimate"
                : "manual",
          // Send measured ingredients only in catalogue mode.
          foods: mode === "catalog" ? foodRows : undefined,
          nutrition: form.nutrition,
          estimateSource: form.estimateSource,
          estimateAssumptions: form.assumptions,
          savedMealId: form.savedMealId,
          saveMeal,
          // Send an explicit null when the user removes the photo.
          photo: form.photo ?? null,
        },
        // Update an existing entry with PUT or create one with POST.
        form.id ? "PUT" : "POST",
      );
      // Show the saved meal's day after closing the editor.
      setDate(form.date);
      setForm(null);
      notify(form.id ? "Food log updated." : "Food added to your day.");
    } catch (error) {
      // Leave the draft open after a failed journal update.
      setError(error.message);
    } finally {
      // Unlock the editor even if the save fails.
      setBusy(false);
    }
  }
  // Derive totals from the current ingredient rows on each render.
  const catalogTotals = sumNutrition(
    foodRows.flatMap((row) => {
      // Resolve each selected food before scaling its contribution to the meal.
      const item = foods.find((food) => food.id === row.foodId);
      // Omit unresolved foods from the sum instead of adding invalid values.
      return item
        ? [
            scaleNutrition(
              item.nutrition,
              // Convert measured units into multiples of the 100 g reference.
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
            <button className="btn-soft" onClick={() => setEstimating("all")}>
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
          // Ignore a temporarily empty date during editing.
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
            {/* Profiles without targets can still show recorded intake. */}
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
              // Render each entry within its own meal slot.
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
                    {l.snapshot?.id && l.snapshot.ingredients?.length > 0 && (
                      <button
                        type="button"
                        className="text-button food-review-link"
                        onClick={() => setReviewing(l)}
                        aria-label={`${mealReviews.has(l.id) ? "Edit review for" : "Review"} ${l.name}`}
                      >
                        <Icon
                          name={mealReviews.has(l.id) ? "check" : "heart"}
                          size={14}
                        />
                        {mealRatings.find(
                          ({ id }) => id === mealReviews.get(l.id)?.rating,
                        )?.label ?? "Review meal"}
                      </button>
                    )}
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
                    // Open the saved record by identity rather than by meal name.
                    onClick={() => open(l)}
                  >
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    // Identify the specific meal behind each delete icon.
                    aria-label={`Delete ${l.name}`}
                    onClick={async () => {
                      try {
                        await mutate(
                          "/records/food/" + encodeURIComponent(l.id),
                          {},
                          "DELETE",
                        );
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
      {reviewing && (
        <MealReview
          log={reviewing}
          previous={mealReviews.get(reviewing.id)}
          onClose={() => setReviewing(null)}
        />
      )}
      <Dialog
        show={!!form && !estimating}
        onHide={() => setForm(null)}
        title={form?.id ? "Edit food log" : "Log food"}
        wide
      >
        {form && (
          <>
            <div className="tab-row">
              {!form.id &&
                [
                  ["planned", "From meal plan"],
                  ["custom", "Manual entry"],
                  ...(firstFood && !user.profile?.allergies?.length
                    ? [["catalog", "Food catalogue"]]
                    : []),
                  ["saved", "Saved meals"],
                ].map(([v, t]) => (
                  <button
                    key={v}
                    className={mode === v ? "active" : ""}
                    onClick={() => {
                      setMode(v);
                      setError("");
                      // Seed the first ingredient only when switching into an empty list.
                      if (v === "catalog" && !foodRows.length)
                        setFoodRows([
                          {
                            foodId: firstFood.id,
                            // Start countable items at one and measured foods at one hundred.
                            quantity: firstFood.unit === "piece" ? 1 : 100,
                          },
                        ]);
                    }}
                  >
                    {t}
                  </button>
                ))}
            </div>
            {mode === "planned" ? (
              plannedMeals.length ? (
                <ul className="food-plan-choices">
                  {plannedMeals.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className="saved-meal-row"
                        onClick={() => {
                          setPlanLog(entry);
                          // Close the generic editor when the planned meal opens.
                          setForm(null);
                        }}
                      >
                        <span className="food-log-emoji">
                          <RecipeArtwork recipe={entry.snapshot} />
                        </span>
                        <strong>{entry.snapshot.name}</strong>
                        <small>
                          {entry.slot} · {entry.servings} servings
                        </small>
                        <Icon name="plus" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty
                  title="No planned meals left for this day"
                  text="Switch to Manual entry or choose a different day in your food log."
                  action={
                    <Link
                      className="btn-soft"
                      to="/planner"
                      state={{ date: form.date }}
                    >
                      Open meal planner
                    </Link>
                  }
                />
              )
            ) : mode === "saved" ? (
              <div>
                {/* Offer reusable meals separately from the week's schedule. */}
                {user.savedMeals.length ? (
                  user.savedMeals.map((m) => (
                    <button
                      className="saved-meal-row"
                      key={m.id}
                      onClick={() => {
                        // Recheck old ingredient lists against the current allergy profile.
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
                        // Keep the chosen date and slot while inserting a saved meal.
                        setForm({
                          ...form,
                          // Copy the saved name into an editable draft.
                          name: m.name,
                          emoji: m.emoji,
                          nutrition: m.nutrition,
                          servings: 1,
                          foods: m.foods,
                          savedMealId: m.id,
                          // Retain the original estimate source when reusing a saved meal.
                          estimateSource: m.estimateSource,
                          assumptions: m.assumptions,
                        });
                        // Load saved nutrients into the editable manual form.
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
                        // Move the draft between slots without losing its nutrition data.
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
                            // Update only the ingredient row whose selector changed.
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
                              // Keep the selected food visible even when the search changes.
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
                              // Remove by row position so duplicate food IDs stay independent.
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
                        // Append another ingredient without losing existing measurements.
                        setFoodRows([
                          ...foodRows,
                          {
                            // Start with a catalogue ID that the form can resolve.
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
                          // Convert the browser's text value before scaling nutrients.
                          setForm({ ...form, servings: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="action-row">
                      <p className="muted small-text">
                        Enter calories per serving. Macros are optional.
                      </p>
                      {!form.id && canEstimatePhoto && (
                        <button
                          type="button"
                          className="btn-soft"
                          // Select the photo workflow without forcing other logs to attach files.
                          onClick={() => setEstimating("photo")}
                        >
                          <Icon name="spark" size={16} /> Estimate from a photo
                        </button>
                      )}
                    </div>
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
                          required={key === "calories"}
                          value={
                            key === "calories"
                              ? form.nutrition[key]
                              : form.nutrition[key] || ""
                          }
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
                {/* Allow removal of an existing attachment without a new upload. */}
                {form.photo && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setForm({ ...form, photo: null })}
                  >
                    Remove attached meal photo
                  </button>
                )}
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={saveMeal}
                    onChange={(e) => setSaveMeal(e.target.checked)}
                  />
                  Save this meal for next time
                </label>
                {/* Keep submission errors inside the editor that can correct them. */}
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
      {planLog && (
        <LogRecipeDialog
          recipe={planLog.snapshot}
          entry={planLog}
          onHide={() => {
            // Return to the scheduled day when the plan dialog closes.
            setDate(planLog.date);
            setPlanLog(null);
          }}
        />
      )}
      {estimating && (
        <FoodEstimate
          initialMode={estimating === "photo" ? "photo" : ""}
          onHide={() => setEstimating(null)}
          onManual={() => {
            setEstimating(null);
            // Keep any existing draft when switching back to manual entry.
            if (!form) open();
          }}
          onDraft={(draft) => {
            open();
            // Treat a reviewed estimate as editable custom input.
            setMode("custom");
            setForm({
              ...newLog(form?.date || date),
              slot: form?.slot || "Lunch",
              name: draft.name,
              // Treat estimated nutrients as editable draft values.
              nutrition: draft.nutrition,
              estimateSource: draft.provider,
              assumptions: draft.assumptions,
            });
            setEstimating(null);
          }}
        />
      )}
    </>
  );
}
