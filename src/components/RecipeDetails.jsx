import { useState } from "react";
import { Dialog, Field, Icon, Pill } from "./UI";
import { useApp } from "../context/AppContext";
import { foods } from "../data/catalog";
import {
  today,
  deductPantry,
  uid,
  recipeNutrition,
  recipeAllergens,
  isSafeRecipe,
  round,
} from "../lib/core";
export function RecipeDetails({ recipe, onHide, onLog }) {
  const { user } = useApp();
  if (!recipe) return null;
  const n = recipeNutrition(recipe, foods),
    allergens = recipeAllergens(recipe, foods),
    safe = isSafeRecipe(recipe, foods, user?.profile?.allergies);
  return (
    <Dialog show={!!recipe} onHide={onHide} title={recipe.name} wide>
      <div className="recipe-detail-top">
        <div className="detail-emoji">{recipe.emoji}</div>
        <div>
          <Pill>Sample recipe</Pill>
          <p>{recipe.description}</p>
          <span className="detail-meta">
            <Icon name="clock" size={17} />
            {recipe.time} min · {recipe.servings} serving
            {recipe.servings > 1 ? "s" : ""}
          </span>
        </div>
      </div>
      <div className="nutrition-pills">
        {Object.entries(n).map(([k, v]) => (
          <div key={k}>
            <strong>
              {round(v)}
              {k === "calories" ? "" : " g"}
            </strong>
            <small>{k === "calories" ? "kcal" : k}</small>
          </div>
        ))}
      </div>
      {allergens.length > 0 && (
        <div className={safe ? "note-box" : "alert-banner"}>
          Contains: {allergens.join(", ")}
          {!safe && " — conflicts with your saved allergies."}
        </div>
      )}
      <div className="recipe-detail-grid">
        <section>
          <h3>What you’ll need</h3>
          <ul className="ingredient-list">
            {recipe.ingredients.map((i) => {
              const f = foods.find((f) => f.id === i.foodId);
              return (
                <li key={i.foodId}>
                  <span>
                    {f.emoji} {f.name}
                  </span>
                  <strong>
                    {i.quantity} {f.unit}
                  </strong>
                </li>
              );
            })}
          </ul>
        </section>
        <section>
          <h3>Make it your moment</h3>
          <ol className="cooking-steps">
            {recipe.instructions.map((s, i) => (
              <li key={i}>
                <span>{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <p className="form-hint">
        Nutrition is calculated from the sample ingredients. Check product
        labels and allergy information before preparing a meal.
      </p>
      {onLog && (
        <button
          className="btn-primary full-width"
          disabled={!safe}
          onClick={() => onLog(recipe)}
        >
          <Icon name="plus" size={18} />
          Log this meal
        </button>
      )}
    </Dialog>
  );
}
export function LogRecipeDialog({ recipe, entry, onHide }) {
  const { user, updateUser, notify } = useApp();
  const [servings, setServings] = useState(entry?.servings || 1),
    [date, setDate] = useState(entry?.date || today()),
    [slot, setSlot] = useState(entry?.slot || recipe?.category || "Lunch"),
    [deduct, setDeduct] = useState(false),
    [error, setError] = useState("");
  if (!recipe) return null;
  const n = recipeNutrition(recipe, foods, servings),
    safe = isSafeRecipe(recipe, foods, user.profile?.allergies || []);
  function save(e) {
    e.preventDefault();
    if (!safe)
      return setError("This meal conflicts with your saved allergies.");
    if (!(servings > 0 && servings <= 10))
      return setError("Choose between 0.1 and 10 servings.");
    if (date > today())
      return setError("Food logs can only be recorded for today or earlier.");
    const planId = entry?.date === date ? entry.id : undefined;
    if (planId && user.logs.some((l) => l.planId === planId))
      return setError(
        "This planned meal is already in your food log. Edit it there.",
      );
    const id = uid();
    const pantry = deduct
      ? deductPantry(user.pantry, recipe, servings, date)
      : user.pantry;
    const used = new Map(
      user.pantry.map((batch, i) => [
        batch.id,
        batch.quantity - pantry[i].quantity,
      ]),
    );
    updateUser((u) => ({
      ...u,
      logs: [
        ...u.logs,
        {
          id,
          date,
          slot,
          name: recipe.name,
          emoji: recipe.emoji,
          recipeId: recipe.id,
          servings,
          nutrition: n,
          source: "Recipe",
          planId,
        },
      ],
      pantry: deduct
        ? deductPantry(u.pantry, recipe, servings, date)
        : u.pantry,
      shopping:
        deduct && u.shopping
          ? { ...u.shopping, needsRefresh: true }
          : u.shopping,
    }));
    notify("Meal added to your food log.", () =>
      updateUser((u) => ({
        ...u,
        logs: u.logs.filter((l) => l.id !== id),
        pantry: deduct
          ? u.pantry.map((batch) => ({
              ...batch,
              quantity: round(batch.quantity + (used.get(batch.id) || 0), 1),
            }))
          : u.pantry,
      })),
    );
    onHide();
  }
  return (
    <Dialog show onHide={onHide} title={`Log ${recipe.name}`}>
      <form onSubmit={save}>
        <div className="log-recipe-hero">
          <span>{recipe.emoji}</span>
          <div>
            <h3>{round(n.calories)} kcal</h3>
            <p>
              {round(n.protein)} g protein · {round(n.carbs)} g carbs ·{" "}
              {round(n.fat)} g fat
            </p>
          </div>
        </div>
        <div className="form-grid">
          <Field
            label="Date"
            name="log-date"
            type="date"
            value={date}
            max={today()}
            required
            onChange={(e) => setDate(e.target.value)}
          />
          <Field label="Meal" id="log-slot">
            <select
              id="log-slot"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
            >
              {["Breakfast", "Lunch", "Dinner", "Snack"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field
            label="Servings"
            name="servings"
            type="number"
            min="0.1"
            max="10"
            step="0.1"
            value={servings}
            onChange={(e) => setServings(Number(e.target.value))}
            required
          />
        </div>
        <label className="check-label">
          <input
            type="checkbox"
            checked={deduct}
            onChange={(e) => setDeduct(e.target.checked)}
          />
          Deduct ingredients from my pantry
        </label>
        <p className="form-hint">
          Only food already recorded in your pantry is deducted. You can undo
          this action.
        </p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <button
          className="btn-primary full-width"
          disabled={!safe}
          type="submit"
        >
          <Icon name="check" size={18} />
          Confirm meal
        </button>
      </form>
    </Dialog>
  );
}
