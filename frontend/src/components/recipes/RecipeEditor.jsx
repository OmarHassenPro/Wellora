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
  // Keep edits independently of the search filter so hidden ingredients retain their changes.
  const [edits, setEdits] = useState({});
  const [servings, setServings] = useState(initialServings ?? recipe.servings);
  // Keep the server quote separate from unsaved selections.
  const [preview, setPreview] = useState(null);
  const [remember, setRemember] = useState(true);
  const [apply, setApply] = useState(Boolean(planEntry));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Load substitution choices for this recipe before preparing a preview.
  useEffect(() => {
    // Cancel the ingredient request when the editor closes or changes recipes.
    const controller = new AbortController();
    api(`/recipe-variations/${recipe.id}/options`, {
      signal: controller.signal,
    })
      .then(({ ingredients }) => {
        // Ignore ingredient results from a previous editor session.
        if (!controller.signal.aborted) setIngredients(ingredients);
      })
      .catch((err) => {
        // Avoid showing errors from a closed editor.
        if (!controller.signal.aborted) setError(err.message);
      });
    // Cancel the options lookup when switching recipes or closing the editor.
    return () => controller.abort();
  }, [recipe.id]);

  // Prepare the proposed edits before saving a variation.
  async function createPreview(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      // Use the server's proposed recipe before committing edits.
      setPreview(
        await post("/recipe-variations/preview", {
          recipeId: recipe.id,
          // Portion changes keep the ingredient key and send a scale factor.
          edits: Object.entries(edits)
            // Send only ingredients that have an edit selected.
            .filter(([, value]) => value)
            .map(([index, key]) => ({
              // Object keys arrive as strings even for numeric row indices.
              index: Number(index),
              // Keep scaling, removal and replacement distinct in the preview request.
              key: ["half", "double"].includes(key)
                ? ingredients[index].key
                : key === "remove"
                  ? null
                  : key,
              // Only portion edits carry a multiplier.
              ...(key === "half"
                ? { scale: 0.5 }
                : key === "double"
                  ? { scale: 2 }
                  : {}),
            })),
          // Convert the field's text value before passing it to numeric API validation.
          servings: Number(servings),
          ...(planEntry ? { planId: planEntry.id } : {}),
        }),
      );
    } catch (err) {
      // Retain ingredient selections when the preview fails.
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  // Send back the signed draft that corresponds to the reviewed changes.
  async function save() {
    // Lock edit controls while applying the signed draft.
    setBusy(true);
    setError("");
    try {
      await mutate("/recipe-variations/save", {
        // Send the signed preview draft when applying the changes.
        draft: preview.draft,
        // Remembering a variation is independent of updating this plan.
        remember,
        // Apply the variation to the plan only when the member selects that option.
        applyToPlan: apply,
      });
      notify(
        apply ? "Meal and shopping list updated." : "Recipe variation saved.",
      );
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      // Release the editor for a retry after failure.
      setBusy(false);
    }
  }
  // Keep a missing price distinct from a free ingredient.
  // Keep an unpriced ingredient distinguishable from a zero-cost ingredient.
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
                  // Filter available rows without clearing existing edits.
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
              </div>
              {ingredients.map((item, index) => {
                // Give repeated ingredients separate accessible controls.
                const selectId = `variation-ingredient-${index}`;
                return (
                  <Field
                    key={selectId}
                    label={`${ingredientIcon(item)} ${item.name} · ${item.quantity} ${item.unit}`}
                    id={selectId}
                  >
                    <select
                      id={selectId}
                      // Treat an absent edit as the original ingredient.
                      value={edits[index] ?? ""}
                      disabled={busy}
                      onChange={(event) =>
                        // Change only the selected ingredient's instruction.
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
                  // Require at least one meaningful edit before previewing.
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
              // Remembering a change does not automatically schedule it.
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
                // Apply only when the user explicitly opts in.
                onChange={(event) => setApply(event.target.checked)}
              />{" "}
              Update this planned meal and its shopping list
            </label>
          )}
          <div className="action-row">
            <button
              className="btn-primary"
              type="button"
              // A variation needs a save destination or a plan entry.
              disabled={busy || (!remember && !apply)}
              onClick={save}
            >
              Confirm changes
            </button>
            <button
              className="btn-soft"
              type="button"
              disabled={busy}
              // Return to the edit list without discarding the selections.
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
