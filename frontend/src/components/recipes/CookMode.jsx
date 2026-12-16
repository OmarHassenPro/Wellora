import IngredientEmoji from "../shared/IngredientEmoji";
import { useEffect, useRef, useState } from "react";
import { round } from "../../lib/core";
import { ingredientAlternative } from "../../data/ingredientAlternatives";
import { Field, Icon, Panda } from "../shared/UI";
import RecipeArtwork from "./RecipeArtwork";
import CookingTimers, { readCookState, storeCookState } from "./CookingTimers";
import "./cook-mode.css";

export default function CookMode({
  recipe,
  bases,
  profile,
  initialServings,
  onClose,
  onLog,
  proSessionKey,
}) {
  // Read saved progress only when this cook first mounts.
  const [remembered] = useState(() =>
    proSessionKey ? readCookState(proSessionKey, {}) : {},
  );
  // Scale the cooking view to the portions chosen before opening it.
  const [servings, setServings] = useState(
    // Resume the saved portion before considering recipe defaults.
    remembered.servings || initialServings || recipe.servings,
  );
  const [step, setStep] = useState(() =>
    // Clamp the restored step if the recipe now has fewer instructions.
    Math.min(recipe.instructions.length - 1, remembered.step ?? 0),
  );
  const [minutes, setMinutes] = useState(5);
  // Store an absolute end time to survive delayed browser ticks.
  const [deadline, setDeadline] = useState(null);
  const [now, setNow] = useState(Date.now);
  const [swaps, setSwaps] = useState(remembered.swaps ?? {});
  // Restore ingredient readiness independently of the step number.
  const [checked, setChecked] = useState(remembered.checked ?? {});
  const [complete, setComplete] = useState(Boolean(remembered.complete));
  const completionHeading = useRef(null);
  // Count only checked ingredients in the preparation total.
  const prepared = Object.values(checked).filter(Boolean).length;
  // Compare timestamps so a sleeping tab can catch up.
  const finished = deadline && now >= deadline;
  // Use the deadline so background tabs catch up when reopened.
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  // Use the current step index to select the instruction.
  // The step index selects a single instruction from the recipe being cooked.
  const instruction = recipe.instructions[step];
  useEffect(() => {
    // Save cooking progress only when the caller provided a resumable session key.
    if (proSessionKey)
      storeCookState(proSessionKey, {
        servings,
        step,
        swaps,
        checked,
        complete,
      });
  }, [proSessionKey, servings, step, swaps, checked, complete]);
  useEffect(() => {
    // Stop polling once the deadline passes.
    if (!deadline || finished) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    // Clear the old interval when the deadline changes.
    return () => clearInterval(tick);
  }, [deadline, finished]);
  // Move keyboard focus to the result when the step controls disappear.
  useEffect(() => {
    // Move keyboard focus to the completion message.
    if (complete) completionHeading.current?.focus();
  }, [complete]);
  return (
    <div className="cook-mode">
      {complete ? (
        <section className="cook-step cook-finished">
          <Panda expression="happy" size={72} />
          <h3 ref={completionHeading} tabIndex={-1}>
            Cooking complete
          </h3>
          <p>{recipe.name}</p>
          <div className="action-row">
            {onLog && (
              <button className="btn-primary" onClick={() => onLog(servings)}>
                Log this meal
              </button>
            )}
            <button className="btn-primary" onClick={onClose}>
              Back to recipe
            </button>
            <button className="btn-soft" onClick={() => setComplete(false)}>
              Review last step
            </button>
            {proSessionKey && (
              <button
                className="btn-soft"
                // Restart the checklist without leaving the current recipe.
                onClick={() => {
                  setStep(0);
                  // A new cook must repeat preparation checks.
                  setChecked({});
                  setSwaps({});
                  setComplete(false);
                }}
              >
                Start a new cook
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="cook-toolbar">
            {proSessionKey && (
              <div className="cook-pro-art">
                <RecipeArtwork recipe={recipe} />
              </div>
            )}
            <button className="btn-soft" onClick={onClose}>
              Back to recipe
            </button>
            <Field
              label="Servings"
              name="cooking-servings"
              type="number"
              min=".1"
              max="30"
              step=".1"
              // Keep ingredient quantities tied to the selected portions.
              value={servings}
              onChange={(e) => setServings(e.target.value)}
            />
          </div>
          <div className="cook-step" aria-live="polite">
            <p className="eyebrow">
              Step {step + 1} of {recipe.instructions.length}
            </p>
            <progress
              className="cook-progress"
              max={recipe.instructions.length}
              // Convert the array index to a human-readable step number.
              value={step + 1}
              aria-label="Current cooking step"
            />
            <h3 key={step} className="cook-instruction">
              {instruction}
            </h3>
            <div className="action-row cook-navigation">
              <button
                className="btn-soft"
                // Prevent a negative instruction index.
                disabled={step === 0}
                // Move back without clearing prepared ingredients.
                onClick={() => setStep(step - 1)}
              >
                <span aria-hidden="true">←</span> Previous
              </button>
              <button
                className="btn-primary"
                // Turn the last advance into completion instead of reading past the array.
                onClick={
                  step + 1 === recipe.instructions.length
                    ? () => setComplete(true)
                    : () => setStep(step + 1)
                }
              >
                {step + 1 === recipe.instructions.length
                  ? "Finish cooking"
                  : "Next step"}{" "}
                <Icon
                  name={
                    step + 1 === recipe.instructions.length ? "check" : "arrow"
                  }
                  size={16}
                />
              </button>
            </div>
          </div>
          <details open className="cook-ingredients">
            <summary>
              Ingredients for this cook
              <small className="cook-prepared">
                {prepared}/{recipe.ingredients.length} ready
              </small>
            </summary>
            <ul className="ingredient-list">
              {recipe.ingredients.map((part, index) => {
                // Resolve the alternative using the current profile before offering a swap.
                const alternative = ingredientAlternative(part, bases, profile);
                // Only apply a saved swap while its alternative still exists.
                const selected = swaps[index] && alternative;
                return (
                  <li key={index}>
                    <div>
                      <label className="check-label">
                        <input
                          type="checkbox"
                          // Treat an unseen ingredient as unchecked.
                          checked={Boolean(checked[index])}
                          onChange={(event) =>
                            // Preserve the other ingredient flags on each change.
                            setChecked({
                              ...checked,
                              [index]: event.target.checked,
                            })
                          }
                        />
                        <IngredientEmoji item={selected || part} />
                        {selected ? alternative.name : part.name}
                      </label>
                      {alternative && (
                        <button
                          className="text-button"
                          onClick={() => {
                            // Track replacements by row so duplicate ingredients remain independent.
                            setSwaps({ ...swaps, [index]: !selected });
                            // A replacement ingredient needs its own readiness check.
                            setChecked({ ...checked, [index]: false });
                          }}
                        >
                          {selected
                            ? `Use ${part.name} again`
                            : `Try ${alternative.name}`}
                        </button>
                      )}
                      {selected && (
                        <small className="d-block muted">
                          {alternative.tip}
                        </small>
                      )}
                    </div>
                    <strong>
                      {round(
                        (part.quantity *
                          Math.min(
                            30,
                            Math.max(0.1, Number(servings) || recipe.servings),
                          )) /
                          recipe.servings,
                        1,
                      )}{" "}
                      {part.unit}
                    </strong>
                  </li>
                );
              })}
            </ul>
            <p className="form-hint">
              Check package labels and adjust amounts mentioned in the steps to
              your servings. Cooking swaps here leave the saved recipe,
              nutrition and basket as originally calculated.
            </p>
          </details>
        </>
      )}
      {proSessionKey ? (
        <CookingTimers storageKey={`${proSessionKey}:timers`} />
      ) : (
        (!complete || deadline) && (
          <div className="cook-timer action-row">
            <Icon name="clock" size={20} />
            <Field
              label="Timer minutes"
              name="cooking-timer"
              type="number"
              min="1"
              max="180"
              // Store timer input separately from an active deadline.
              value={minutes}
              // Allow intermediate edits before converting the duration.
              onChange={(e) => setMinutes(e.target.value)}
              disabled={Boolean(deadline && !finished)}
            />
            {deadline ? (
              <>
                {finished && <Panda expression="happy" size={34} />}
                <strong role={finished ? "status" : "timer"}>
                  {finished
                    ? "Timer finished"
                    : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}
                </strong>
                <button className="btn-soft" onClick={() => setDeadline(null)}>
                  Clear timer
                </button>
              </>
            ) : (
              <button
                className="btn-soft"
                // Reject unsupported durations before starting the clock.
                disabled={Number(minutes) < 1 || Number(minutes) > 180}
                onClick={() => {
                  // Use the same clock reading for the timer and its display.
                  const start = Date.now();
                  setNow(start);
                  setDeadline(start + Number(minutes) * 60000);
                }}
              >
                Start timer
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
