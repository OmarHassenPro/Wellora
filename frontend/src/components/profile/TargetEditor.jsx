import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import {
  calorieTargetFeedback,
  minimumDailyCalories,
  validateTargets,
} from "../../lib/core";
import { balanceTargets } from "../../lib/targetBalance";
import { Field, PandaMessage, WorkingStatus } from "../shared/UI";

const labels = {
  calories: "Calories (kcal)",
  protein: "Protein (g)",
  carbs: "Carbohydrates (g)",
  fat: "Fat (g)",
};
export default function TargetEditor({
  targets,
  profile,
  onChange,
  onBusy,
  prefix = "",
}) {
  const [linked, setLinked] = useState(true);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const feedback = calorieTargetFeedback(profile, targets.calories);
  const pending = useRef();
  const timer = useRef();
  const lastValid = useRef(targets);
  useEffect(() => {
    if (
      Object.values(targets).every(Number.isFinite) &&
      validateTargets(targets)
    )
      lastValid.current = targets;
  }, [targets]);
  function cancel() {
    clearTimeout(timer.current);
    pending.current?.abort();
    pending.current = null;
  }
  useEffect(
    () => () => {
      cancel();
      onBusy(false);
    },
    [onBusy],
  );
  function finish() {
    setBusy(false);
    onBusy(false);
  }
  function edit(field, rawValue) {
    cancel();
    setStatus(null);
    const value = rawValue === "" ? "" : Number(rawValue);
    const draft = { ...targets, [field]: value };
    if (
      !linked ||
      value === "" ||
      (draft.calories !== "" && draft.calories < minimumDailyCalories) ||
      (field !== "calories" && (draft.calories === "" || draft.calories > 6000))
    ) {
      onChange(draft);
      finish();
      return;
    }
    const previous = lastValid.current;
    let local;
    try {
      local = balanceTargets(previous, field, value);
    } catch (error) {
      onChange(draft);
      setStatus({ expression: "worried", message: error.message });
      finish();
      return;
    }
    // Show the local calculation immediately. It also serves as the fallback if the AI request fails.
    lastValid.current = local;
    onChange(local);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    onBusy(true);
    timer.current = setTimeout(async () => {
      try {
        const data = await api("/ai/targets", {
          method: "POST",
          signal: controller.signal,
          body: { previous, field, value },
        });
        if (controller.signal.aborted) return;
        onChange(data.targets);
        lastValid.current = data.targets;
        setStatus(
          data.mode === "ai"
            ? {
                expression: "happy",
                message:
                  "AI balanced your targets. Your edited value is fixed.",
              }
            : {
                expression: "worried",
                message: data.reason,
              },
        );
      } catch (error) {
        if (!controller.signal.aborted)
          setStatus({
            expression: "worried",
            message:
              "AI adjustment unavailable. Your other targets follow their previous proportions.",
          });
      } finally {
        // A newer edit owns the busy indicator once this request is cancelled.
        if (!controller.signal.aborted) {
          pending.current = null;
          finish();
        }
      }
    }, 700);
  }
  return (
    <div className="target-editor">
      <button
        type="button"
        className="btn-soft"
        aria-pressed={linked}
        onClick={() => {
          cancel();
          finish();
          setStatus(null);
          setLinked((value) => !value);
        }}
      >
        Link nutrition targets
      </button>
      <p className="form-hint">
        {linked
          ? "Editing one value adjusts the others. Only your calorie and macro numbers are shared with AI."
          : "Enter each target independently, including values from your clinician."}
      </p>
      <div className="form-grid">
        {Object.entries(labels).map(([key, label]) => (
          <Field
            key={key}
            label={label}
            name={prefix + key}
            type="number"
            min={key === "calories" ? minimumDailyCalories : 0}
            max={key === "calories" ? 6000 : 1000}
            step={key === "calories" ? "1" : "0.1"}
            value={targets[key]}
            aria-invalid={key === "calories" && feedback?.kind === "low"}
            aria-describedby={
              key === "calories" && feedback
                ? `${prefix}calorie-feedback`
                : undefined
            }
            required
            onChange={(e) => edit(key, e.target.value)}
          />
        ))}
      </div>
      {feedback && (
        <PandaMessage
          expression="worried"
          id={`${prefix}calorie-feedback`}
          className={`target-feedback ${feedback.kind}`}
        >
          <span>
            <strong>{feedback.title}</strong>
            <span>{feedback.message}</span>
          </span>
        </PandaMessage>
      )}
      {busy ? (
        <WorkingStatus mascot>Balancing your daily targets…</WorkingStatus>
      ) : (
        status &&
        !feedback && (
          <PandaMessage
            expression={status.expression}
            size={32}
            className="form-hint"
          >
            {status.message}
          </PandaMessage>
        )
      )}
    </div>
  );
}
