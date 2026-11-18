import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, Field, PageHeading } from "../components/UI";
import { api, post } from "../lib/api";

const topicNames = {
  leftovers: "Planning leftovers",
  pantry: "Using pantry staples",
  budget: "Comparing package costs",
  movement: "Making time to walk",
  meals: "Putting a balanced meal together",
};

export default function Coach() {
  const [state, setState] = useState(null);
  const [topic, setTopic] = useState("meals");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [contextTopics, setContextTopics] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api("/ai", { signal: controller.signal })
      .then(setState)
      .catch((error) => {
        if (error.name !== "AbortError") setError(error.message);
      });
    return () => controller.abort();
  }, []);

  async function send(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { entry } = await post("/ai/coach", {
        contextTopics,
        ...(message.trim() ? { message, consent } : { topic }),
      });
      if (!message.trim())
        setContextTopics([...contextTopics, topic].slice(-4));
      setState({ ...state, entries: [...state.entries, entry].slice(-20) });
      setMessage("");
      setConsent(false);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Wellness coach"
        description="Ask for general ideas about everyday food, shopping and movement."
      />
      {!state && !error && <p role="status">Checking coach availability…</p>}
      {state && !state.publicCoach && (
        <Empty
          emoji="💬"
          title="Coach is unavailable in this setup"
          text="A free AI provider must be configured to answer questions. Recipes, the planner and manual logging are available."
          action={
            <Link to="/recipes" className="btn-primary">
              Browse recipes
            </Link>
          }
        />
      )}
      {state?.entries.length > 0 && (
        <section
          className="panel coach-thread mb-3"
          aria-label="Coach conversation"
        >
          {state.entries.map((entry) => (
            <article key={entry.date}>
              <h3>{entry.topic}</h3>
              <p>{entry.answer}</p>
              <small>AI response · {entry.provider}</small>
            </article>
          ))}
        </section>
      )}
      {state?.publicCoach && (
        <form className="panel" onSubmit={send}>
          <Field label="Question topic" id="coach-topic">
            <select
              id="coach-topic"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
            >
              {state.topics.map((key) => (
                <option key={key} value={key}>
                  {topicNames[key]}
                </option>
              ))}
            </select>
          </Field>
          {state.text && (
            <>
              <Field
                label="Or enter your question"
                name="coach-message"
                value={message}
                maxLength={500}
                onChange={(event) => setMessage(event.target.value)}
              />
              {message.trim() && (
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                  />
                  Share this question with an eligible AI provider
                </label>
              )}
            </>
          )}
          <p className="form-hint">
            The current question and recent general topics are sent. Your
            journal, goals and profile stay private.
          </p>
          <button
            className="btn-primary"
            disabled={busy || Boolean(message.trim() && !consent)}
          >
            {busy ? "Waiting for a response…" : "Ask coach"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </>
  );
}
