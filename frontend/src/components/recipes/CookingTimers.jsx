import { useEffect, useState } from "react";
import { Field, Icon } from "../shared/UI";

// Fall back when browser storage cannot restore a session.
export function readCookState(key, fallback) {
  try {
    // Session storage lets a reload recover timers in the same tab.
    return JSON.parse(sessionStorage.getItem(key)) ?? fallback;
  } catch {
    // Missing browser storage should not block cooking.
    return fallback;
  }
}

// Treat browser persistence as optional for live timers.
export function storeCookState(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Cooking still works when per-tab storage is unavailable.
  }
}

// Scope timers to the active cook so another recipe can have independent alarms.
export default function CookingTimers({ storageKey }) {
  const [timers, setTimers] = useState(() => readCookState(storageKey, []));
  const [label, setLabel] = useState("");
  const [minutes, setMinutes] = useState("5");
  const [now, setNow] = useState(Date.now);
  // Keep the actual lock so it can be released later.
  const [wake, setWake] = useState(null);
  const [wakeError, setWakeError] = useState(false);
  // Paused timers have no active deadline.
  const running = timers.some((timer) => timer.end && timer.end > now);
  useEffect(() => {
    storeCookState(storageKey, timers);
  }, [timers, storageKey]);
  // One clock refreshes every active timer.
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [running]);
  // Release the previous screen lock during cleanup.
  useEffect(
    () => () => {
      void wake?.release();
    },
    [wake],
  );

  // Screen wake support depends on both browser capability and permission.
  async function toggleWakeLock() {
    // Release the existing screen lock before requesting another.
    if (wake) {
      // Release the screen lock explicitly when the cook no longer wants it.
      await wake.release();
      setWake(null);
      return;
    }
    try {
      // Clear prior permission errors before retrying.
      setWakeError(false);
      const lock = await navigator.wakeLock.request("screen");
      // A delayed release must leave a newer screen lock intact.
      lock.addEventListener(
        "release",
        () => setWake((current) => (current === lock ? null : current)),
        { once: true },
      );
      setWake(lock);
    } catch {
      // Keep timers usable when the device refuses a wake lock.
      setWakeError(true);
    }
  }

  // Validate the duration before allocating a timer.
  function createTimer(event) {
    event.preventDefault();
    // Convert minutes to milliseconds for timestamp comparisons.
    const duration = Number(minutes) * 60000;
    if (
      timers.length >= 6 ||
      !label.trim() ||
      duration < 60000 ||
      duration > 10800000
    )
      return;
    // Use one timestamp to calculate the new deadline.
    const start = Date.now();
    setNow(start);
    setTimers([
      ...timers,
      {
        // Separate timers even when their labels match.
        id: crypto.randomUUID(),
        label: label.trim(),
        duration,
        // Store a finish time so the timer keeps time between renders.
        end: start + duration,
      },
    ]);
    // Clear only the label for the next timer.
    setLabel("");
  }

  // Address the timer by identity because several timers may run together.
  function changeTimer(id, action) {
    // Compare all timer changes against the same instant.
    const clock = Date.now();
    // Use the same time reference for the timer change and its next display.
    setNow(clock);
    setTimers((current) =>
      current.flatMap((timer) => {
        // Keep unrelated timers running on their original deadlines.
        if (timer.id !== id) return [timer];
        // Remove only the matched timer when clearing it.
        if (action === "clear") return [];
        // Reset starts the full original duration from now.
        if (action === "reset")
          return [{ ...timer, end: clock + timer.duration }];
        // Pause by storing the time remaining, then resume from that duration.
        return timer.end
          ? [{ ...timer, remaining: Math.max(0, timer.end - clock), end: null }]
          : [{ ...timer, end: clock + timer.remaining }];
      }),
    );
  }

  return (
    <section className="cook-pro-timers">
      <h3>
        <Icon name="clock" size={20} /> Timers
      </h3>
      <form className="action-row" onSubmit={createTimer}>
        <Field
          label="Timer name"
          name="cook-pro-timer-title"
          maxLength={35}
          // Labels help distinguish timers with equal durations.
          value={label}
          placeholder="e.g. Roast vegetables"
          required
          onChange={(event) => setLabel(event.target.value)}
        />
        <Field
          label="Minutes"
          name="cook-pro-timer-minutes"
          type="number"
          min="1"
          max="180"
          required
          // Keep the duration editable until submission.
          value={minutes}
          // Defer numeric conversion until the input is complete.
          onChange={(event) => setMinutes(event.target.value)}
        />
        <button className="btn-soft" disabled={timers.length >= 6}>
          Start timer
        </button>
      </form>
      <ul>
        {timers.map((timer) => {
          // Round up so the final fraction still displays one second.
          const seconds = Math.ceil(
            Math.max(0, timer.end ? timer.end - now : timer.remaining) / 1000,
          );
          return (
            <li key={timer.id}>
              <span>{timer.label}</span>
              <strong role={seconds === 0 ? "status" : "timer"}>
                {seconds === 0
                  ? "Timer finished"
                  : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
              </strong>
              <div className="action-row">
                {seconds > 0 && (
                  <button
                    type="button"
                    className="text-button"
                    // Route pause and resume through one timer transition.
                    onClick={() => changeTimer(timer.id, "toggle")}
                  >
                    {timer.end ? "Pause" : "Resume"}
                  </button>
                )}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => changeTimer(timer.id, "reset")}
                >
                  Restart
                </button>
                <button
                  type="button"
                  className="text-button"
                  // Target one timer without resetting its neighbours.
                  onClick={() => changeTimer(timer.id, "clear")}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {navigator.wakeLock && (
        <button
          type="button"
          className="btn-soft"
          // Expose the actual lock state to keyboard users.
          aria-pressed={Boolean(wake)}
          onClick={toggleWakeLock}
        >
          {wake ? "Allow screen to sleep" : "Keep screen awake"}
        </button>
      )}
      {wakeError && (
        <p className="form-hint" role="status">
          Screen wake lock is unavailable on this device right now.
        </p>
      )}
    </section>
  );
}
