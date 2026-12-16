import { useEffect, useId, useState } from "react";
import { api } from "../../lib/api";
import { money } from "../../lib/core";
import { Field, Icon } from "../shared/UI";

export default function RecipePrice({ recipeId, initialServings }) {
  // Give each price panel its own accessible heading ID.
  const id = useId();
  // Preserve the typed value while the portion field is temporarily incomplete.
  const [input, setInput] = useState(String(initialServings));
  // Keep the priced serving count separate from the text being edited.
  const [servings, setServings] = useState(initialServings);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  // Reprice the selected serving count without reloading the whole recipe.
  useEffect(() => {
    const controller = new AbortController();
    api(
      // Escape the recipe ID as a single URL segment.
      `/catalogue/recipes/${encodeURIComponent(recipeId)}/price?servings=${servings}`,
      {
        // Tie this price request to the current portion so superseded work can be cancelled.
        signal: controller.signal,
      },
    )
      .then((data) => {
        // Ignore a late quote for the previous serving count.
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((err) => {
        // Cancelled requests should leave the error area empty.
        if (!controller.signal.aborted) setError(err.message);
      });
    // Cancel the previous quote when the serving count changes.
    return () => controller.abort();
  }, [recipeId, servings]);

  return (
    <section className="note-box recipe-price-breakdown" aria-labelledby={id}>
      <h3 id={id}>What this meal costs</h3>
      <form
        className="action-row"
        onSubmit={(event) => {
          event.preventDefault();
          // Avoid repricing equivalent inputs such as 2 and 2.0.
          if (Number(input) === servings) return;
          setError("");
          // Hide the old amount while the new price loads.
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
