import { useEffect, useId, useState } from "react";
import { api } from "../../lib/api";
import { money } from "../../lib/core";
import { Field, Icon } from "../shared/UI";

export default function RecipePrice({ recipeId, initialServings }) {
  const id = useId();
  const [input, setInput] = useState(String(initialServings));
  const [servings, setServings] = useState(initialServings);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api(
      `/catalogue/recipes/${encodeURIComponent(recipeId)}/price?servings=${servings}`,
      {
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [recipeId, servings]);

  return (
    <section className="note-box recipe-price-breakdown" aria-labelledby={id}>
      <h3 id={id}>What this meal costs</h3>
      <form
        className="action-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (Number(input) === servings) return;
          setError("");
          setResult(null);
          setServings(Number(input));
        }}
      >
        <Field
          label="Servings to price"
          name="price-servings"
          type="number"
          min=".1"
          max="30"
          step="any"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          required
        />
        <button
          className="btn-soft"
          type="submit"
          disabled={Number(input) === servings}
        >
          Update estimate
        </button>
      </form>
      {error && (
        <p className="form-hint" role="status">
          {error}
        </p>
      )}
      {!result && !error && (
        <p className="form-hint" role="status">
          Checking your pantry and catalogue prices…
        </p>
      )}
      {result && (
        <>
          <dl className="recipe-price-summary" aria-live="polite">
            <div>
              <dt>Ingredients used</dt>
              <dd>
                {result.ingredientValue == null
                  ? "—"
                  : money(result.ingredientValue)}
              </dd>
            </div>
            <div>
              <dt>Cost per serving</dt>
              <dd>
                {result.servingCost == null ? "—" : money(result.servingCost)}
              </dd>
            </div>
            <div>
              <dt>Additional checkout</dt>
              <dd>
                {result.checkout == null
                  ? "Incomplete estimate"
                  : money(result.checkout)}
              </dd>
            </div>
            {result.pantrySavings != null && (
              <div>
                <dt>Pantry savings</dt>
                <dd>{money(result.pantrySavings)}</dd>
              </div>
            )}
          </dl>
          <details>
            <summary>Pantry and shopping quantities</summary>
            <ul className="recipe-price-lines">
              {result.lines.map((line) => (
                <li key={line.key}>
                  <strong>{line.name}</strong>
                  <span>
                    {line.pantryUsed > 0 && (
                      <>
                        <Icon name="leaf" size={14} /> {line.pantryUsed}{" "}
                        {line.unit} on hand ·{" "}
                      </>
                    )}
                    {line.needed > 0
                      ? `${line.needed} ${line.unit} to buy`
                      : "Covered"}
                    {line.checkout === null && " · Package price unavailable"}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
