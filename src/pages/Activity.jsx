import { useState } from "react";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Dialog,
  Field,
  ProgressLine,
  Empty,
  Pill,
} from "../components/UI";
import {
  activityTypes,
  activityCalories,
  stepDistance,
  today,
  niceDate,
  uid,
  round,
} from "../lib/core";
export default function Activity() {
  const { user, updateUser, notify } = useApp();
  const [date, setDate] = useState(today()),
    [form, setForm] = useState(null),
    [stepsOpen, setStepsOpen] = useState(false),
    [steps, setSteps] = useState(0);
  const daySteps = user.stepLogs.find((s) => s.date === date)?.steps || 0,
    rows = user.activities.filter((a) => a.date === date),
    weight = user.profile?.weight || 75,
    height = user.profile?.height || 170;
  function saveActivity(e) {
    e.preventDefault();
    const entry = {
      ...form,
      id: form.id || uid(),
      calories: activityCalories(form.type, weight, form.minutes),
      weight,
    };
    updateUser((u) => ({
      ...u,
      activities: form.id
        ? u.activities.map((a) => (a.id === form.id ? entry : a))
        : [...u.activities, entry],
    }));
    notify("Activity saved. A little movement counts.");
    setForm(null);
  }
  return (
    <>
      <PageHeading
        eyebrow="MOVE IN YOUR OWN WAY"
        title="Every step is something."
        description="A walk, a swim, a session at the gym. Keep a little record of it all."
        action={
          <button
            className="btn-primary"
            onClick={() =>
              setForm({ date, type: "walk", minutes: 30, notes: "" })
            }
          >
            <Icon name="plus" size={18} />
            Log activity
          </button>
        }
      />
      <div className="activity-date">
        <label htmlFor="activity-date">Your activity for</label>
        <input
          id="activity-date"
          type="date"
          value={date}
          max={today()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </div>
      <div className="activity-overview">
        <section className="steps-hero">
          <div>
            <Pill>ONE STEP AT A TIME</Pill>
            <h2>
              {daySteps.toLocaleString()}
              <span>steps</span>
            </h2>
            <p>
              of your {(user.profile?.stepGoal || 8000).toLocaleString()} daily
              goal
            </p>
            <ProgressLine
              value={daySteps}
              max={user.profile?.stepGoal || 8000}
            />
            <button
              className="btn-primary"
              onClick={() => {
                setSteps(daySteps);
                setStepsOpen(true);
              }}
            >
              <Icon name="edit" size={16} />
              Update steps
            </button>
          </div>
          <div className="shoe-art" aria-hidden="true">
            👟<span>✦</span>
          </div>
        </section>
        <section className="panel activity-number">
          <span className="icon-tile">
            <Icon name="fire" />
          </span>
          <strong>
            {rows.reduce((n, a) => n + a.calories, 0)} <small>kcal</small>
          </strong>
          <h3>Estimated active energy</h3>
          <p>
            From your logged activities.
            <br />
            Kept separate from food targets.
          </p>
        </section>
        <section className="panel activity-number">
          <span className="icon-tile">
            <Icon name="clock" />
          </span>
          <strong>
            {rows.reduce((n, a) => n + Number(a.minutes), 0)} <small>min</small>
          </strong>
          <h3>Time for yourself</h3>
          <p>
            {rows.length} activit{rows.length === 1 ? "y" : "ies"} logged
            <br />
            at your own pace.
          </p>
        </section>
      </div>
      <div className="note-box">
        <Icon name="info" />
        <span>
          Steps are a daily total. Log a timed walk to estimate its calories.
          Step counts don’t add a second calorie estimate, so the same walk
          isn’t counted twice.
        </span>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h2>Your movement journal</h2>
          <Pill tone="neutral">{niceDate(date)}</Pill>
        </div>
        {rows.length ? (
          rows.map((a) => {
            const type = activityTypes.find((t) => t.id === a.type);
            return (
              <div className="activity-row" key={a.id}>
                <span className="activity-emoji">{type.emoji}</span>
                <div>
                  <h3>{type.name}</h3>
                  <p>
                    {a.minutes} minutes{a.notes ? ` · ${a.notes}` : ""}
                  </p>
                </div>
                <strong>
                  {a.calories}
                  <small> kcal estimated</small>
                </strong>
                <button
                  className="icon-btn"
                  aria-label={`Edit ${type.name}`}
                  onClick={() => setForm(a)}
                >
                  <Icon name="edit" size={17} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Delete ${type.name}`}
                  onClick={() => {
                    updateUser((u) => ({
                      ...u,
                      activities: u.activities.filter((x) => x.id !== a.id),
                    }));
                    notify("Activity removed.", () =>
                      updateUser((u) => ({
                        ...u,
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
            emoji="🌿"
            title="Move when it feels right"
            text="Your logged walks and activities will appear here. Rest days count as looking after yourself, too."
          />
        )}
      </section>
      <details className="method-note">
        <summary>How are these estimates calculated?</summary>
        <p>
          Active calories use (MET − 1) × your current weight in kg × duration
          in hours. Each activity has a fixed intensity from the{" "}
          <a href="https://pacompendium.com/" target="_blank" rel="noreferrer">
            2024 Adult Compendium of Physical Activities
          </a>
          . This removes the resting-energy component. These are rough
          estimates, not measurements of your individual calorie burn.
        </p>
        <p>
          Your height is used only for a rough walking-distance estimate:{" "}
          {stepDistance(daySteps, height)} km at an assumed step length of 41.3%
          of height. Your real stride may differ. This estimate is not used to
          add calories. The adult MET values are less suitable for adults over
          60 or people with conditions affecting movement.
        </p>
      </details>
      <Dialog
        show={!!form}
        onHide={() => setForm(null)}
        title={form?.id ? "Edit your activity" : "Log a little movement"}
      >
        {form && (
          <form onSubmit={saveActivity}>
            <Field label="Activity and intensity" id="activity-type">
              <select
                id="activity-type"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                {activityTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.emoji} {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-grid">
              <Field
                label="Date"
                name="movement-date"
                type="date"
                max={today()}
                value={form.date}
                required
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
              <Field
                label="Duration (minutes)"
                name="duration"
                type="number"
                min="1"
                max="720"
                value={form.minutes}
                required
                onChange={(e) =>
                  setForm({ ...form, minutes: Number(e.target.value) })
                }
              />
            </div>
            <Field
              label="Notes (optional)"
              name="activity-notes"
              maxLength="200"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
            <div className="activity-estimate">
              <Icon name="fire" />
              <strong>
                {activityCalories(form.type, weight, form.minutes)} kcal
              </strong>
              <span>estimated active energy · {weight} kg</span>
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
        title="Your steps today"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateUser((u) => ({
              ...u,
              stepLogs: [
                ...u.stepLogs.filter((s) => s.date !== date),
                { id: uid(), date, steps: Number(steps) },
              ],
            }));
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
            onChange={(e) => setSteps(Number(e.target.value))}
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
