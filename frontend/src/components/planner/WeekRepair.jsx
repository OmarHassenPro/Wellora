import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { post } from "../../lib/api";
import { money, niceDate, round, today } from "../../lib/core";
import { Dialog, Field, Icon, WorkingStatus } from "../shared/UI";
import "../shared/meal-feedback.css";

const reasons = [
  ["missed", "I skipped this meal"],
  ["out", "I'm eating out"],
  ["quick", "I only have 15 minutes"],
];

function estimatedTotal({ total, estimated }, paid) {
  // A partial estimate must leave unpriced items visible.
  return total === null
    ? `${money(estimated + paid)} known + unpriced items`
    : money(total);
}

export default function WeekRepair({ meals, onClose }) {
  const { mutate, notify } = useApp();
  const [id, setId] = useState(meals[0].id);
  const [reason, setReason] = useState("missed");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const quickAvailable = meals.find((meal) => meal.id === id)?.date >= today();

  function updateMeal(nextId) {
    setId(nextId);
    setPreview(null);
    setError("");
    // Past meals cannot use the quick replacement option.
    if (
      reason === "quick" &&
      meals.find((meal) => meal.id === nextId)?.date < today()
    )
      setReason("missed");
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!preview) {
        setPreview(await post("/planner/repair/preview", { id, reason }));
      } else {
        await mutate("/planner/repair", {
          id,
          reason,
          revision: preview.revision,
          checkoutVersion: preview.checkoutVersion,
        });
        notify("Meal plan and shopping list updated.");
        onClose();
      }
    } catch (err) {
      if (err.status === 409) setPreview(null);
      setError(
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
              value={id}
              disabled={busy}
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
