import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, Field, Icon, PageHeading, WorkingStatus } from "../components/UI";
import { api } from "../lib/api";

const topics = {
  meals: ["Build a balanced meal", "food"],
  leftovers: ["Plan for leftovers", "calendar"],
  pantry: ["Use pantry staples", "bag"],
  budget: ["Compare package costs", "wallet"],
  movement: ["Make time for a walk", "steps"],
};

function answerText(text) {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

function CoachReply({ entry }) {
  const blocks = entry.answer.trim().split(/\r?\n\s*\r?\n/);

  return (
    <article className="coach-reply">
      <h3>{topics[entry.topicKey]?.[0] || entry.topic}</h3>
      <div className="coach-answer">
        {blocks.map((block, index) => (
          <p key={index}>{answerText(block)}</p>
        ))}
      </div>
      <p className="coach-source">AI response · {entry.provider}</p>
    </article>
  );
}

export default function Coach() {
  const [state, setState] = useState(null);
  const [topic, setTopic] = useState("");
  const [mode, setMode] = useState("topics");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [contextTopics, setContextTopics] = useState([]);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  const reply = useRef(null);
  const revealReply = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    api("/ai", { signal: controller.signal })
      .then(setState)
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => () => request.current?.abort(), []);

  const activeTopic =
    topic || (state?.topics.includes("meals") ? "meals" : state?.topics[0]);
  const customQuestion = mode === "question";
  const ready = customQuestion
    ? message.trim().length >= 4 && consent
    : Boolean(activeTopic);

  function changeMode(nextMode) {
    setMode(nextMode);
    setConsent(false);
    setSendError("");
  }

  async function send(event) {
    event.preventDefault();
    if (!ready || request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setSendError("");
    setBusy(true);
    try {
      const { entry } = await api("/ai/coach", {
        method: "POST",
        signal: controller.signal,
        body: {
          contextTopics,
          ...(customQuestion
            ? { message: message.trim(), consent }
            : { topic: activeTopic }),
        },
      });
      if (controller.signal.aborted) return;
      if (!customQuestion)
        setContextTopics((previous) => [...previous, activeTopic].slice(-4));
      revealReply.current = true;
      setState((previous) => ({
        ...previous,
        entries: [...previous.entries, entry].slice(-20),
      }));
      setMessage("");
      setConsent(false);
    } catch (error) {
      if (!controller.signal.aborted) setSendError(error.message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const latest = state?.entries.at(-1);
  const history = state?.entries.slice(0, -1).reverse();

  useEffect(() => {
    if (!revealReply.current) return;
    revealReply.current = false;
    if (window.matchMedia("(max-width: 720px)").matches)
      reply.current?.scrollIntoView({ block: "start" });
  }, [latest]);

  return (
    <>
      <PageHeading
        eyebrow="Coaching"
        title="Wellness coach"
        description="Get practical ideas for food, grocery shopping and everyday movement."
      />
      {!state && (
        <div className="panel ai-panel">
          {loadError ? (
            <>
              <p role="alert" className="form-error">
                {loadError}
              </p>
              <button
                type="button"
                className="btn-soft"
                onClick={() => {
                  setLoadError("");
                  setAttempt((previous) => previous + 1);
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <p role="status">Checking coach availability…</p>
          )}
        </div>
      )}
      {state && !state.publicCoach && (
        <Empty
          emoji="💬"
          title="Coach is unavailable in this setup"
          text="Explore recipes or use the planner for meal ideas."
          action={
            <Link to="/recipes" className="btn-primary">
              Browse recipes
            </Link>
          }
        />
      )}
      {state && (state.publicCoach || latest) && (
        <div className={state.publicCoach ? "coach-layout" : undefined}>
          {state.publicCoach && (
            <form className="panel ai-panel coach-composer" onSubmit={send}>
              <h2>Ask a question</h2>
              {state.text && (
                <div
                  className="ai-mode-picker"
                  role="group"
                  aria-label="Question type"
                >
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={!customQuestion}
                    onClick={() => changeMode("topics")}
                  >
                    Pick a topic
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={customQuestion}
                    onClick={() => changeMode("question")}
                  >
                    Write a question
                  </button>
                </div>
              )}
              {customQuestion ? (
                <>
                  <Field label="Your question" id="coach-message">
                    <textarea
                      id="coach-message"
                      value={message}
                      rows={4}
                      maxLength={500}
                      disabled={busy}
                      required
                      aria-describedby="coach-question-hint"
                      onChange={(event) => {
                        setMessage(event.target.value);
                        setConsent(false);
                        setSendError("");
                      }}
                    />
                    <small id="coach-question-hint">
                      Ask a general question about meals, shopping or movement.
                    </small>
                  </Field>
                  <label className="check-label ai-consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      disabled={busy}
                      onChange={(event) => setConsent(event.target.checked)}
                      required
                    />
                    Share this question with an eligible AI provider.
                  </label>
                </>
              ) : (
                <fieldset className="coach-topics" disabled={busy}>
                  <legend>Choose a topic</legend>
                  {state.topics.map((key) => {
                    const [label, icon] = topics[key] || [key, "spark"];
                    return (
                      <label key={key} className="coach-topic">
                        <input
                          type="radio"
                          name="coach-topic"
                          value={key}
                          checked={activeTopic === key}
                          onChange={() => {
                            setTopic(key);
                            setSendError("");
                          }}
                        />
                        <span>
                          <Icon name={icon} size={18} />
                          {label}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}
              {sendError && (
                <p role="alert" className="form-error">
                  {sendError}
                </p>
              )}
              <button
                type="submit"
                className="btn-primary"
                disabled={busy || !ready}
              >
                <Icon name="spark" size={17} />
                {busy ? "Asking coach…" : "Ask coach"}
              </button>
              <p className="form-hint ai-sharing">
                <Icon name="shield" size={16} />
                Your journal, goals and profile stay private.
              </p>
            </form>
          )}
          <section
            className="panel ai-panel coach-thread"
            aria-label="Coach conversation"
          >
            <h2>Coach replies</h2>
            <div
              ref={reply}
              role="log"
              aria-label="Latest coach reply"
              className="coach-latest"
            >
              {busy && (
                <WorkingStatus className="coach-waiting">
                  The coach is preparing a reply…
                </WorkingStatus>
              )}
              {latest ? (
                <CoachReply entry={latest} />
              ) : !busy ? (
                <div className="coach-placeholder">
                  <Icon name="spark" size={25} />
                  <p>Your first reply will appear here.</p>
                </div>
              ) : null}
            </div>
            {history.length > 0 && (
              <details className="coach-history">
                <summary>Earlier replies ({history.length})</summary>
                {history.map((entry, index) => (
                  <CoachReply key={`${entry.date}-${index}`} entry={entry} />
                ))}
              </details>
            )}
          </section>
        </div>
      )}
    </>
  );
}
