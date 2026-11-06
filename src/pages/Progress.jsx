import { useState } from "react";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Pill,
  Dialog,
  Field,
  WeightChart,
  Photo,
  Empty,
} from "../components/UI";
import {
  today,
  niceDate,
  periodKey,
  estimateTargets,
  uid,
  round,
  currentStreak,
} from "../lib/core";
import { savePhoto, removePhoto } from "../lib/photos";
export default function Progress() {
  const { user, updateUser, notify } = useApp();
  const [form, setForm] = useState(null),
    [photo, setPhoto] = useState(null),
    [removeImage, setRemoveImage] = useState(false),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [range, setRange] = useState("all"),
    [history, setHistory] = useState(false);
  const p = user.profile,
    entries = [...user.progress].sort((a, b) => a.date.localeCompare(b.date)),
    latest = entries.at(-1)?.weight || p?.weight || 0,
    start = p?.startingWeight || latest,
    delta = round(latest - start, 1);
  const badges = [
    {
      emoji: "🥗",
      name: "First good bite",
      text: "Log your first meal",
      earned: user.logs.length > 0,
    },
    {
      emoji: "👟",
      name: "Made a move",
      text: "Log an activity",
      earned: user.activities.length > 0,
    },
    {
      emoji: "🌱",
      name: "Showing up",
      text: "Keep a 3-day food log streak",
      earned: currentStreak(user.logs) >= 3,
    },
    {
      emoji: "📈",
      name: "Your own rhythm",
      text: "Complete 4 check-ins",
      earned: entries.length >= 4,
    },
  ];
  async function save(e) {
    e.preventDefault();
    setError("");
    if (
      user.progress.some(
        (x) =>
          x.id !== form.id &&
          periodKey(x.date, form.frequency) ===
            periodKey(form.date, form.frequency),
      )
    ) {
      setError(
        `You already have a check-in for this ${form.frequency === "weekly" ? "week" : "month"}. Edit the existing entry below.`,
      );
      return;
    }
    setSaving(true);
    try {
      let photoId = removeImage ? null : form.photo;
      if (photo) {
        photoId = `progress-${user.id}-${uid()}`;
        await savePhoto(photo, photoId);
      }
      const entry = {
        ...form,
        id: form.id || uid(),
        weight: Number(form.weight),
        waist: form.waist ? Number(form.waist) : null,
        photo: photoId,
      };
      updateUser((u) => {
        const progress = (
          form.id
            ? u.progress.map((x) => (x.id === form.id ? entry : x))
            : [...u.progress, entry]
        ).sort((a, b) => a.date.localeCompare(b.date));
        const current = progress.at(-1).weight,
          newProfile = { ...u.profile, weight: current };
        const changed = current !== Number(u.profile.weight),
          auto = u.profile.autoTargets && changed;
        const targets = auto ? estimateTargets(newProfile) : u.targets;
        const completed =
          (u.profile.goal === "loss" && current <= u.profile.targetWeight) ||
          (["gain", "bulk"].includes(u.profile.goal) &&
            current >= u.profile.targetWeight);
        return {
          ...u,
          progress,
          profile: newProfile,
          targets,
          targetHistory: auto
            ? [
                {
                  id: uid(),
                  date: today(),
                  reason: "Automatic update after check-in",
                  before: u.targets,
                  after: targets,
                  weight: current,
                },
                ...u.targetHistory,
              ]
            : u.targetHistory,
          goalHistory: completed
            ? u.goalHistory.map((g, i) =>
                i === u.goalHistory.length - 1
                  ? { ...g, status: "completed", completedAt: today() }
                  : g,
              )
            : u.goalHistory,
          notifications: [
            ...(auto
              ? [
                  {
                    id: uid(),
                    title: "Your targets have been updated",
                    text: `Your new starting estimate is ${targets.calories} kcal after this check-in. You can change it in Settings.`,
                    date: today(),
                    read: false,
                  },
                ]
              : []),
            {
              id: uid(),
              title: completed
                ? "A goal worth celebrating"
                : "A little progress, recorded",
              text: completed
                ? "You reached your recorded target. Set your next chapter in Settings."
                : "Your check-in is saved. Every entry tells part of your story.",
              date: today(),
              read: false,
            },
            ...u.notifications,
          ],
        };
      });
      if (form.photo && form.photo !== photoId) await removePhoto(form.photo);
      setForm(null);
      notify("Your check-in is saved.");
    } catch (err) {
      setError(err.message || "Your check-in could not be saved.");
    } finally {
      setSaving(false);
    }
  }
  function open(entry) {
    setPhoto(null);
    setRemoveImage(false);
    setError("");
    setForm(
      entry || {
        date: today(),
        frequency: p?.checkinFrequency || "weekly",
        weight: latest,
        waist: "",
        notes: "",
        photo: null,
      },
    );
  }
  const visible =
    range === "all"
      ? entries
      : entries.filter(
          (x) =>
            new Date(today()) - new Date(x.date) <= Number(range) * 86400000,
        );
  return (
    <>
      <PageHeading
        eyebrow="YOUR STORY, AT YOUR PACE"
        title="Look how far you’ve come."
        description="Progress is more than a number. Take a moment to notice it."
        action={
          <button className="btn-primary" onClick={() => open()}>
            <Icon name="plus" size={18} />
            Add check-in
          </button>
        }
      />
      <div className="metric-grid progress-metrics">
        <section className="panel metric-card">
          <span>Starting weight</span>
          <strong>
            {start.toFixed(1)} <small>kg</small>
          </strong>
          <small>A beginning, not a definition.</small>
        </section>
        <section className="panel metric-card">
          <span>Latest weight</span>
          <strong>
            {latest.toFixed(1)} <small>kg</small>
          </strong>
          <small>
            {entries.length
              ? niceDate(entries.at(-1).date)
              : "From your profile"}
          </small>
        </section>
        <section className="panel metric-card">
          <span>Change so far</span>
          <strong className="green-text">
            {delta > 0 ? "+" : ""}
            {delta.toFixed(1)} <small>kg</small>
          </strong>
          <small>Every journey has its own rhythm.</small>
        </section>
        <section className="panel metric-card">
          <span>Your current goal</span>
          <strong>
            {Number(p?.targetWeight || 0).toFixed(1)} <small>kg</small>
          </strong>
          <small>
            {p?.goal === "maintenance"
              ? "A little more balance"
              : `A goal for ${p?.targetDate ? niceDate(p.targetDate) : "your future"}`}
          </small>
        </section>
      </div>
      <section className="panel progress-chart-panel">
        <div className="panel-heading">
          <div>
            <h2>The bigger picture</h2>
            <p>Small changes add up over time.</p>
          </div>
          <div className="segmented slim">
            {[
              ["30", "Month"],
              ["90", "3 months"],
              ["all", "All time"],
            ].map(([v, t]) => (
              <button
                key={v}
                className={range === v ? "selected" : ""}
                onClick={() => setRange(v)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <WeightChart entries={visible} />
      </section>
      <div className="section-heading">
        <h2>Little wins, worth celebrating</h2>
        <Pill>
          {badges.filter((b) => b.earned).length} of {badges.length} unlocked
        </Pill>
      </div>
      <div className="achievement-grid">
        {badges.map((b) => (
          <div
            className={`achievement-card ${b.earned ? "unlocked" : ""}`}
            key={b.name}
          >
            <span>{b.emoji}</span>
            <h3>{b.name}</h3>
            <p>{b.text}</p>
            <small>{b.earned ? "✓ Unlocked" : "Keep growing"}</small>
          </div>
        ))}
      </div>
      <section className="panel checkin-history">
        <div className="panel-heading">
          <h2>Your check-in journal</h2>
          <button className="text-button" onClick={() => setHistory(true)}>
            Goal & target history <Icon name="arrow" size={15} />
          </button>
        </div>
        {entries.length ? (
          [...entries].reverse().map((x) => (
            <div className="checkin-row" key={x.id}>
              <span className="icon-tile">
                <Icon name="scale" />
              </span>
              <div>
                <strong>{niceDate(x.date, { year: "numeric" })}</strong>
                <small>
                  {x.frequency} check-in
                  {x.waist ? ` · Waist ${x.waist} cm` : ""}
                </small>
                {x.notes && <p>{x.notes}</p>}
              </div>
              {x.photo && (
                <Photo
                  id={x.photo}
                  alt={`Progress on ${x.date}`}
                  className="progress-thumbnail"
                />
              )}
              <strong>{x.weight.toFixed(1)} kg</strong>
              <button
                className="icon-btn"
                aria-label={`Edit check-in ${x.date}`}
                onClick={() => open(x)}
              >
                <Icon name="edit" size={17} />
              </button>
            </div>
          ))
        ) : (
          <Empty
            emoji="🌱"
            title="A beginning worth recording"
            text="Add your first check-in when you’re ready."
          />
        )}
      </section>
      <Dialog
        show={!!form}
        onHide={() => setForm(null)}
        title={form?.id ? "Update your check-in" : "A moment for your progress"}
      >
        {form && (
          <form onSubmit={save}>
            <div className="form-grid">
              <Field
                label="Date"
                name="checkin-date"
                type="date"
                value={form.date}
                max={today()}
                required
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
              <Field
                label="Weight (kg)"
                name="checkin-weight"
                type="number"
                min="35"
                max="350"
                step="0.1"
                value={form.weight}
                required
                onChange={(e) => setForm({ ...form, weight: e.target.value })}
              />
              <Field
                label="Waist (cm, optional)"
                name="waist"
                type="number"
                min="30"
                max="250"
                step="0.1"
                value={form.waist ?? ""}
                onChange={(e) => setForm({ ...form, waist: e.target.value })}
              />
            </div>
            <Field label="How are you feeling? (optional)" id="checkin-notes">
              <textarea
                id="checkin-notes"
                value={form.notes}
                rows="3"
                maxLength="1000"
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Energy, confidence, a small win…"
              />
            </Field>
            <Field
              label="Progress photo (optional, up to 5 MB)"
              name="checkin-photo"
              type="file"
              accept="image/*"
              onChange={(e) => setPhoto(e.target.files[0] || null)}
            />
            {form.photo && !removeImage && (
              <div className="photo-edit">
                <Photo
                  id={form.photo}
                  alt="Current progress photo"
                  className="progress-thumbnail"
                />
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRemoveImage(true)}
                >
                  Remove photo
                </button>
              </div>
            )}
            <p className="form-hint">
              One entry per {form.frequency === "weekly" ? "week" : "month"}.
              Your photo is saved privately on this browser.
            </p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="btn-primary full-width"
              type="submit"
              disabled={saving}
            >
              {saving ? "Saving…" : "Save my check-in"}
              <Icon name="check" size={18} />
            </button>
          </form>
        )}
      </Dialog>
      <Dialog
        show={history}
        onHide={() => setHistory(false)}
        title="Your goal & target history"
      >
        <h3>Goals</h3>
        {user.goalHistory.length ? (
          user.goalHistory.map((g) => (
            <div className="history-entry" key={g.id}>
              <strong>
                {g.goal} · {g.weight} → {g.targetWeight} kg
              </strong>
              <p>
                {g.date} · {g.status || "recorded"} · target {g.targetDate}
              </p>
            </div>
          ))
        ) : (
          <p className="muted">Your sample profile has no earlier goals.</p>
        )}
        <h3>Target revisions</h3>
        {user.targetHistory.length ? (
          user.targetHistory.map((t) => (
            <div className="history-entry" key={t.id}>
              <strong>{t.reason}</strong>
              <p>
                {t.date} · {t.before.calories} → {t.after.calories} kcal
              </p>
            </div>
          ))
        ) : (
          <p className="muted">Your targets haven’t changed yet.</p>
        )}
      </Dialog>
    </>
  );
}
