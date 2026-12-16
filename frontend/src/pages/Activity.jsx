import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Dialog,
  Field,
  ProgressLine,
  Empty,
  Pill,
} from "../components/shared/UI";
import {
  activityTypes,
  activityCalories,
  activityWeight,
  addDays,
  weekStart,
  stepDistance,
  today,
  niceDate,
  uid,
} from "../lib/core";
import "./activity.css";
export default function Activity() {
  const { user, updateUser, notify } = useApp();
  const location = useLocation();
  // Use one date boundary throughout the current render.
  const currentDay = today();
  const [date, setDate] = useState(() => {
      // Use the dashboard date only if it represents a past day or today.
      const d = location.state?.date;
      return /^\d{4}-\d\d-\d\d$/.test(d) &&
        d <= currentDay &&
        Number.isFinite(Date.parse(d))
        ? d
        : currentDay;
    }),
    [form, setForm] = useState(null),
    [stepsOpen, setStepsOpen] = useState(false),
    [steps, setSteps] = useState("");
  // Read the day's recorded total independently of workout entries.
  const daySteps = user.stepLogs.find((s) => s.date === date)?.steps || 0,
    rows = user.activities.filter((a) => a.date === date),
    stepGoal = user.profile?.stepGoal || 8000,
    // Anchor the chart to the selected week's Monday, even for earlier dates.
    monday = weekStart(date),
    week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)),
    height = user.profile?.height,
    // Use the activity date for weight estimates when editing older entries.
    weight = activityWeight(user, form?.date || date, form?.weight),
    isCustom = form?.type === "other",
    // Keep unreported custom calories distinct from zero.
    calories = isCustom
      ? form.manualEnergy !== "" && form.manualEnergy != null
        ? Number(form.manualEnergy)
        : null
      // Leave energy unknown when the estimate lacks a weight.
      : weight
        ? activityCalories(form?.type, weight, form?.minutes)
        : null;
  // Prevent future dates from becoming the active activity log.
  function setDay(next) {
    if (next && next <= currentDay) setDate(next);
  }
  function saveActivity(e) {
    e.preventDefault();
    const entry = {
      // An edited activity can move to a different journal day.
      date: form.date,
      type: form.type,
      minutes: Number(form.minutes),
      notes: (form.notes || "").trim(),
      // Reuse the ID so editing a workout keeps its identity.
      id: form.id || uid(),
      calories,
      weight,
      // Only custom workouts store a name and manual calorie input.
      ...(isCustom && {
        name: form.name.trim(),
        manualEnergy: form.manualEnergy ?? "",
      }),
    };
    // Match edits by ID so repeated activities stay separate.
    updateUser((u) => ({
      ...u,
      activities: form.id
        ? u.activities.map((a) => (a.id === form.id ? entry : a))
        : [...u.activities, entry],
    }));
    // Follow an edited activity if its date changed.
    setDate(entry.date);
    notify("Activity saved.");
    setForm(null);
  }
  return (
    <>
      <PageHeading
        title="Activity tracker"
        description="Track daily steps, activity time and active calories."
        action={
          <button
            className="btn-primary"
            onClick={() =>
              // Prefill a walk using the selected calendar day.
              setForm({ date, type: "walk", minutes: 30, notes: "" })
            }
          >
            <Icon name="plus" size={18} />
            Log activity
          </button>
        }
      />
      <section className="panel tracker-week" aria-label="Activity calendar">
        <div className="tracker-calendar-heading">
          <h2>{niceDate(date, { weekday: "long", month: "long" })}</h2>
          <div className="tracker-calendar-tools">
            {date !== currentDay && (
              <button
                className="text-button"
                // Return through the same date guard used for week navigation.
                onClick={() => setDay(currentDay)}
              >
                Today
              </button>
            )}
            <label>
              <span className="visually-hidden">Choose an activity date</span>
              <input
                type="date"
                value={date}
                max={currentDay}
                onChange={(e) => setDay(e.target.value)}
              />
            </label>
            <button
              className="icon-btn"
              aria-label="Previous activity week"
              onClick={() => setDay(addDays(date, -7))}
            >
              <Icon name="chevron" style={{ transform: "rotate(180deg)" }} />
            </button>
            <button
              className="icon-btn"
              aria-label="Next activity week"
              // Prevent navigation beyond the current activity week.
              disabled={monday === weekStart(currentDay)}
              onClick={() => {
                const next = addDays(date, 7);
                // Moving forward a week can land beyond today.
                setDay(next > currentDay ? currentDay : next);
              }}
            >
              <Icon name="chevron" />
            </button>
          </div>
        </div>
        <div className="tracker-days">
          {/* Build the bar and its accessible label from the same daily record. */}
          {week.map((d) => {
            const log = user.stepLogs.find((s) => s.date === d);
            const label = `${niceDate(d, { weekday: "long" })}, ${log ? log.steps.toLocaleString() + " steps" : "no step entry"}`;
            return (
              <button
                key={d}
                aria-pressed={d === date}
                // Announce step totals with the calendar date.
                aria-label={label}
                title={label}
                disabled={d > currentDay}
                onClick={() => setDay(d)}
              >
                <span>
                  {new Date(d + "T12:00Z").toLocaleDateString("en-GB", {
                    weekday: "short",
                    timeZone: "UTC",
                  })}
                </span>
                <strong>{Number(d.slice(-2))}</strong>
                <i aria-hidden="true">
                  <span
                    style={{
                      // Cap the visual bar without reducing the recorded step count.
                      width: `${Math.min(100, ((log?.steps || 0) * 100) / stepGoal)}%`,
                    }}
                  />
                </i>
              </button>
            );
          })}
        </div>
      </section>
      <div className="activity-overview">
        <section className="panel steps-hero tracker-steps">
          <div>
            <span className="tracker-step-label">
              <Icon name="steps" size={18} /> Daily steps
            </span>
            <h2>{daySteps.toLocaleString()}</h2>
            <p>of {stepGoal.toLocaleString()} steps</p>
            <ProgressLine value={daySteps} max={stepGoal} />
            <button
              className="btn-primary"
              onClick={() => {
                // Seed the editor with the selected day's existing count.
                setSteps(
                  user.stepLogs.find((s) => s.date === date)?.steps ?? "",
                );
                // Initialize the step draft before displaying its editor.
                setStepsOpen(true);
              }}
            >
              <Icon name="edit" size={16} />
              Update steps
            </button>
          </div>
          {height && (
            <span className="tracker-distance">
              <strong>{stepDistance(daySteps, height)}</strong> km est.
            </span>
          )}
        </section>
        <section className="panel activity-number">
          <span className="icon-tile">
            <Icon name="fire" />
          </span>
          <strong>
            {rows
              .reduce((n, a) => n + (Number(a.calories) || 0), 0)
              .toLocaleString()}{" "}
            <small>kcal</small>
          </strong>
          <h3>Active energy</h3>
          <p>
            {rows.some((a) => a.calories == null)
              ? "Includes only entries with a calorie value."
              : "From activities with an estimate or device reading."}
          </p>
        </section>
        <section className="panel activity-number">
          <span className="icon-tile">
            <Icon name="clock" />
          </span>
          <strong>
            {rows.reduce((n, a) => n + Number(a.minutes), 0)} <small>min</small>
          </strong>
          <h3>Active time</h3>
          <p>
            {rows.length} activit{rows.length === 1 ? "y" : "ies"} logged
          </p>
        </section>
      </div>
      <div className="note-box">
        <Icon name="info" />
        <span>
          Log a timed activity for an active calorie estimate. Daily steps are
          tracked separately to avoid counting a walk twice.
        </span>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h2>Activity log</h2>
          <Pill tone="neutral">{niceDate(date)}</Pill>
        </div>
        {rows.length ? (
          rows.map((a) => {
            const type =
              activityTypes.find((t) => t.id === a.type) ||
              activityTypes.at(-1);
            // Prefer a member's custom label over the category name.
            const name = a.name || type.name;
            return (
              <div className="activity-row" key={a.id}>
                <span className="activity-emoji">{type.emoji}</span>
                <div>
                  <h3>{name}</h3>
                  <p>
                    {a.minutes} minutes{a.notes ? ` · ${a.notes}` : ""}
                  </p>
                </div>
                <strong>
                  {a.calories != null ? `${a.calories} kcal` : "—"}
                  <small>
                    {a.calories == null
                      ? "No energy logged"
                      : a.type === "other"
                        ? "Entered manually"
                        : "Estimated"}
                  </small>
                </strong>
                <button
                  className="icon-btn"
                  aria-label={`Edit ${name}`}
                  // Handle legacy activity types when reconstructing the edit form.
                  onClick={() =>
                    setForm(
                      activityTypes.some((t) => t.id === a.type)
                        ? a
                        : {
                            ...a,
                            type: "other",
                            name,
                            // Preserve a recorded zero when reopening custom activities.
                            manualEnergy: a.calories ?? "",
                          },
                    )
                  }
                >
                  <Icon name="edit" size={17} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Delete ${name}`}
                  onClick={() => {
                    updateUser((u) => ({
                      ...u,
                      // Remove one occurrence even when the same activity repeats.
                      activities: u.activities.filter((x) => x.id !== a.id),
                    }));
                    notify("Activity removed.", () =>
                      updateUser((u) => ({
                        ...u,
                        // Append to the latest account state to retain activities added since opening the form.
                        activities: [...u.activities, a],
                      })),
                    );
                  }}
                >
                  <Icon name="trash" size={17} />
                </button>
              </div>
            );
          })
        ) : (
          <Empty
            emoji="👣"
            title="No activities logged"
            text="Use Log activity to add movement for this day."
          />
        )}
      </section>
      <details className="method-note">
        <summary>How are these estimates calculated?</summary>
        <p>
          For listed activities, Wellora estimates energy above rest using (MET
          − 1) × recorded weight in kg × duration in hours. Intensities come
          from the{" "}
          <a href="https://pacompendium.com/" target="_blank" rel="noreferrer">
            2024 Adult Compendium of Physical Activities
          </a>
          . Your individual energy use may differ.
        </p>
        <p>
          Estimated walking distance assumes a step length of 41.3% of your
          height. For an unlisted activity, you can enter your own device
          reading or leave energy blank.
        </p>
      </details>
      <Dialog
        show={!!form}
        onHide={() => setForm(null)}
        title={form?.id ? "Edit activity" : "Log activity"}
      >
        {/* Mount the editor only while a draft exists. */}
        {form && (
          <form onSubmit={saveActivity}>
            <Field label="Activity and intensity" id="activity-type">
              <select
                id="activity-type"
                value={form.type}
                // Keep entered duration when the activity type changes.
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                {activityTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.emoji} {t.name}
                  </option>
                ))}
              </select>
            </Field>
            {isCustom && (
              <Field
                name="custom-activity"
                label="Activity name"
                value={form.name || ""}
                maxLength={80}
                required
                pattern=".*\S.*"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
            <div className="form-grid">
              <Field
                label="Date"
                name="movement-date"
                type="date"
                max={today()}
                value={form.date}
                required
                // Drop the stored weight so the new date gets a fresh lookup.
                onChange={(e) =>
                  setForm({ ...form, date: e.target.value, weight: undefined })
                }
              />
              <Field
                label="Duration (minutes)"
                name="duration"
                type="number"
                min="1"
                max="720"
                // Duration drives the estimate for supported activities.
                value={form.minutes}
                required
                onChange={(e) => setForm({ ...form, minutes: e.target.value })}
              />
            </div>
            <Field
              label="Notes (optional)"
              name="activity-notes"
              maxLength="200"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
            {/* Custom activities lack a standard intensity for energy estimates. */}
            {isCustom && (
              <Field
                name="manual-energy"
                label="Active calories from your device (optional)"
                type="number"
                min="0"
                max="20000"
                step="1"
                value={form.manualEnergy ?? ""}
                onChange={(e) =>
                  // Preserve blank input until custom energy is submitted.
                  setForm({ ...form, manualEnergy: e.target.value })
                }
              />
            )}
            <div className="activity-estimate">
              <Icon name="fire" />
              <strong>
                {calories === null ? "No energy recorded" : `${calories} kcal`}
              </strong>
              {!isCustom && weight != null && (
                <span>estimated active energy · {weight} kg</span>
              )}
            </div>
            <button className="btn-primary full-width" type="submit">
              Save activity <Icon name="check" />
            </button>
          </form>
        )}
      </Dialog>
      <Dialog
        show={stepsOpen}
        onHide={() => setStepsOpen(false)}
        title="Update daily steps"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateUser((u) => ({
              ...u,
              stepLogs: [
                ...u.stepLogs.filter((s) => s.date !== date),
                {
                  id: u.stepLogs.find((s) => s.date === date)?.id || uid(),
                  date,
                  steps: Number(steps),
                },
              ],
            }));
            // Close the step editor after dispatching the daily update.
            setStepsOpen(false);
            notify("Daily step total updated.");
          }}
        >
          <Field
            label={`Total steps for ${niceDate(date)}`}
            name="steps"
            type="number"
            min="0"
            max="100000"
            step="1"
            value={steps}
            required
            onChange={(e) => setSteps(e.target.value)}
          />
          <p className="form-hint">
            This replaces the daily total, so you can safely update it from your
            phone or watch.
          </p>
          <button className="btn-primary full-width" type="submit">
            Save steps
          </button>
        </form>
      </Dialog>
    </>
  );
}
