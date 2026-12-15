import { ingredientIcon } from "../../data/ingredientIcons";
import { useEffect, useState } from "react";
import { api, post } from "../../lib/api";
import { money } from "../../lib/core";
import { useApp } from "../../context/AppContext";
import { Dialog, Field, Icon, WorkingStatus } from "../shared/UI";
import RecipeArtwork from "./RecipeArtwork";
import "./recipe-editor.css";

export default function RecipeEditor({
  recipe,
  initialServings,
  planEntry,
  onClose,
}) {
  const { mutate, notify } = useApp();
  const [ingredients, setIngredients] = useState(null);
  const [filter, setFilter] = useState("");
  const [edits, setEdits] = useState({});
  const [servings, setServings] = useState(initialServings ?? recipe.servings);
  const [preview, setPreview] = useState(null);
  const [remember, setRemember] = useState(true);
  const [apply, setApply] = useState(Boolean(planEntry));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Cancel the ingredient request when the editor closes or changes recipes.
    const controller = new AbortController();
    api(`/recipe-variations/${recipe.id}/options`, {
      signal: controller.signal,
    })
      .then(({ ingredients }) => {
        if (!controller.signal.aborted) setIngredients(ingredients);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [recipe.id]);

  async function createPreview(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setPreview(
        await post("/recipe-variations/preview", {
          recipeId: recipe.id,
          // Portion changes keep the ingredient key and send a scale factor.
          edits: Object.entries(edits)
            .filter(([, value]) => value)
            .map(([index, key]) => ({
              index: Number(index),
              key: ["half", "double"].includes(key)
                ? ingredients[index].key
                : key === "remove"
                  ? null
                  : key,
              ...(key === "half"
                ? { scale: 0.5 }
                : key === "double"
                  ? { scale: 2 }
                  : {}),
            })),
          servings: Number(servings),
          ...(planEntry ? { planId: planEntry.id } : {}),
        }),
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      await mutate("/recipe-variations/save", {
        draft: preview.draft,
        remember,
        applyToPlan: apply,
      });
      notify(
        apply ? "Meal and shopping list updated." : "Recipe variation saved.",
      );
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const subtotal = (value) => (value == null ? "Unavailable" : money(value));

  return (
    <Dialog
      show
      onHide={() => !busy && onClose()}
      title="Customize with AI"
      wide
      scrollable
    >
      <div className="recipe-editor-heading">
        <div>
          <RecipeArtwork recipe={recipe} />
        </div>
        <section>
          <h3>{recipe.name}</h3>
          <p>
            {recipe.nutrition.calories} kcal · {recipe.nutrition.protein} g
            protein per serving
          </p>
        </section>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <WorkingStatus mascot>
          {preview
            ? "Saving your changes…"
            : "Bamboo is checking how the changes cook together…"}
        </WorkingStatus>
      )}
      {!preview ? (
        <form className="recipe-editor" onSubmit={createPreview}>
          {!ingredients && !error && (
            <WorkingStatus>Checking catalogue alternatives…</WorkingStatus>
          )}
          {ingredients && (
            <>
              <p>
                Adjust any amount, leave an ingredient out, or choose a priced
                substitute. Bamboo checks the combined changes before you save.
              </p>
              <div className="recipe-editor-controls">
                <Field
                  label="Servings"
                  name="variation-servings"
                  required
                  type="number"
                  min=".1"
                  max="30"
                  step="any"
                  value={servings}
                  onChange={(event) => setServings(event.target.value)}
                />
                <Field
                  label="Find substitutes"
                  type="search"
                  name="substitute-search"
                  placeholder="Search by ingredient name"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
              </div>
              {ingredients.map((item, index) => {
                const selectId = `variation-ingredient-${index}`;
                return (
                  <Field
                    key={selectId}
                    label={`${ingredientIcon(item)} ${item.name} · ${item.quantity} ${item.unit}`}
                    id={selectId}
                  >
                    <select
                      id={selectId}
                      value={edits[index] ?? ""}
                      disabled={busy}
                      onChange={(event) =>
                        setEdits({ ...edits, [index]: event.target.value })
                      }
                    >
                      <option value="">Keep original</option>
                      <option value="half">
                        Use half · {item.quantity / 2} {item.unit}
                      </option>
                      <option value="double">
                        Use double · {item.quantity * 2} {item.unit}
                      </option>
                      {item.removable && (
                        <option value="remove">
                          Leave this ingredient out
                        </option>
                      )}
                      {item.alternatives
                        .filter(
                          (option) =>
                            option.key === edits[index] ||
                            option.name
                              .toLowerCase()
                              .includes(filter.trim().toLowerCase()),
                        )
                        .map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.suggested ? "Suggested · " : ""}
                            {ingredientIcon(option)} {option.name} ·{" "}
                            {option.pantry
                              ? `${option.pantry} ${option.unit} on hand`
                              : `${subtotal(option.checkout)} estimated checkout`}
                          </option>
                        ))}
                    </select>
                  </Field>
                );
              })}
              {ingredients.every((_, i) => edits[i] === "remove") && (
                <p role="status">Keep at least one ingredient.</p>
              )}
              <div className="action-row">
                <button
                  className="btn-primary"
                  disabled={
                    busy ||
                    !Object.values(edits).some(Boolean) ||
                    ingredients.every((_, i) => edits[i] === "remove")
                  }
                >
                  Check changes <Icon name="spark" size={16} />
                </button>
                <button
                  className="btn-soft"
                  type="button"
                  disabled={busy}
                  onClick={() => setEdits({})}
                >
                  Reset ingredients
                </button>
              </div>
            </>
          )}
        </form>
      ) : (
        <div className="recipe-editor-result">
          <p>{preview.explanation}</p>
          <ul>
            {preview.changes.map((change, i) => (
              <li key={i}>
                {change.from} →{" "}
                {change.to
                  ? `${change.to} · ${change.amount} ${change.unit}`
                  : "Removed"}
              </li>
            ))}
          </ul>
          <table className="recipe-editor-compare">
            <thead>
              <tr>
                <th scope="col">Estimate</th>
                <th scope="col">Original</th>
                <th scope="col">Edited</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries({
                calories: "kcal per serving",
                protein: "Protein per serving",
                carbs: "Carbs per serving",
                fat: "Fat per serving",
              }).map(([key, label]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{recipe.nutrition[key]}</td>
                  <td>{preview.variation.nutrition[key]}</td>
                </tr>
              ))}
              {Object.entries({
                servingCost: "Ingredient cost per serving",
                checkout: "Additional checkout",
                pantrySavings: "Pantry savings",
              }).map(([key, label]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{subtotal(preview.previous[key])}</td>
                  <td>{subtotal(preview.current[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details>
            <summary>Revised cooking steps</summary>
            <ol>
              {preview.variation.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </details>
          <label className="check-label">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />{" "}
            Save to My variations
          </label>
          {planEntry && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={apply}
                onChange={(event) => setApply(event.target.checked)}
              />{" "}
              Update this planned meal and its shopping list
            </label>
          )}
          <div className="action-row">
            <button
              className="btn-primary"
              type="button"
              disabled={busy || (!remember && !apply)}
              onClick={save}
            >
              Confirm changes
            </button>
            <button
              className="btn-soft"
              type="button"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setError("");
              }}
            >
              Continue editing
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
