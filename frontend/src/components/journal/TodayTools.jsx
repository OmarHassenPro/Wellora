import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { addDays, money, niceDate, weekStart } from "../../lib/core";
import { Icon, Panda, PandaMessage, WorkingStatus } from "../shared/UI";

export default function TodayTools({ user, date }) {
  const [ideas, setIdeas] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const week = weekStart(date);
  const plan = user.plan.filter((row) => weekStart(row.date) === week);
  const logs = user.logs.filter((row) => weekStart(row.date) === week);
  // Use the selected week's basket even after a newer week starts.
  const basket =
    user.shopping?.week === week
      ? user.shopping
      : user.shoppingHistory.find((row) => row.week === week);

  async function find() {
    setBusy(true);
    setError("");
    try {
      setIdeas((await api("/planner/pantry-ideas")).ideas);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="journal-card pantry-ideas-card">
        <header className="journal-card-head">
          <h2>Use what I have</h2>
          {user.pantry.length ? (
            <Icon name="food" />
          ) : (
            <Panda expression="happy" size={40} />
          )}
        </header>
        <p>Find meals that use groceries already in your pantry.</p>
        {user.pantry.length > 0 ? (
          <button className="btn-soft" disabled={busy} onClick={find}>
            {ideas ? "Refresh matches" : "Find pantry meals"}
          </button>
        ) : (
          <Link className="btn-soft" to="/pantry">
            Add pantry stock
          </Link>
        )}
        {busy && (
          <WorkingStatus mascot>Matching your kitchen stock…</WorkingStatus>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {!busy && ideas?.length === 0 && (
          <PandaMessage expression="worried" size={32}>
            No matches fit your profile and current stock. Try adding more of
            what you have on hand.
          </PandaMessage>
        )}
        {ideas?.length > 0 && (
          <ul className="today-pantry-ideas">
            {ideas.map((idea) => (
              <li key={idea.id}>
                <Link
                  className="pantry-idea-link"
                  to={`/recipes/${encodeURIComponent(idea.id)}`}
                >
                  {idea.name}
                  <Icon name="arrow" size={14} />
                </Link>
                {idea.missing.length === 0 && (
                  <span className="pantry-ready">
                    <Icon name="check" size={14} /> Ready to cook · No extra
                    checkout
                  </span>
                )}
                {idea.missing.length > 0 && (
                  <small>
                    {money(idea.checkout)} estimated checkout for one serving ·
                    Still needed {idea.missing.join(", ")}
                  </small>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="journal-card">
        <header className="journal-card-head">
          <h2>Weekly recap</h2>
          <Icon name="calendar" />
        </header>
        <p className="muted">
          {niceDate(week)} – {niceDate(addDays(week, 6))}
        </p>
        <dl className="weekly-recap">
          <div>
            <dt>Meals planned</dt>
            <dd>{plan.length}</dd>
          </div>
          <div>
            <dt>Meals logged</dt>
            <dd>{logs.length}</dd>
          </div>
          <div>
            <dt>Spent / budget</dt>
            <dd>
              {basket
                ? `${money(basket.totals.actual)} / ${money(basket.budget)}`
                : "No basket"}
            </dd>
          </div>
        </dl>
        {basket?.totals?.total != null &&
          basket.totals.total >= 0.85 * basket.budget && (
            <Link className="journal-link" to="/shopping">
              Compare lower-cost packages <Icon name="arrow" size={15} />
            </Link>
          )}
        <Link className="journal-link" to="/planner">
          Review meal plan <Icon name="arrow" size={15} />
        </Link>
      </section>
    </>
  );
}
