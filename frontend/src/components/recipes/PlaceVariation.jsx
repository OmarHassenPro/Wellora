import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { post } from "../../lib/api";
import { money, today } from "../../lib/core";
import { Field } from "../shared/UI";

export default function PlaceVariation({ recipe, onSaved }) {
  const { user, mutate, notify } = useApp();
  const [date, setDate] = useState(today);
  const [slot, setSlot] = useState(recipe.category);
  const [servings, setServings] = useState(1);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const occupied = user.plan.find(
    (entry) => entry.date === date && entry.slot === slot,
  );

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const input = {
      date,
      slot,
      servings: Number(servings),
      recipeId: recipe.id,
      variantId: recipe.variantId,
    };
    try {
      // The first submit previews the basket before saving.
      if (!preview) {
        setPreview(await post("/planner/entry/preview", input));
        return;
      }
      await mutate("/planner/entry", {
        ...input,
        revision: preview.revision,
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
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setPreview(null);
            }}
          />
          <Field label="Meal" id="variant-slot">
            <select
              id="variant-slot"
              value={slot}
              onChange={(event) => {
                setSlot(event.target.value);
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
              setPreview(null);
            }}
          />
        </fieldset>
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
