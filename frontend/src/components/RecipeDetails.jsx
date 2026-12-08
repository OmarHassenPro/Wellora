import { useState } from "react";
import { Link } from "react-router-dom";
import { Dialog, Field, Icon, Pill, PremiumBadge } from "./UI";
import PhotoField from "./PhotoField";
import RecipeFlag from "./RecipeFlag";
import RecipeArtwork from "./RecipeArtwork";
import { ingredientIcon } from "../data/ingredientIcons";
import { featuredCouscous } from "../data/featuredCouscous";
import { kitchenDescription } from "../data/kitchen";
import { useApp } from "../context/AppContext";
import { today, scaleNutrition, round, uid } from "../lib/core";
import { post } from "../lib/api";
import { savePhoto, removePhoto } from "../lib/photos";
import CookMode from "./CookMode";
import { ingredientAlternative } from "../data/ingredientAlternatives";
import { priceSourceLabel } from "../lib/shoppingPrices";
import RecipePrice from "./RecipePrice";
import RecipeEditor from "./RecipeEditor";
import PlaceVariation from "./PlaceVariation";

export function RecipeDetails(props) {
  return (
    props.recipe && (
      <RecipeContent
        key={props.recipe.variantId ?? props.recipe.id}
        {...props}
      />
    )
  );
}

function RecipeContent({
  recipe,
  onHide,
  onLog,
  initialServings,
  startCooking = false,
  planEntry,
}) {
  const { user, notify, db, mutate } = useApp();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [cooking, setCooking] = useState(
    () => startCooking && !user?.profile?.allergies?.length,
  );
  const [customizing, setCustomizing] = useState(false);
  const [note, setNote] = useState(
    () =>
      user?.recipeNotes?.find((row) => row.recipeId === recipe.id)?.text || "",
  );
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState("");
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
            state={{ returnTo: "/recipes" }}
          >
            Explore Pro <Icon name="arrow" size={16} />
          </Link>
        </div>
      </Dialog>
    );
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
  const story = recipe.culture;
  const currentRecipe = db.recipes.find((row) => row.id === recipe.id);
  const productsByIngredient = new Map(
    (currentRecipe?.ingredients || recipe.ingredients).map((part) => [
      part.key,
      part.groceryProducts,
    ]),
  );
  async function report() {
    try {
      await post("/records/report", { recipeId: recipe.id, reason });
      setReason("");
      setError("");
      notify("Recipe report sent.");
    } catch (error) {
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
          key={`${recipe.id}/${initialServings ?? recipe.servings}`}
          recipeId={recipe.id}
          initialServings={initialServings ?? recipe.servings}
        />
      )}
      {recipe.variantId &&
        !planEntry &&
        !blocked &&
        user?.membership?.tier === "pro" && (
          <PlaceVariation recipe={recipe} onSaved={onHide} />
        )}
      <section className="recipe-story">
        <h3>The story behind the dish</h3>
        <p>{story?.paragraph}</p>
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
              .filter((url) => /^https?:\/\//.test(url))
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
                .map((name) => name.replaceAll("_", " "))
                .join(", ")}
              .{" "}
            </strong>
          )}
          {recipe.allergenUncertainty ||
            "Check actual labels and cross-contact for each ingredient."}
          {blocked &&
            " Use manual logging after checking product labels for your saved allergies."}
        </div>
      </div>
      <div className="recipe-detail-grid">
        <section>
          <h3>Ingredients for the full recipe</h3>
          <ul className="ingredient-list">
            {recipe.ingredients.map((item, index) => {
              const alternative = ingredientAlternative(
                item,
                db.ingredientBases,
                user?.profile,
              );
              return (
                <li key={`${item.key}-${index}`}>
                  <div>
                    <span className="ingredient-icon" aria-hidden="true">
                      {ingredientIcon(item)}
                    </span>
                    {item.name}
                    <small className="d-block muted">{item.weight_basis}</small>
                    {alternative && (
                      <small className="d-block muted">
                        Alternative: {alternative.name}. {alternative.tip}
                      </small>
                    )}
                    {user &&
                      (productsByIngredient.get(item.key) || []).map(
                        (product) => (
                          <Link
                            className="ingredient-grocery-link"
                            key={product.id}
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
              setNoteBusy(true);
              setNoteError("");
              try {
                await mutate("/records/recipe-note", {
                  recipeId: recipe.id,
                  text: note,
                });
                notify(
                  note.trim() ? "Recipe note saved." : "Recipe note cleared.",
                );
              } catch (error) {
                setNoteError(error.message);
              } finally {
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
  return new URL(url).hostname.replace(/^www\./, "");
}

export function LogRecipeDialog({ recipe, entry, initialServings, onHide }) {
  const { user, mutate, notify } = useApp();
  const [servings, setServings] = useState(
    initialServings || entry?.servings || 1,
  );
  const [date, setDate] = useState(entry?.date || today());
  const [slot, setSlot] = useState(entry?.slot || recipe.category);
  const [deduct, setDeduct] = useState(false);
  const [saveMeal, setSaveMeal] = useState(false);
  const [file, setFile] = useState(null);
  const [crop, setCrop] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestId] = useState(uid);
  const n = scaleNutrition(recipe.nutrition, servings);
  const blocked = Boolean(user.profile?.allergies?.length);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    let photo;
    try {
      if (file) photo = await savePhoto(file, "meal", crop);
      await mutate("/records/food", {
        id: requestId,
        date,
        slot,
        servings,
        recipeId: recipe.id,
        variantId: recipe.variantId,
        planId: entry?.id,
        mode: "recipe",
        photo,
        saveMeal,
        deduct,
      });
      notify("Meal added to your food log.");
      onHide();
    } catch (error) {
      if (photo) await removePhoto(photo).catch(() => {});
      setError(error.message);
    } finally {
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
            value={date}
            max={today()}
            readOnly={Boolean(entry)}
            required
            onChange={(event) => setDate(event.target.value)}
          />
          <Field label="Meal" id="log-slot">
            <select
              id="log-slot"
              value={slot}
              disabled={Boolean(entry)}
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
