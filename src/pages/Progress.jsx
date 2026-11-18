import { useState } from "react";
import { Link } from "react-router-dom";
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
import { today, niceDate, periodKey, uid, round, addDays } from "../lib/core";
import { savePhoto, removePhoto } from "../lib/photos";
import PhotoField from "../components/PhotoField";
export default function Progress() {
  const { user, mutate, notify } = useApp();
  const [form, setForm] = useState(null),
    [photo, setPhoto] = useState(null),
    [crop, setCrop] = useState(false),
    [removeImage, setRemoveImage] = useState(false),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [range, setRange] = useState("all"),
    [history, setHistory] = useState(false);
  const p = user.profile,
    entries = [...user.progress].sort((a, b) => a.date.localeCompare(b.date)),
    latest = Number(entries.at(-1)?.weight || p?.weight || 0),
    start = Number(p?.startingWeight || latest),
    delta = round(latest - start, 1);
  const loggedDays = new Set(user.logs.map((log) => log.date));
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
      earned: [...loggedDays].some(
        (day) =>
          loggedDays.has(addDays(day, -1)) && loggedDays.has(addDays(day, -2)),
      ),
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
    let uploaded;
    try {
      if (photo) uploaded = await savePhoto(photo, "progress", crop);
      await mutate("/records/progress", {
        ...form,
        id: form.id || uid(),
        weight: Number(form.weight),
        waist: form.waist ? Number(form.waist) : null,
        photo: uploaded ?? (removeImage ? null : (form.photo ?? null)),
      });
      setForm(null);
      notify("Your check-in is saved.");
    } catch (error) {
      if (uploaded) await removePhoto(uploaded).catch(() => {});
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }
  function open(entry) {
    setPhoto(null);
    setCrop(false);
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
  if (!p)
    return (
      <>
        <PageHeading title="Progress" />
        <Empty
          title="Finish setup to record check-ins"
          text="Add your starting weight, goal and check-in frequency."
          action={
            <Link className="btn-primary" to="/profile">
              Finish setup
            </Link>
          }
        />
      </>
    );
  return (
    <>
      <PageHeading
        eyebrow="Journal"
        title="Progress"
        description="See your weight trend, measurements and goal history."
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
          <small>At the start of this goal</small>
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
          <small>Since your starting entry</small>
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
            <h2>Weight trend</h2>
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
                aria-pressed={range === v}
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
        <h2>Achievements</h2>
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
            {!user.demo && (
              <PhotoField
                name="checkin-photo"
                label="Progress photo"
                file={photo}
                onChange={setPhoto}
                crop={crop}
                onCrop={setCrop}
                existing={removeImage ? null : form.photo}
                onRemove={() => {
                  setPhoto(null);
                  setRemoveImage(true);
                }}
              />
            )}
            <p className="form-hint">
              One entry per {form.frequency === "weekly" ? "week" : "month"}.
              Uploaded photos stay private to this account.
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
          <p className="muted">No earlier goals are recorded.</p>
        )}
        <h3>Target revisions</h3>
        {user.targetHistory.length ? (
          user.targetHistory.map((t) => (
            <div className="history-entry" key={t.id}>
              <strong>{t.reason}</strong>
              <p>
                {t.date} · {t.before ? `${t.before.calories} → ` : ""}
                {(t.after || t.targets)?.calories} kcal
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
