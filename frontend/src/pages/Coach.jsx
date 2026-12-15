import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Empty,
  Field,
  Icon,
  PageHeading,
  Panda,
  PandaMessage,
  WorkingStatus,
} from "../components/shared/UI";
import { api } from "../lib/api";
import { useApp } from "../context/AppContext";
import { hasAcceptedTerms } from "../lib/terms";
import TermsNotice from "../components/account/TermsNotice";
import { coachSuggestions } from "../data/coachSuggestions";
import { today, niceDate, money, round } from "../lib/core";

function shuffledTopics() {
  // Shuffle a copy so the shared suggestions keep their original order.
  const keys = Object.keys(coachSuggestions);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  return keys;
}

function memberContext(user, bases, date) {
  const pantry = (user.pantry || []).filter(
    (batch) => batch.quantity > 0 && (!batch.expiry || batch.expiry >= date),
  );
  // Prioritize the usable pantry batch closest to expiry.
  const firstDue = pantry
    .filter((batch) => batch.expiry)
    .sort((a, b) => a.expiry.localeCompare(b.expiry))[0];
  const ingredient = (batch) =>
    bases.find((part) => part.key === batch.key)?.name ||
    batch.foodId ||
    "Pantry item";
  const meal = (user.plan || [])
    .filter((entry) => entry.date >= date && entry.snapshot?.name)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const shopping = user.shopping;
  const remainingItems = shopping?.items?.filter(
    (item) => !item.purchased,
  ).length;
  const steps = user.stepLogs?.find((entry) => entry.date === date)?.steps;
  const logs = user.logs?.filter((entry) => entry.date === date) || [];
  const tools = user.profile?.kitchenTools;
  return {
    pantry: {
      text: pantry.length
        ? `Your pantry has ${round(pantry[0].quantity, 2)} ${pantry[0].unit} of ${ingredient(pantry[0])}.`
        : "",
      to: "/pantry",
      link: "Open pantry",
    },
    expiry: {
      text: firstDue
        ? `Use ${ingredient(firstDue)} first. Its recorded expiry is ${niceDate(firstDue.expiry)}.`
        : "",
      to: "/pantry",
      link: "Review pantry dates",
    },
    plan: {
      text: meal
        ? `${meal.snapshot.name} is on your plan for ${niceDate(meal.date)}.`
        : "",
      to: "/planner",
      state: meal ? { date: meal.date } : undefined,
      link: "Open meal plan",
    },
    basket: {
      text: shopping?.items?.length
        ? `You have ${remainingItems} ${remainingItems === 1 ? "item" : "items"} left to buy.`
        : "",
      to: "/shopping",
      link: "Review shopping list",
    },
    budget: {
      text:
        shopping?.budget != null && shopping.week
          ? `Your budget for the week of ${niceDate(shopping.week)} is ${money(shopping.budget)}.`
          : "",
      to: "/shopping",
      link: "View basket costs",
    },
    steps: {
      text:
        steps != null
          ? `You’ve recorded ${steps.toLocaleString()} steps today.`
          : "",
      to: "/activity",
      link: "Open activity",
    },
    journal: {
      text: logs.length ? `You logged ${logs[0].name} today.` : "",
      to: "/food-log",
      link: "Open food log",
    },
    protein: {
      text: user.targets?.protein
        ? `Your saved daily protein target is ${user.targets.protein} g.`
        : "",
      to: "/food-log",
      link: "View daily nutrition",
    },
    favourites: {
      text: user.favorites?.length
        ? `You have ${user.favorites.length} saved ${user.favorites.length === 1 ? "recipe" : "recipes"}.`
        : "",
      to: "/recipes?favourites=1",
      link: "Open favourites",
    },
    kitchen: {
      text: Array.isArray(tools)
        ? `You selected ${tools.length} kitchen ${tools.length === 1 ? "tool" : "tools"}.`
        : "",
      to: Array.isArray(tools) ? "/recipes?kitchen=1" : "/profile",
      link: Array.isArray(tools)
        ? "See recipes for my kitchen"
        : "Set up my kitchen",
    },
    quick: { to: "/recipes?quick=1&meal=Dinner", link: "Find quick dinners" },
  };
}

function ChatTurn({ entry, isNew, context }) {
  const question = coachSuggestions[entry.topicKey]?.label || entry.topic;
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
      {context && (
        <div className="coach-next-step">
          {context.text && <span>{context.text}</span>}
          <Link to={context.to} state={context.state}>
            {context.link} <Icon name="arrow" size={14} />
          </Link>
        </div>
      )}
    </div>
  );
}

export default function Coach() {
  const { user, db } = useApp();
  const [order] = useState(shuffledTopics);
  const [expanded, setExpanded] = useState(false);
  const date = today();
  const contexts = useMemo(
    () => memberContext(user, db.ingredientBases, date),
    [user, db.ingredientBases, date],
  );

  const accepted = hasAcceptedTerms(user);
  const [state, setState] = useState(null);
  const [message, setMessage] = useState("");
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
    const question = topic
      ? coachSuggestions[topic]?.label || topic
      : message.trim();
    if (
      !question ||
      request.current ||
      (!topic && (!state.coachText || !accepted))
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setSendError("");
    setPending(question);
    if (topic && window.matchMedia("(max-width: 720px)").matches) {
      setExpanded(false);
      log.current?.focus();
    }
    try {
      const { entry } = await api("/ai/coach", {
        method: "POST",
        signal: controller.signal,
        body: topic ? { topic } : { message: question },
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

  const available = order.filter((key) => state?.topics?.includes(key));
  const featured = [];
  const usedContexts = new Set();
  for (const key of available) {
    const { context } = coachSuggestions[key];
    if (contexts[context]?.text && !usedContexts.has(context)) {
      featured.push(key);
      usedContexts.add(context);
      if (featured.length === 3) break;
    }
  }
  const ranked = [
    ...featured,
    ...available.filter((key) => !featured.includes(key)),
  ];
  function topicButton(key) {
    const { label, icon, context } = coachSuggestions[key];
    const hint = key === featured[0] && contexts[context].text;
    return (
      <button
        key={key}
        type="button"
        className="btn-soft"
        disabled={Boolean(pending)}
        aria-label={label}
        aria-describedby={hint ? "coach-topic-hint" : undefined}
        onClick={() => void send(key)}
      >
        <Icon name={icon} size={18} />
        <span>
          {label}
          {hint && <small id="coach-topic-hint">{hint}</small>}
        </span>
      </button>
    );
  }
  const suggestionPanel = state?.publicCoach && (
    <aside className="panel coach-suggestions" aria-label="Suggested questions">
      <header>
        <h2>Suggestions</h2>
        <small>
          {expanded ? ranked.length : Math.min(6, ranked.length)} of{" "}
          {ranked.length}
        </small>
      </header>
      <div className="coach-topic-list">
        {ranked.slice(0, 6).map(topicButton)}
      </div>
      {ranked.length > 6 && (
        <>
          <button
            className="coach-more"
            type="button"
            aria-expanded={expanded}
            aria-controls="coach-more-topics"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? "Show fewer suggestions" : "Show all suggestions"}
            <Icon name="chevrons" size={16} />
          </button>
          <div
            id="coach-more-topics"
            className="coach-topic-list"
            hidden={!expanded}
          >
            {expanded && ranked.slice(6).map(topicButton)}
          </div>
        </>
      )}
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
                  context={
                    index === state.entries.length - 1
                      ? contexts[coachSuggestions[entry.topicKey]?.context]
                      : null
                  }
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
                    disabled={Boolean(pending) || !message.trim() || !accepted}
                  >
                    <Icon name="arrow" size={17} /> Send
                  </button>
                </div>
                {!accepted && <TermsNotice />}
                <p className="form-hint">
                  Send shares this message and recent chat context with an AI
                  provider. Keep personal details and medical information out of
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
                  to="/my-plan"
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
