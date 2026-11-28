import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Empty,
  Field,
  Icon,
  PageHeading,
  Panda,
  PandaMessage,
  WorkingStatus,
} from "../components/UI";
import { api } from "../lib/api";

const suggestions = {
  meals: ["Build a balanced meal", "food"],
  leftovers: ["Plan for leftovers", "calendar"],
  pantry: ["Use pantry staples", "bag"],
  budget: ["Compare package costs", "wallet"],
  movement: ["Make time for a walk", "steps"],
};

function ChatTurn({ entry, isNew }) {
  const question = suggestions[entry.topicKey]?.[0] || entry.topic;
  return (
    <div className={isNew ? "coach-turn coach-turn-new" : "coach-turn"}>
      <p className="coach-message coach-message-user">{question}</p>
      <div className="coach-message coach-message-answer">
        {isNew && <Panda expression="happy" size={30} />}
        {entry.answer
          .trim()
          .split(/\r?\n\s*\r?\n/)
          .map((paragraph, index) => (
            <p key={index}>
              {paragraph
                .split(/(\*\*[^*]+\*\*)/)
                .map((part, partIndex) =>
                  partIndex % 2 ? (
                    <strong key={partIndex}>{part.slice(2, -2)}</strong>
                  ) : (
                    part
                  ),
                )}
            </p>
          ))}
      </div>
    </div>
  );
}

export default function Coach() {
  const [state, setState] = useState(null);
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [pending, setPending] = useState("");
  const [latestReply, setLatestReply] = useState(null);
  const request = useRef(null);
  const log = useRef(null);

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
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [state?.entries, pending]);

  async function send(topic) {
    const question = topic ? suggestions[topic]?.[0] || topic : message.trim();
    if (
      !question ||
      request.current ||
      (!topic && (!state.coachText || !consent))
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setSendError("");
    setPending(question);
    try {
      const { entry } = await api("/ai/coach", {
        method: "POST",
        signal: controller.signal,
        body: topic ? { topic } : { message: question, consent },
      });
      if (controller.signal.aborted) return;
      setState((previous) => ({
        ...previous,
        entries: [...previous.entries, entry].slice(-20),
      }));
      setLatestReply(entry);
      if (!topic) setMessage("");
    } catch (error) {
      if (controller.signal.aborted) return;
      setSendError(error.message);
      if (error.details?.code === "COACH_PRO_REQUIRED") {
        setConsent(false);
        setState((previous) => ({
          ...previous,
          coachText: false,
          coachUpgrade: true,
          entries: previous.entries.filter((entry) =>
            previous.topics.includes(entry.topicKey),
          ),
        }));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending("");
    }
  }

  const suggestionPanel = state?.publicCoach && (
    <aside className="panel coach-suggestions" aria-label="Suggested questions">
      <h2>Suggestions</h2>
      {state.topics.map((key) => {
        const [label, icon] = suggestions[key] || [key, "spark"];
        return (
          <button
            key={key}
            type="button"
            className="btn-soft"
            disabled={Boolean(pending)}
            onClick={() => void send(key)}
          >
            <Icon name={icon} size={18} /> {label}
          </button>
        );
      })}
    </aside>
  );

  return (
    <>
      <PageHeading
        title="Wellness coach"
        description="Talk through meals, groceries and everyday movement."
      />
      {!state && (
        <div className="panel">
          {loadError ? (
            <>
              <PandaMessage
                expression="worried"
                size={32}
                role="alert"
                className="form-error"
              >
                {loadError}
              </PandaMessage>
              <button
                type="button"
                className="btn-soft"
                onClick={() => {
                  setLoadError("");
                  setAttempt((value) => value + 1);
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <WorkingStatus mascot>Opening your coach…</WorkingStatus>
          )}
        </div>
      )}
      {state && !state.publicCoach && state.entries.length === 0 && (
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
      {state && (state.publicCoach || state.entries.length > 0) && (
        <div
          className={
            state.coachText
              ? "coach-chat-layout"
              : "coach-chat-layout coach-chat-layout-free"
          }
        >
          {!state.coachText && suggestionPanel}
          <section className="panel coach-chat" aria-label="Coach conversation">
            <h2>Chat</h2>
            <div
              ref={log}
              className="coach-chat-log"
              role="log"
              aria-label="Coach messages"
              tabIndex={0}
            >
              {state.entries.length === 0 && !pending && (
                <p className="coach-chat-intro">
                  {state.coachText
                    ? "What would you like help with today?"
                    : "Choose a suggestion to start a conversation."}
                </p>
              )}
              {state.entries.map((entry, index) => (
                <ChatTurn
                  key={`${entry.date}-${index}`}
                  entry={entry}
                  isNew={entry === latestReply}
                />
              ))}
              {pending && (
                <>
                  <p className="coach-message coach-message-user">{pending}</p>
                  <WorkingStatus mascot>
                    The coach is preparing a reply…
                  </WorkingStatus>
                </>
              )}
            </div>
            {sendError && (
              <PandaMessage
                expression="worried"
                size={32}
                role="alert"
                className="form-error"
              >
                {sendError}
              </PandaMessage>
            )}
            {state.coachText ? (
              <form
                className="coach-chat-compose"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
              >
                <div className="coach-compose-row">
                  <Field label="Message" id="coach-message">
                    <textarea
                      id="coach-message"
                      rows={2}
                      maxLength={500}
                      value={message}
                      disabled={Boolean(pending)}
                      placeholder="Ask a question or follow up…"
                      onChange={(event) => {
                        setMessage(event.target.value);
                        setSendError("");
                      }}
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault();
                          void send();
                        }
                      }}
                    />
                  </Field>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={Boolean(pending) || !message.trim() || !consent}
                  >
                    <Icon name="arrow" size={17} /> Send
                  </button>
                </div>
                <label className="check-label ai-consent">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                  />
                  Share my message and recent chat with AI for this visit.
                </label>
                <p className="form-hint">
                  Keep personal details and medical information out of your
                  messages.
                </p>
              </form>
            ) : state.coachUpgrade ? (
              <div className="coach-pro-prompt">
                <div>
                  <strong>Have a question of your own?</strong>
                  <p>
                    Ask it and keep the conversation going with Wellora Pro.
                  </p>
                </div>
                <Link
                  to="/settings#membership"
                  state={{ returnTo: "/coach" }}
                  className="btn-soft"
                >
                  Explore Pro <Icon name="arrow" size={16} />
                </Link>
              </div>
            ) : null}
          </section>
          {state.coachText && suggestionPanel}
        </div>
      )}
    </>
  );
}
