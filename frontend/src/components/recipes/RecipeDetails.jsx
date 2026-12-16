import IngredientEmoji from "../shared/IngredientEmoji";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Dialog, Field, Icon, Pill, PremiumBadge } from "../shared/UI";
import PhotoField from "../shared/PhotoField";
import RecipeFlag from "./RecipeFlag";
import RecipeArtwork from "./RecipeArtwork";
import { featuredCouscous } from "../../data/featuredCouscous";
import { kitchenDescription } from "../../data/kitchen";
import { useApp } from "../../context/AppContext";
import { today, scaleNutrition, round, uid } from "../../lib/core";
import { post } from "../../lib/api";
import { savePhoto, removePhoto } from "../../lib/photos";
import CookMode from "./CookMode";
import { ingredientAlternative } from "../../data/ingredientAlternatives";
import { priceSourceLabel } from "../../lib/shoppingPrices";
import RecipePrice from "./RecipePrice";
import RecipeEditor from "./RecipeEditor";
import PlaceVariation from "./PlaceVariation";

// Keep the outer wrapper mounted when no dish is selected.
// Key the content by variation so switching dishes resets the previous editor state.
export function RecipeDetails(props) {
  // Remount the detail view when switching recipe variants.
  return (
    props.recipe && (
      <RecipeContent
        key={props.recipe.variantId ?? props.recipe.id}
        {...props}
      />
    )
  );
}

// Scope cooking and note state to this particular variation.
function RecipeContent({
  recipe,
  onHide,
  onLog,
  initialServings,
  startCooking = false,
  planEntry,
}) {
  // Read both member preferences and shared recipe data.
  const { user, notify, db, mutate } = useApp();
  // Reporting a catalogue issue uses a separate draft from the member's private note.
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [cooking, setCooking] = useState(
    () => startCooking && !user?.profile?.allergies?.length,
  );
  // Editing ingredients is a different interaction from changing the serving count.
  const [customizing, setCustomizing] = useState(false);
  // Load the member's saved note for this recipe into the editor.
  const [note, setNote] = useState(
    () =>
      user?.recipeNotes?.find((row) => row.recipeId === recipe.id)?.text || "",
  );
  // Track note saves separately from other recipe actions.
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState("");
  // Render the locked preview before entering the full recipe view.
  if (recipe.locked)
    return (
      <Dialog show onHide={onHide} title={recipe.name}>
        <div className="recipe-paywall">
          <RecipeArtwork recipe={recipe} />
          <PremiumBadge>Wellora Pro</PremiumBadge>
          <h3>Cook this recipe with Pro</h3>
          <p>
            Unlock the ingredients, cooking steps and story for this dish, plus
            the rest of the Pro collection.
          </p>
          <Link
            className="btn-primary"
            to="/my-plan"
            // Give the plan page a route back to the catalogue.
            state={{ returnTo: "/recipes" }}
          >
            Explore Pro <Icon name="arrow" size={16} />
          </Link>
        </div>
      </Dialog>
    );
  // This check detects any listed allergy, regardless of the dish.
  const blocked = Boolean(user?.profile?.allergies?.length);
  if (customizing && user?.membership?.tier === "pro")
    return (
      <RecipeEditor
        recipe={recipe}
        initialServings={initialServings}
        planEntry={planEntry}
        onClose={() => setCustomizing(false)}
      />
    );
  // Read the cultural story from the recipe's catalogue data.
  const story = recipe.culture;
  // Prefer current product links when viewing an older recipe snapshot.
  const currentRecipe = db.recipes.find((row) => row.id === recipe.id);
  // Match products by ingredient key, regardless of list order.
  const productsByIngredient = new Map(
    (currentRecipe?.ingredients || recipe.ingredients).map((part) => [
      part.key,
      part.groceryProducts,
    ]),
  );
  // Report catalogue issues separately from private member notes.
  async function report() {
    try {
      // Identify the dish without uploading its entire snapshot.
      await post("/records/report", { recipeId: recipe.id, reason });
      // Keep the report draft intact if submission fails.
      setReason("");
      setError("");
      notify("Recipe report sent.");
    } catch (error) {
      // Leave the reason available for correction on failure.
      setError(error.message);
    }
  }
  if (cooking)
    return (
      <Dialog
        show
        onHide={onHide}
        title={`Cook now · ${recipe.name}`}
        wide
        scrollable
        className={user?.membership?.tier === "pro" ? "cook-immersive" : ""}
      >
        <CookMode
          recipe={recipe}
          bases={db.ingredientBases}
          profile={user?.profile}
          initialServings={initialServings}
          proSessionKey={
            user?.membership?.tier === "pro"
              ? `wellora:cook:${user.id}:${recipe.id}:${recipe.version ?? "base"}`
              : undefined
          }
          onLog={onLog ? (servings) => onLog(recipe, servings) : undefined}
          onClose={() => setCooking(false)}
        />
      </Dialog>
    );
  return (
    <Dialog show onHide={onHide} title={recipe.name} wide>
      <div className="recipe-detail-top">
        <div className="detail-emoji">
          <RecipeArtwork recipe={recipe} />
        </div>
        <div>
          <Pill>
            {recipe.reviewStatus === "draft"
              ? "Editorial draft"
              : recipe.reviewStatus}
          </Pill>
          <p className="recipe-origin">
            <RecipeFlag recipe={recipe} />
            {recipe.origin} · {recipe.category}
          </p>
          <span className="detail-meta">
            <Icon name="clock" size={17} />
            {recipe.prep} min prep · {recipe.cook} min cook · {recipe.servings}{" "}
            servings
          </span>
          <button
            className="btn-primary"
            type="button"
            disabled={blocked}
            // Enter cooking mode without navigating away from the recipe.
            onClick={() => setCooking(true)}
          >
            <Icon name="food" size={16} /> Cook now
          </button>
          {user &&
            !recipe.variantId &&
            (user.membership?.tier === "pro" ? (
              <button
                className="btn-soft"
                type="button"
                // Respect profile restrictions before launching customization.
                disabled={blocked}
                onClick={() => setCustomizing(true)}
              >
                <Icon name="spark" size={16} /> Customize with AI
              </button>
            ) : (
              <Link className="text-button" to="/my-plan">
                <Icon name="spark" size={16} /> Customize with AI · Pro
              </Link>
            ))}
          {recipe.id === featuredCouscous.id && (
            <p className="recipe-kitchen-note">
              {featuredCouscous.kitchenNote}
            </p>
          )}
        </div>
      </div>
      {user && !recipe.variantId && (
        <RecipePrice
          // Remount pricing when either dish or starting portions change.
          key={`${recipe.id}/${initialServings ?? recipe.servings}`}
          recipeId={recipe.id}
          initialServings={initialServings ?? recipe.servings}
        />
      )}
      {/* Offer placement only for a variation outside an existing slot. */}
      {recipe.variantId &&
        !planEntry &&
        !blocked &&
        user?.membership?.tier === "pro" && (
          <PlaceVariation recipe={recipe} onSaved={onHide} />
        )}
      <section className="recipe-story">
        <h3>The story behind the dish</h3>
        <p>{story?.paragraph}</p>
        {/* Distinguish cultural associations from exclusive origin claims. */}
        {recipe.originDetails?.association_not_exclusive_birthplace && (
          <p className="form-hint">
            Shown by cultural association. The dish has regional or adapted
            variations.
          </p>
        )}
        <p className="form-hint">
          {story?.verification_status?.replaceAll("_", " ")}
        </p>
        {story?.source_urls?.length > 0 && (
          <ul>
            {story.source_urls
              // Only make web URLs clickable in the source list.
              .filter((url) => /^https?:\/\//.test(url))
              // Render sources independently so each can open its own reference.
              .map((url, index) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    {story.source_ids?.[index]?.replaceAll("_", " ") ||
                      expandedSource(url)}
                  </a>
                </li>
              ))}
          </ul>
        )}
      </section>
      {recipe.funFact && (
        <aside className="recipe-fact">
          <Icon name="spark" size={20} />
          <div>
            <h3>Did you know?</h3>
            <p>{recipe.funFact}</p>
            {recipe.funFactSource && (
              <a
                href={recipe.funFactSource.url}
                target="_blank"
                rel="noreferrer"
              >
                {recipe.funFactSource.label}
              </a>
            )}
          </div>
        </aside>
      )}
      {recipe.equipment && (
        <p className="recipe-equipment">
          <Icon name="food" size={16} /> {kitchenDescription(recipe.equipment)}
        </p>
      )}
      <div className="nutrition-pills">
        {/* Use the supplied nutrient keys so variants share the same layout. */}
        {Object.entries(recipe.nutrition).map(([key, value]) => (
          <div key={key}>
            <strong>{value ?? "Unknown"}</strong>
            <small>{key === "calories" ? "kcal" : `g ${key}`}</small>
          </div>
        ))}
      </div>
      <p className="form-hint">
        Estimated nutrition per serving. {recipe.servingSize?.description}
        {recipe.nutritionDetails?.sodium_mg == null
          ? " Sodium is unknown."
          : ` Sodium ${recipe.nutritionDetails.sodium_mg} mg.`}
      </p>
      {recipe.adaptations?.length > 0 && (
        <p className="note-box">
          <strong>Grocery adaptation</strong>
          <br />
          {recipe.adaptations.join(" ")}
        </p>
      )}
      <div className={blocked ? "alert-banner" : "note-box"}>
        <div>
          {recipe.knownAllergens?.length > 0 && (
            <strong>
              Listed allergens include{" "}
              {recipe.knownAllergens
                // Convert internal identifiers into readable allergen names.
                .map((name) => name.replaceAll("_", " "))
                .join(", ")}
              .{" "}
            </strong>
          )}
          {recipe.allergenUncertainty ||
            "Check actual labels and cross-contact for each ingredient."}
          {/* Direct members with recorded allergies to manual logging. */}
          {blocked &&
            " Use manual logging after checking product labels for your saved allergies."}
        </div>
      </div>
      <div className="recipe-detail-grid">
        <section>
          <h3>Ingredients for the full recipe</h3>
          <ul className="ingredient-list">
            {recipe.ingredients.map((item, index) => {
              // Look up a grocery alternative using the member’s profile.
              const alternative = ingredientAlternative(
                item,
                db.ingredientBases,
                user?.profile,
              );
              return (
                <li key={`${item.key}-${index}`}>
                  <div>
                    <IngredientEmoji item={item} />
                    {item.name}
                    <small className="d-block muted">{item.weight_basis}</small>
                    {alternative && (
                      <small className="d-block muted">
                        Alternative: <IngredientEmoji item={alternative} />{alternative.name}. {alternative.tip}
                      </small>
                    )}
                    {/* Only signed-in viewers can open catalogue product links. */}
                    {user &&
                      (productsByIngredient.get(item.key) || []).map(
                        (product) => (
                          <Link
                            className="ingredient-grocery-link"
                            key={product.id}
                            // Encode the store product identifier as a query parameter.
                            to={`/groceries?${new URLSearchParams({ product: product.id })}`}
                          >
                            {product.store} · {product.name}
                            {priceSourceLabel(product.priceDetails) && (
                              <small className="d-block muted">
                                {priceSourceLabel(product.priceDetails)}
                              </small>
                            )}
                          </Link>
                        ),
                      )}
                  </div>
                  <strong>
                    {item.quantity} {item.unit}
                  </strong>
                </li>
              );
            })}
          </ul>
        </section>
        <section>
          <h3>Cooking instructions</h3>
          <ol className="cooking-steps">
            {recipe.instructions.map((step, index) => (
              <li key={step}>
                <span>{index + 1}</span>
                {step}
              </li>
            ))}
          </ol>
          {recipe.tags.length > 0 && (
            <p className="form-hint">{recipe.tags.join(" · ")}</p>
          )}
        </section>
      </div>
      {onLog && (
        <button
          className="btn-primary full-width"
          // Apply the allergy guard to the direct logging shortcut.
          disabled={blocked}
          onClick={() => onLog(recipe)}
        >
          <Icon name="plus" size={18} /> Log this meal
        </button>
      )}
      {user && (
        <details className="recipe-story">
          <summary>Report a catalogue issue</summary>
          <Field
            label="What should we check?"
            name="recipe-issue"
            value={reason}
            maxLength={600}
            // Keep report text independent of the private recipe note.
            onChange={(event) => setReason(event.target.value)}
          />
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button
            type="button"
            className="btn-soft"
            disabled={reason.trim().length < 5}
            onClick={report}
          >
            Send report
          </button>
        </details>
      )}
      {user && !user.demo && (
        <details className="recipe-story">
          <summary>My private recipe note</summary>
          <Field label="Recipe note" id="private-recipe-note">
            <textarea
              id="private-recipe-note"
              rows={3}
              maxLength={500}
              // Keep unsaved note edits local until confirmation.
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
          {noteError && (
            <p className="form-error" role="alert">
              {noteError}
            </p>
          )}
          <button
            className="btn-soft"
            disabled={noteBusy}
            onClick={async () => {
              // Prevent overlapping note saves on this dish.
              setNoteBusy(true);
              // Clear the previous note failure without resetting recipe feedback.
              setNoteError("");
              try {
                // Send the edited note through the shared account update flow.
                await mutate("/records/recipe-note", {
                  recipeId: recipe.id,
                  text: note,
                });
                // A blank note is a deletion after trimming whitespace.
                notify(
                  note.trim() ? "Recipe note saved." : "Recipe note cleared.",
                );
              } catch (error) {
                // Keep a failed save message next to the note editor.
                setNoteError(error.message);
              } finally {
                // Release the note editor even if the journal update failed.
                setNoteBusy(false);
              }
            }}
          >
            Save note
          </button>
        </details>
      )}
    </Dialog>
  );
}

function expandedSource(url) {
  // Drop the common host prefix while keeping the destination intact.
  return new URL(url).hostname.replace(/^www\./, "");
}

// Share the same journal mutation path as manual food entries.
// Support both planned meals and standalone recipe logs.
export function LogRecipeDialog({ recipe, entry, initialServings, onHide }) {
  const { user, mutate, notify } = useApp();
  // An explicit portion overrides the planned serving size.
  const [servings, setServings] = useState(
    initialServings || entry?.servings || 1,
  );
  const [date, setDate] = useState(entry?.date || today());
  // Prefill the slot from the plan, or from the recipe category when logging directly.
  const [slot, setSlot] = useState(entry?.slot || recipe.category);
  // Pantry deduction is a separate choice from recording nutrition.
  const [deduct, setDeduct] = useState(false);
  const [saveMeal, setSaveMeal] = useState(false);
  const [file, setFile] = useState(null);
  const [crop, setCrop] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Keep one request ID across retries in this dialog.
  const [requestId] = useState(uid);
  // Recalculate the displayed nutrition when servings change.
  const n = scaleNutrition(recipe.nutrition, servings);
  const blocked = Boolean(user.profile?.allergies?.length);

  // Use one submission path for photo and text-only logs.
  async function save(event) {
    event.preventDefault();
    // Keep the submit control locked through upload and persistence.
    setBusy(true);
    // Remove stale validation messages before a retry.
    setError("");
    let photo;
    try {
      // Upload an attached photo first so the log can reference its ID.
      if (file) photo = await savePhoto(file, "meal", crop);
      // Send the recipe and portion so the server can calculate the saved totals.
      await mutate("/records/food", {
        id: requestId,
        date,
        slot,
        servings,
        recipeId: recipe.id,
        // Preserve the customized version when logging a variant.
        variantId: recipe.variantId,
        // Link the log to this planned occurrence of the dish.
        planId: entry?.id,
        mode: "recipe",
        photo,
        saveMeal,
        deduct,
      });
      notify("Meal added to your food log.");
      // Close the dialog once the food log is saved.
      onHide();
    } catch (error) {
      // Clean up the upload if the log could not be saved.
      // Ignore cleanup failures so the original save error stays visible.
      if (photo) await removePhoto(photo).catch(() => {});
      setError(error.message);
    } finally {
      // Allow retry even after photo cleanup fails.
      setBusy(false);
    }
  }

  return (
    <Dialog show onHide={onHide} title={`Log ${recipe.name}`}>
      <form onSubmit={save}>
        <div className="log-recipe-hero">
          <span>
            <RecipeArtwork recipe={recipe} />
          </span>
          <div>
            <h3>{round(n.calories)} kcal</h3>
            <p>
              {round(n.protein)} g protein · {round(n.carbs)} g carbs ·{" "}
              {round(n.fat)} g fat · estimated
            </p>
          </div>
        </div>
        <div className="form-grid">
          <Field
            label="Date"
            name="log-date"
            type="date"
            // Start from the planned day when a plan entry exists.
            value={date}
            max={today()}
            // Planned entries keep their original date and meal slot.
            readOnly={Boolean(entry)}
            required
            onChange={(event) => setDate(event.target.value)}
          />
          <Field label="Meal" id="log-slot">
            <select
              id="log-slot"
              value={slot}
              disabled={Boolean(entry)}
              // Track manual meal slots separately from recipe categories.
              onChange={(event) => setSlot(event.target.value)}
            >
              {["Breakfast", "Lunch", "Dinner", "Snack"].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field
            label="Servings eaten"
            name="servings"
            type="number"
            min=".1"
            max="30"
            step=".1"
            value={servings}
            required
            onChange={(event) => setServings(Number(event.target.value))}
          />
        </div>
        {!user.demo && (
          <PhotoField
            name="recipe-meal-photo"
            file={file}
            // Pass the attachment to the save handler for deferred upload.
            onChange={setFile}
            crop={crop}
            onCrop={setCrop}
            onRemove={() => setFile(null)}
          />
        )}
        {!entry?.leftoverFrom && (
          <label className="check-label">
            <input
              type="checkbox"
              // Keep pantry deduction independent of the decision to save a meal.
              checked={deduct}
              onChange={(event) => setDeduct(event.target.checked)}
            />
            Deduct matching ingredients from My kitchen
            {entry?.extra
              ? `, including ${entry.extra} extra servings cooked`
              : ""}
          </label>
        )}
        <label className="check-label">
          <input
            type="checkbox"
            // Reusing a meal is optional even when logging it.
            checked={saveMeal}
            onChange={(event) => setSaveMeal(event.target.checked)}
          />{" "}
          Save meal for reuse
        </label>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <button
          className="btn-primary full-width"
          disabled={busy || blocked}
          type="submit"
        >
          <Icon name="check" size={18} />
          {busy ? "Saving…" : "Confirm meal"}
        </button>
      </form>
    </Dialog>
  );
}
