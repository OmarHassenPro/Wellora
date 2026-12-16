import { useState } from "react";
import { addDays, niceDate, today, toMillimes, weekStart } from "../../lib/core";
import { Dialog, Field, WorkingStatus } from "../shared/UI";

export default function PlannerTools({
  tool,
  user,
  weeks,
  slots,
  onClose,
  onLeftover,
  onRepeat,
}) {
  // Repeat and leftover workflows share the same dialog.
  const repeat = tool.type === "repeat";
  // Offer each previous week once, newest first.
  const previous = [...new Set(user.plan.map((row) => weekStart(row.date)))]
    // Allow only completed weeks as repeat sources.
    .filter((week) => week < weekStart())
    .sort()
    .reverse();
  // A leftover uses a day relative to its source, while a repeat uses a destination week.
  const dates = repeat
    ? []
    // Offer the three days following the original meal.
    : [1, 2, 3]
        .map((n) => addDays(tool.source.date, n))
        // Drop leftover dates that have already passed.
        .filter((date) => date >= today());
  const [date, setDate] = useState(dates[0] || weeks[0]);
  // The source defaults to the most recent eligible week.
  const [source, setSource] = useState(previous[0] || "");
  const [people, setPeople] = useState(1);
  // Keep partial decimal input intact until submission.
  const [budget, setBudget] = useState("");
  // Keep fractional leftovers below a full serving.
  const [servings, setServings] = useState(Math.min(tool.unassigned || 1, 1));
  // Index occupied slots before offering a destination.
  const taken = new Set(
    user.plan.filter((row) => row.date === date).map((row) => row.slot),
  );
  // Exclude meals already scheduled on the destination day.
  const options = slots.filter((slot) => !taken.has(slot));
  // Retain the requested slot separately from the valid fallback.
  const [choice, setChoice] = useState("");
  // A date change may have made the selected slot unavailable.
  const slot = options.includes(choice) ? choice : options[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Submit the fields for the selected planner tool.
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (repeat) {
        // Let the parent quote the repeated week before applying it.
        const warning = await onRepeat({
          week: date,
          source,
          people: Number(people),
          // Convert the displayed dinar budget to integer millimes.
          weeklyBudget: toMillimes(budget),
        });
        // Keep the dialog open when the repeat preview returns a warning.
        if (warning) setError(warning);
      } else
        // Pass the source relationship through to the planner instead of creating an unrelated dish.
        await onLeftover({
          // Link leftovers to their original cooking entry.
          source: tool.source.id,
          date,
          slot,
          servings: Number(servings),
        });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      show
      title={repeat ? "Repeat a past week" : "Schedule leftovers"}
      onHide={() => !busy && onClose()}
    >
      <form onSubmit={submit}>
        {repeat ? (
          <>
            <p>
              Copy dishes into open slots and check what groceries cost today.
              Plan leftover portions again after copying.
            </p>
            <Field label="Copy from" id="repeat-source">
              <select
                id="repeat-source"
                // Keep the source week separate from the destination.
                value={source}
                onChange={(e) => setSource(e.target.value)}
                required
              >
                {!previous.length && (
                  <option value="">No past meal plans</option>
                )}
                {previous.map((week) => (
                  <option value={week} key={week}>
                    Week of {niceDate(week)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="People"
              type="number"
              name="repeat-people"
              min="1"
              max="6"
              required
              // Household size affects repeated portions.
              value={people}
              onChange={(e) => setPeople(e.target.value)}
            />
            <Field
              label="Budget (TND)"
              type="number"
              name="repeat-budget"
              min=".001"
              max="5000"
              step=".001"
              required
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </>
        ) : (
          <div>
            <p>
              {tool.source.snapshot.name} · {tool.unassigned} portions still
              available
            </p>
            <p className="form-hint">
              Schedule portions that you can chill promptly and store safely.
            </p>
          </div>
        )}
        <Field label={repeat ? "Copy to" : "Eat on"} id="plan-tool-date">
          <select
            id="plan-tool-date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          >
            {(repeat ? weeks : dates).map((day) => (
              <option value={day} key={day}>
                {niceDate(day)}
              </option>
            ))}
          </select>
        </Field>
        {!repeat && (
          <>
            <Field label="Meal slot" id="leftover-slot">
              <select
                id="leftover-slot"
                value={slot || ""}
                // Recheck availability when the destination changes.
                onChange={(e) => setChoice(e.target.value)}
              >
                {options.length ? (
                  options.map((name) => <option key={name}>{name}</option>)
                ) : (
                  <option value="">No free slots</option>
                )}
              </select>
            </Field>
            <Field
              label="Portions"
              name="leftover-servings"
              type="number"
              min=".1"
              max={tool.unassigned}
              step="any"
              required
              value={servings}
              // Convert fractional portions only at submit time.
              onChange={(e) => setServings(e.target.value)}
            />
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {busy && <WorkingStatus>Checking your meal plan…</WorkingStatus>}
        <button
          className="btn-primary"
          disabled={busy || (repeat ? !source : !slot)}
        >
          {repeat ? "Preview copied week" : "Add leftovers to plan"}
        </button>
      </form>
    </Dialog>
  );
}
