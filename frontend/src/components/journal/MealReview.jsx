import { useState } from "react";
import { Dialog, Field, Icon, PandaMessage } from "../shared/UI";
import { useApp } from "../../context/AppContext";
import "../shared/meal-feedback.css";

export const mealRatings = [
  { id: "like", label: "I'd make it again", icon: "heart" },
  { id: "dislike", label: "Not for me", icon: "close" },
  { id: "effort", label: "Too much effort", icon: "clock" },
];

// A review is tied to a logged serving, so the same recipe can receive later feedback.
export default function MealReview({ log, previous, onClose }) {
  const { mutate, notify } = useApp();
  // Restore the last rating when editing an existing review.
  const [rating, setRating] = useState(previous?.rating ?? "");
  const [ingredient, setIngredient] = useState(previous?.ingredient ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Offer each ingredient once even if it appears in several portions.
  // Use the ingredients as logged, even if the recipe has changed.
  const ingredients = new Map(
    log.snapshot.ingredients
      // Only ingredients with stable IDs can be linked to feedback.
      .filter(({ foodId }) => foodId)
      .map(({ foodId, name }) => [foodId, name]),
  );

  // Save the rating and ingredient feedback as a single review.
  async function save(nextRating) {
    setBusy(true);
    setError("");
    try {
      // Accept a separate rating argument so removal can send an empty value.
      await mutate("/records/meal-review", {
        // Attach feedback to the logged meal so repeated dishes stay distinct.
        id: log.id,
        // Submit the rating chosen for this action even if React has not rendered it yet.
        rating: nextRating,
        // An effort rating describes preparation rather than an ingredient.
        ingredient:
          nextRating && nextRating !== "effort" && ingredient
            ? ingredient
            : undefined,
      });
      // An empty rating removes the existing review.
      notify(
        nextRating
          ? "Meal review saved. Wellora will use it in future plans."
          : "Meal review removed.",
      );
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog show title="Review this meal" onHide={() => !busy && onClose()}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(rating);
        }}
      >
        <p className="meal-feedback-intro">
          <strong>{log.name}</strong>
        </p>
        <PandaMessage expression="happy">
          Your reviews help Wellora pick dishes you'll want to cook again.
        </PandaMessage>
        <fieldset className="meal-review-options" disabled={busy}>
          <legend>How was it?</legend>
          {mealRatings.map((option) => (
            <label key={option.id}>
              <input
                type="radio"
                name="meal-rating"
                value={option.id}
                checked={rating === option.id}
                onChange={() => {
                  setRating(option.id);
                  // Clear the selected ingredient when rating preparation effort.
                  if (option.id === "effort") setIngredient("");
                }}
                required
              />
              <Icon name={option.icon} size={17} /> {option.label}
            </label>
          ))}
        </fieldset>
        {/* Only taste feedback can target an individual ingredient. */}
        {(rating === "like" || rating === "dislike") &&
          ingredients.size > 0 && (
            <Field
              label="Was there a particular ingredient?"
              id="review-ingredient"
            >
              <select
                id="review-ingredient"
                value={ingredient}
                disabled={busy}
                onChange={(event) => setIngredient(event.target.value)}
              >
                <option value="">Whole dish</option>
                {/* Use stable food IDs as values even when ingredient names repeat. */}
                {[...ingredients].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {previous && (
            <button
              type="button"
              className="text-button"
              onClick={() => save(null)}
              disabled={busy}
            >
              Remove review
            </button>
          )}
          <button className="btn-primary" disabled={busy || !rating}>
            {busy ? "Saving…" : "Save review"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
