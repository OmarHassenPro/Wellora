import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import {
  calorieTargetFeedback,
  minimumDailyCalories,
  validateTargets,
} from "../../lib/core";
import { balanceTargets } from "../../lib/targetBalance";
import { Field, PandaMessage, WorkingStatus } from "../shared/UI";

// Map nutrient keys to their display units.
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
  // Linked editing redistributes the remaining energy among the other macros.
  const [linked, setLinked] = useState(true);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  // Goal feedback is calculated from the current draft before any request finishes.
  const feedback = calorieTargetFeedback(profile, targets.calories);
  // Keep the active controller available between keystrokes.
  const pending = useRef();
  const timer = useRef();
  // Do not use a partially typed value as a calculation baseline.
  const lastValid = useRef(targets);
  // Preserve a valid starting point while someone clears and retypes a number.
  useEffect(() => {
    if (
      Object.values(targets).every(Number.isFinite) &&
      validateTargets(targets)
    )
      lastValid.current = targets;
  }, [targets]);
  // Cancel delayed work as well as any request already in progress.
  function cancel() {
    // Stop both the delayed calculation and any active request.
    clearTimeout(timer.current);
    pending.current?.abort();
    pending.current = null;
  }
  useEffect(
    () => () => {
      cancel();
      // Release the parent form if the editor closes mid-request.
      onBusy(false);
    },
    [onBusy],
  );
  // Release both editor and parent busy states together.
  function finish() {
    setBusy(false);
    onBusy(false);
  }
  // Treat the field being edited as fixed during balancing.
  function edit(field, rawValue) {
    cancel();
    // Clear feedback about the last calculation as soon as the next edit begins.
    setStatus(null);
    // Keep blank input distinct from an explicit zero.
    const value = rawValue === "" ? "" : Number(rawValue);
    const draft = { ...targets, [field]: value };
    // Pass incomplete or unlinked edits through without rebalancing.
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
    // Base the next adjustment on the last consistent set of targets.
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
    // Give each calculation an independent cancellation signal.
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    onBusy(true);
    // Wait for typing to pause before requesting a second calculation.
    timer.current = setTimeout(async () => {
      try {
        const data = await api("/ai/targets", {
          method: "POST",
          signal: controller.signal,
          // Send the edited field separately so its value stays fixed.
          body: { previous, field, value },
        });
        // Ignore responses overtaken by a newer edit.
        if (controller.signal.aborted) return;
        onChange(data.targets);
        // Use the accepted result as the baseline for the next edit.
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
        // Suppress errors from superseded edits.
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
        // Expose linked editing as a toggle.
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
            // Read every field from the same balanced result.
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
