import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { post } from "../../lib/api";
import { money, niceDate, round, today } from "../../lib/core";
import { Dialog, Field, Icon, WorkingStatus } from "../shared/UI";
import "../shared/meal-feedback.css";

// Reason keys must match the repair endpoint.
const reasons = [
  ["missed", "I skipped this meal"],
  ["out", "I'm eating out"],
  ["quick", "I only have 15 minutes"],
];

// A partial estimate can include paid items while other prices are unknown.
function estimatedTotal({ total, estimated }, paid) {
  // A partial estimate must leave unpriced items visible.
  return total === null
    // Include prior purchases in the known portion of the bill.
    ? `${money(estimated + paid)} known + unpriced items`
    : money(total);
}

export default function WeekRepair({ meals, onClose }) {
  const { mutate, notify } = useApp();
  const [id, setId] = useState(meals[0].id);
  const [reason, setReason] = useState("missed");
  // A missing preview makes the next submit a quote request.
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A missing meal ID also disables quick swaps.
  const quickAvailable = meals.find((meal) => meal.id === id)?.date >= today();

  // Changing the source meal invalidates the previous repair proposal.
  function updateMeal(nextId) {
    // Discard the old quote when the member chooses a different meal.
    setId(nextId);
    setPreview(null);
    // Clear errors belonging to the previous meal.
    setError("");
    // Past meals cannot use the quick replacement option.
    if (
      reason === "quick" &&
      meals.find((meal) => meal.id === nextId)?.date < today()
    )
      // Reset a hidden choice so it cannot be submitted.
      setReason("missed");
  }

  // Keep a proposed repair separate from the saved schedule until confirmation.
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      // Preview the price change on the first submit and save it on confirmation.
      if (!preview) {
        setPreview(await post("/planner/repair/preview", { id, reason }));
      } else {
        // Apply the exact repair that the member reviewed.
        await mutate("/planner/repair", {
          id,
          // Check for plan edits since the preview was calculated.
          reason,
          // Check basket pricing independently of the journal revision.
          revision: preview.revision,
          // Echo the reviewed checkout identifier so the server can detect a price change.
          checkoutVersion: preview.checkoutVersion,
        });
        notify("Meal plan and shopping list updated.");
        onClose();
      }
    } catch (err) {
      // Choose a new preview if the plan changed before confirmation.
      if (err.status === 409) setPreview(null);
      setError(
        // Show the cheapest known checkout total when no replacement fits the budget.
        err.details?.shortfall
          ? `The least expensive change would bring checkout to ${money(err.details.knownCost)}. Try another meal or increase your budget.`
          : err.message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      show
      wide
      scrollable
      title="Save my week"
      onHide={() => !busy && onClose()}
    >
      <form onSubmit={submit} className="week-repair">
        <p>
          Change a meal and see how it affects the rest of the week and your
          shopping list.
        </p>
        <div className="week-repair-fields">
          <Field label="Which meal changed?" id="repair-meal">
            <select
              id="repair-meal"
              // Use entry IDs because dishes can repeat.
              value={id}
              disabled={busy}
              // Changing meals also checks whether the reason still applies.
              onChange={(event) => updateMeal(event.target.value)}
            >
              {meals.map((meal) => (
                <option key={meal.id} value={meal.id}>
                  {niceDate(meal.date, { weekday: "short" })} · {meal.slot} ·{" "}
                  {meal.snapshot.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="What happened?" id="repair-reason">
            <select
              id="repair-reason"
              value={reason}
              disabled={busy}
              onChange={(event) => {
                setReason(event.target.value);
                // A different reason needs a new cost estimate.
                setPreview(null);
                setError("");
              }}
            >
              {reasons
                .filter(([key]) => key !== "quick" || quickAvailable)
                .map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        {preview && (
          <section
            className="week-repair-preview"
            // Name the proposed changes separately from the controls.
            aria-label="Preview of your changes"
            aria-live="polite"
          >
            <div className="week-repair-totals">
              <div>
                <span>Before</span>
                <strong>{estimatedTotal(preview.before, preview.paid)}</strong>
              </div>
              <div>
                <span>After changes</span>
                <strong>{estimatedTotal(preview.after, preview.paid)}</strong>
              </div>
            </div>
            {preview.paid > 0 && (
              <p className="muted">
                {money(preview.paid)} already paid and included in both
                estimates.
              </p>
            )}
            <h3>Meals affected</h3>
            <ul className="week-repair-list">
              {preview.changes.map((row) => (
                <li key={row.id}>
                  <small>
                    {niceDate(row.date, { weekday: "short" })} · {row.slot}
                  </small>
                  <strong>{row.before}</strong>
                  <span>
                    {row.fresh
                      ? "Cook a fresh portion instead of using leftovers"
                      : row.after
                        ? `Swap to ${row.after}`
                        : "Remove from plan"}
                  </span>
                </li>
              ))}
            </ul>
            {preview.basketChanges.length ? (
              <details className="purchase-explanation">
                <summary>
                  Shopping changes ({preview.basketChanges.length})
                </summary>
                <ul className="week-repair-list">
                  {preview.basketChanges.map((row) => (
                    <li key={row.id}>
                      <strong>{row.name}</strong>
                      <span>
                        {round(row.oldUnpriced ?? row.before, 2)} {row.unit}
                        {row.oldUnpriced !== null && " unpriced"} →{" "}
                        {round(row.newUnpriced ?? row.after, 2)} {row.unit}
                        {row.newUnpriced !== null && " unpriced"}
                      </span>
                      {row.oldProduct &&
                        row.newProduct &&
                        row.oldProduct !== row.newProduct && (
                          <small>
                            {row.oldProduct} → {row.newProduct}
                          </small>
                        )}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <p className="muted">The grocery items to buy stay the same.</p>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        {busy && (
          <WorkingStatus mascot>
            {preview
              ? "Saving your changes…"
              : "Checking your pantry and basket…"}
          </WorkingStatus>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="btn-soft"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="btn-primary" disabled={busy}>
            <Icon name={preview ? "check" : "spark"} size={17} />
            {preview ? "Confirm changes" : "Preview changes"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
