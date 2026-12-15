import { useEffect, useState } from "react";
import { Field, Icon } from "../shared/UI";

export function readCookState(key, fallback) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function storeCookState(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Cooking still works when per-tab storage is unavailable.
  }
}

export default function CookingTimers({ storageKey }) {
  const [timers, setTimers] = useState(() => readCookState(storageKey, []));
  const [label, setLabel] = useState("");
  const [minutes, setMinutes] = useState("5");
  const [now, setNow] = useState(Date.now);
  const [wake, setWake] = useState(null);
  const [wakeError, setWakeError] = useState(false);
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
  useEffect(
    () => () => {
      void wake?.release();
    },
    [wake],
  );

  async function toggleWakeLock() {
    if (wake) {
      await wake.release();
      setWake(null);
      return;
    }
    try {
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
      setWakeError(true);
    }
  }

  function createTimer(event) {
    event.preventDefault();
    const duration = Number(minutes) * 60000;
    if (
      timers.length >= 6 ||
      !label.trim() ||
      duration < 60000 ||
      duration > 10800000
    )
      return;
    const start = Date.now();
    setNow(start);
    setTimers([
      ...timers,
      {
        id: crypto.randomUUID(),
        label: label.trim(),
        duration,
        end: start + duration,
      },
    ]);
    setLabel("");
  }

  function changeTimer(id, action) {
    const clock = Date.now();
    setNow(clock);
    setTimers((current) =>
      current.flatMap((timer) => {
        if (timer.id !== id) return [timer];
        if (action === "clear") return [];
        if (action === "reset")
          return [{ ...timer, end: clock + timer.duration }];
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
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
        />
        <button className="btn-soft" disabled={timers.length >= 6}>
          Start timer
        </button>
      </form>
      <ul>
        {timers.map((timer) => {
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
