import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { post } from "../../lib/api";
import { money, today } from "../../lib/core";
import { Field } from "../shared/UI";

export default function PlaceVariation({ recipe, onSaved }) {
  const { user, mutate, notify } = useApp();
  const [date, setDate] = useState(today);
  // Start with the dish's suggested meal category.
  const [slot, setSlot] = useState(recipe.category);
  const [servings, setServings] = useState(1);
  // Keep the proposed placement separate from the saved variation.
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Both date and meal slot determine whether a placement conflicts.
  const occupied = user.plan.find(
    (entry) => entry.date === date && entry.slot === slot,
  );

  // Review the effect on the plan before applying a saved recipe edit.
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    // Build the same placement parameters for preview and confirmation.
    const input = {
      date,
      slot,
      // Convert the serving input to a number before pricing.
      servings: Number(servings),
      recipeId: recipe.id,
      // Keep the edited recipe distinct from its catalogue original.
      variantId: recipe.variantId,
    };
    try {
      // Stop here so the first click cannot also apply the quote.
      // The first submit previews the basket before saving.
      if (!preview) {
        // Pricing a variation here leaves the stored week unchanged.
        setPreview(await post("/planner/entry/preview", input));
        return;
      }
      await mutate("/planner/entry", {
        ...input,
        // Confirm against the same journal state used for pricing.
        revision: preview.revision,
        // Check for price changes independently of plan edits.
        checkoutVersion: preview.checkoutVersion,
      });
      notify("Meal plan and shopping list updated.");
      onSaved();
    } catch (err) {
      // A conflicting edit invalidates the previous quote.
      if (err.status === 409) setPreview(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="personal-recipe-list">
      <summary>Plan my version</summary>
      <form className="recipe-editor" onSubmit={submit}>
        <fieldset disabled={busy}>
          <Field
            label="Meal date"
            name="variant-date"
            type="date"
            required
            min={today()}
            // Keep the target day independent of the recipe itself.
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              // Changing the destination invalidates the previous estimate.
              setPreview(null);
            }}
          />
          <Field label="Meal" id="variant-slot">
            <select
              id="variant-slot"
              value={slot}
              onChange={(event) => {
                // A new slot may displace a different meal.
                setSlot(event.target.value);
                // An earlier placement quote cannot confirm a newly edited choice.
                setPreview(null);
              }}
            >
              {["Breakfast", "Lunch", "Dinner", "Snack"].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field
            label="Servings"
            name="variant-servings"
            type="number"
            required
            min=".1"
            step="any"
            max="30"
            value={servings}
            onChange={(event) => {
              setServings(event.target.value);
              // A different portion can change how many packs are needed.
              setPreview(null);
            }}
          />
        </fieldset>
        {/* Warn about replacement even if the old snapshot is missing. */}
        {occupied && (
          <p className="form-hint">
            This would replace{" "}
            {occupied.snapshot?.name ||
              "the meal already planned for this slot"}
            .
          </p>
        )}
        {preview && (
          <p role="status">
            Updated weekly checkout{" "}
            <strong>{money(preview.quote.totals.total)}</strong>
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn-soft" disabled={busy}>
          {preview ? "Confirm meal" : "Preview checkout"}
        </button>
      </form>
    </details>
  );
}
