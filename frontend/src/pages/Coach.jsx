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

// Fisher-Yates fixes one random position per pass without duplicating a topic.
function shuffledTopics() {
  // Shuffle a copy so the shared suggestions keep their original order.
  const keys = Object.keys(coachSuggestions);
  for (let i = keys.length - 1; i > 0; i--) {
    // Pick uniformly from the still-unshuffled prefix.
    const j = Math.floor(Math.random() * (i + 1));
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  // Return the shuffled keys without changing shared definitions.
  return keys;
}

// Build personal hints locally from the member's journal.
// These hints and links stay in the browser. The send function only submits a key or question.
function memberContext(user, bases, date) {
  // Ignore depleted batches and those expired before the selected day.
  const pantry = (user.pantry || []).filter(
    (batch) => batch.quantity > 0 && (!batch.expiry || batch.expiry >= date),
  );
  // Prioritize the usable pantry batch closest to expiry.
  const firstDue = pantry
    // Undated items cannot drive an expiry reminder.
    .filter((batch) => batch.expiry)
    .sort((a, b) => a.expiry.localeCompare(b.expiry))[0];
  // Older batches may only have a food ID.
  const ingredient = (batch) =>
    bases.find((part) => part.key === batch.key)?.name ||
    batch.foodId ||
    "Pantry item";
  // Use the earliest named meal from today onward.
  const meal = (user.plan || [])
    // Skip plan entries without a displayable recipe snapshot.
    .filter((entry) => entry.date >= date && entry.snapshot?.name)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const shopping = user.shopping;
  // Count outstanding purchases separately from the basket size.
  const remainingItems = shopping?.items?.filter(
    (item) => !item.purchased,
  ).length;
  const steps = user.stepLogs?.find((entry) => entry.date === date)?.steps;
  // Limit journal examples to meals logged today.
  const logs = user.logs?.filter((entry) => entry.date === date) || [];
  const tools = user.profile?.kitchenTools;
  // The context names here match the context field in coachSuggestions.js.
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
      // Open the planner on the suggested meal's date when known.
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
        // Only quote a budget when its week can be identified.
        shopping?.budget != null && shopping.week
          ? `Your budget for the week of ${niceDate(shopping.week)} is ${money(shopping.budget)}.`
          : "",
      to: "/shopping",
      link: "View basket costs",
    },
    steps: {
      text:
        // A recorded zero is different from missing step data.
        steps != null
          ? `You’ve recorded ${steps.toLocaleString()} steps today.`
          : "",
      to: "/activity",
      link: "Open activity",
    },
    journal: {
      // Use today's journal as a local prompt hint.
      text: logs.length ? `You logged ${logs[0].name} today.` : "",
      to: "/food-log",
      link: "Open food log",
    },
    protein: {
      // Omit the protein hint when no target exists.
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
      // Deep-link to the filtered collection rather than all recipes.
      to: "/recipes?favourites=1",
      link: "Open favourites",
    },
    kitchen: {
      // An empty tool list is still a completed kitchen setup.
      text: Array.isArray(tools)
        ? `You selected ${tools.length} kitchen ${tools.length === 1 ? "tool" : "tools"}.`
        : "",
      // Offer profile setup when equipment details are unavailable.
      to: Array.isArray(tools) ? "/recipes?kitchen=1" : "/profile",
      link: Array.isArray(tools)
        ? "See recipes for my kitchen"
        : "Set up my kitchen",
    },
    quick: { to: "/recipes?quick=1&meal=Dinner", link: "Find quick dinners" },
  };
}

// A turn pairs the user's question with its answer and an optional link into Wellora.
function ChatTurn({ entry, isNew, context }) {
  // Prefer the suggestion label but preserve custom question text.
  const question = coachSuggestions[entry.topicKey]?.label || entry.topic;
  return (
    <div className={isNew ? "coach-turn coach-turn-new" : "coach-turn"}>
      <p className="coach-message coach-message-user">{question}</p>
      <div className="coach-message coach-message-answer">
        {isNew && <Panda expression="happy" size={30} />}
        {entry.answer
          .trim()
          // Split paragraphs on blank lines across Windows and Unix line endings.
          .split(/\r?\n\s*\r?\n/)
          .map((paragraph, index) => (
            <p key={index}>
              {paragraph
                // Capture bold spans so React can render them without raw HTML.
                .split(/(\*\*[^*]+\*\*)/)
                .map((part, partIndex) =>
                  // Captured matches occupy odd positions, so only those parts lose their Markdown markers.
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

// AppContext provides member data. This page keeps its conversation and draft separately.
export default function Coach() {
  const { user, db } = useApp();
  // Shuffle once so typing keeps the suggestions in place.
  const [order] = useState(shuffledTopics);
  const [expanded, setExpanded] = useState(false);
  const date = today();
  // Rebuild the suggestion hints when their inputs change.
  const contexts = useMemo(
    () => memberContext(user, db.ingredientBases, date),
    [user, db.ingredientBases, date],
  );

  // Check consent against the current notice before enabling free text.
  const accepted = hasAcceptedTerms(user);
  // Null means the first request is unresolved. An empty entries array means a new chat.
  const [state, setState] = useState(null);
  const [message, setMessage] = useState("");
  // A counter lets retries rerun the same loading effect.
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  // Keep sending errors separate from initial thread failures.
  const [sendError, setSendError] = useState("");
  // The pending question is visible before it becomes part of a saved exchange.
  const [pending, setPending] = useState("");
  const [latestReply, setLatestReply] = useState(null);
  // The active request must survive renders without causing one.
  const request = useRef(null);
  // The log ref points to the scrollable conversation rather than the whole page.
  const log = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    // Load the saved thread when the Coach page opens.
    api("/ai", { signal: controller.signal })
      .then(setState)
      .catch((error) => {
        // Navigating away cancels the load without showing an error.
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    // Cleanup cancels the old load before a retry can replace it.
    return () => controller.abort();
  }, [attempt]);

  // The outgoing chat request has its own cancellation handle.
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    // Keep the pending question and its reply in view.
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [state?.entries, pending]);

  // A topic click and a form submission share one in-flight request slot.
  async function send(topic) {
    // Use a readable label while a suggestion is pending.
    const question = topic
      ? coachSuggestions[topic]?.label || topic
      : message.trim();
    // Apply the same send guard to keyboard and button submissions.
    if (
      !question ||
      // The ref blocks rapid sends before React renders the busy state.
      request.current ||
      (!topic && (!state.coachText || !accepted))
    )
      return;
    // Each send needs a fresh signal because an aborted controller cannot be reused.
    const controller = new AbortController();
    request.current = controller;
    setSendError("");
    // Display the question before the provider responds.
    setPending(question);
    // On small screens, return focus to chat after a suggestion.
    if (topic && window.matchMedia("(max-width: 720px)").matches) {
      setExpanded(false);
      log.current?.focus();
    }
    try {
      // Send a suggestion key or a custom message through Express.
      // The shared API helper adds /api and sends the login cookie with this request.
      const { entry } = await api("/ai/coach", {
        method: "POST",
        signal: controller.signal,
        // Send only the selected key for a predefined prompt.
        body: topic ? { topic } : { message: question },
      });
      // Ignore a late reply after the user leaves Coach.
      if (controller.signal.aborted) return;
      // Append against the latest thread state after the async call.
      setState((previous) => ({
        // Keep the permissions and topic list from the initial load when replacing entries.
        ...previous,
        // Keep the visible thread within the same history limit as the server.
        entries: [...previous.entries, entry].slice(-20),
      }));
      // Mark the returned object so older answers stay still.
      setLatestReply(entry);
      // Clear custom text only after a reply arrives.
      if (!topic) setMessage("");
    } catch (error) {
      // A cancelled send needs no retry warning.
      if (controller.signal.aborted) return;
      // A send failure leaves the loaded thread available for another attempt.
      setSendError(error.message);
      // Switch to suggestions if the server says custom chat access has ended.
      if (error.details?.code === "COACH_PRO_REQUIRED") {
        setState((previous) => ({
          ...previous,
          coachText: false,
          // Offer an upgrade when the server withdraws chat access.
          coachUpgrade: true,
          // Keep only exchanges tied to suggestions still available.
          entries: previous.entries.filter((entry) =>
            previous.topics.includes(entry.topicKey),
          ),
        }));
      }
    } finally {
      // Release the send lock on both success and failure so a retry can proceed.
      request.current = null;
      // Avoid clearing a pending indicator owned by a later request.
      if (!controller.signal.aborted) setPending("");
    }
  }

  // Preserve the shuffled order within the server's allowed topics.
  const available = order.filter((key) => state?.topics?.includes(key));
  const featured = [];
  // Feature at most one suggestion per kind of member data.
  const usedContexts = new Set();
  for (const key of available) {
    const { context } = coachSuggestions[key];
    // Skip suggestions whose personal context is empty.
    if (contexts[context]?.text && !usedContexts.has(context)) {
      featured.push(key);
      usedContexts.add(context);
      // Reserve up to three spots for personalized prompts.
      if (featured.length === 3) break;
    }
  }
  // Promote relevant topics first and retain the random order among the rest.
  const ranked = [
    ...featured,
    // Fill the remaining slots without repeating featured prompts.
    ...available.filter((key) => !featured.includes(key)),
  ];
  // Render featured and expanded suggestions through the same button behavior.
  function topicButton(key) {
    const { label, icon, context } = coachSuggestions[key];
    // Limit the extra hint to the leading suggestion.
    const hint = key === featured[0] && contexts[context].text;
    return (
      <button
        key={key}
        type="button"
        className="btn-soft"
        // Serialize submissions across all suggestion buttons.
        disabled={Boolean(pending)}
        aria-label={label}
        aria-describedby={hint ? "coach-topic-hint" : undefined}
        // Send a preset identifier independently of the typed draft.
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
  // Hide the prompt list when no public provider is enabled.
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
        {/* Expansion reveals the remaining topics without changing the first six. */}
        {ranked.slice(0, 6).map(topicButton)}
      </div>
      {ranked.length > 6 && (
        <>
          <button
            className="coach-more"
            type="button"
            aria-expanded={expanded}
            // Connect the expansion control to its additional prompts.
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
                  // Trigger another thread fetch without reloading the page.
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
      {/* Saved replies remain readable even when no provider can take new questions. */}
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
              // Announce new chat turns through the log role.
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
                  // Distinguish entries that share a timestamp.
                  key={`${entry.date}-${index}`}
                  entry={entry}
                  // Animate only the reply returned by this send.
                  isNew={entry === latestReply}
                  // Only the last turn gets a live hint because today's data may differ from older conversations.
                  context={
                    index === state.entries.length - 1
                      ? contexts[coachSuggestions[entry.topicKey]?.context]
                      : null
                  }
                />
              ))}
              {/* The pending bubble is temporary. Only a successful response enters the thread. */}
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
                  // Keep form submission inside React so the browser preserves the current chat.
                  event.preventDefault();
                  void send();
                }}
              >
                <div className="coach-compose-row">
                  <Field label="Message" id="coach-message">
                    <textarea
                      id="coach-message"
                      rows={2}
                      // Keep the composer limit aligned with server validation.
                      maxLength={500}
                      value={message}
                      disabled={Boolean(pending)}
                      placeholder="Ask a question or follow up…"
                      // Preserve the typed question until a reply succeeds.
                      onChange={(event) => {
                        setMessage(event.target.value);
                        // Remove the previous send error as the question changes.
                        setSendError("");
                      }}
                      onKeyDown={(event) => {
                        // Leave Shift+Enter and input-method composition to the browser.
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
                  // Preserve a route back to the conversation after plan review.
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
