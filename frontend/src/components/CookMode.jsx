import { useEffect, useRef, useState } from "react";
import { round } from "../lib/core";
import { ingredientAlternative } from "../data/ingredientAlternatives";
import { Field, Icon, Panda } from "./UI";
import "./cook-mode.css";

export default function CookMode({
  recipe,
  bases,
  profile,
  initialServings,
  onClose,
}) {
  const [servings, setServings] = useState(initialServings || recipe.servings);
  const [step, setStep] = useState(0);
  const [minutes, setMinutes] = useState(5);
  const [deadline, setDeadline] = useState(null);
  const [now, setNow] = useState(Date.now);
  const [swaps, setSwaps] = useState({});
  const [checked, setChecked] = useState({});
  const [complete, setComplete] = useState(false);
  const completionHeading = useRef(null);
  const prepared = Object.values(checked).filter(Boolean).length;
  const finished = deadline && now >= deadline;
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const instruction = recipe.instructions[step];
  useEffect(() => {
    if (!deadline || finished) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [deadline, finished]);
  useEffect(() => {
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
            <button className="btn-primary" onClick={onClose}>
              Back to recipe
            </button>
            <button className="btn-soft" onClick={() => setComplete(false)}>
              Review last step
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="action-row">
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
              value={step + 1}
              aria-label="Current cooking step"
            />
            <h3 key={step} className="cook-instruction">
              {instruction}
            </h3>
            <div className="action-row">
              <button
                className="btn-soft"
                disabled={step === 0}
                onClick={() => setStep(step - 1)}
              >
                Previous
              </button>
              <button
                className="btn-primary"
                onClick={
                  step + 1 === recipe.instructions.length
                    ? () => setComplete(true)
                    : () => setStep(step + 1)
                }
              >
                {step + 1 === recipe.instructions.length
                  ? "Finish cooking"
                  : "Next step"}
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
                const alternative = ingredientAlternative(part, bases, profile);
                const selected = swaps[index] && alternative;
                return (
                  <li key={index}>
                    <div>
                      <label className="check-label">
                        <input
                          type="checkbox"
                          checked={Boolean(checked[index])}
                          onChange={(event) =>
                            setChecked({
                              ...checked,
                              [index]: event.target.checked,
                            })
                          }
                        />
                        {selected ? alternative.name : part.name}
                      </label>
                      {alternative && (
                        <button
                          className="text-button"
                          onClick={() => {
                            setSwaps({ ...swaps, [index]: !selected });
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
      {(!complete || deadline) && (
        <div className="cook-timer action-row">
          <Icon name="clock" size={20} />
          <Field
            label="Timer minutes"
            name="cooking-timer"
            type="number"
            min="1"
            max="180"
            value={minutes}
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
              disabled={Number(minutes) < 1 || Number(minutes) > 180}
              onClick={() => {
                const start = Date.now();
                setNow(start);
                setDeadline(start + Number(minutes) * 60000);
              }}
            >
              Start timer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
