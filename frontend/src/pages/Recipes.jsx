import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Empty,
  PremiumBadge,
  WorkingStatus,
} from "../components/shared/UI";
import { RecipeDetails, LogRecipeDialog } from "../components/recipes/RecipeDetails";
import RecipeFlag from "../components/recipes/RecipeFlag";
import RecipeArtwork from "../components/recipes/RecipeArtwork";
import { recipeNutrition, isSafeRecipe, money, round } from "../lib/core";
import { kitchenFits } from "../data/kitchen";
import {
  compileFoodQuery,
  foodMatchScore,
  indexFoodFields,
} from "../data/foodSearch";
import "./recipes.css";

const categories = ["All recipes", "Breakfast", "Lunch", "Dinner", "Snack"];
// Limit the number of cards mounted on the first render.
const recipePageSize = 24;
const collections = {
  loss: "Weight loss",
  gain: "Muscle building & weight gain",
  vegan: "Vegan maintenance",
  budget: "Budget-friendly",
  premium: "Premium",
  countries: "Tunisia & United States",
  occasions: "Special occasions",
};

export default function Recipes() {
  const {
    user,
    db,
    updateUser,
    catalogueLoading,
    catalogueError,
    refreshCatalogue,
  } = useApp();
  // Keep food references available for nutrition and allergy checks.
  const { foods } = db;
  const recipes = db.recipes;
  // Build the country filter from the available catalogue.
  const countries = [...new Set(recipes.map((r) => r.origin))].sort((a, b) =>
    a.localeCompare(b),
  );
  const [params, setParams] = useSearchParams();
  const browsingParams = new URLSearchParams(params);
  // Opening a dish should preserve the number of visible cards.
  browsingParams.delete("recipe");
  // Use the query string to identify the active browse results.
  const browsingKey = browsingParams.toString();
  const [page, setPage] = useState({ key: "", size: recipePageSize });
  // Reset the visible result count when the filters change.
  const visibleCount = page.key === browsingKey ? page.size : recipePageSize;
  const latestParams = useRef(params);
  // Update the parameter reference before another browser interaction can use it.
  useLayoutEffect(() => {
    latestParams.current = params;
  }, [params]);
  // Use router history for recipe dialogs so Back can close them.
  const navigate = useNavigate();
  const location = useLocation();
  const searchInput = useRef(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Read the query from the URL so searches survive reloads.
  const search = params.get("q") || "";
  // Index recipe fields once per catalogue change to keep typing responsive.
  const searchIndex = useMemo(
    () =>
      recipes.map((recipe) => ({
        recipe,
        entry: indexFoodFields([
          recipe.name,
          recipe.origin,
          ...recipe.tags,
          // Fall back to ingredient rows when names are missing.
          ...(recipe.ingredientNames ||
            recipe.ingredients.map((part) => part.name)),
        ]),
      })),
    [recipes],
  );
  const searchResults = useMemo(() => {
    const query = compileFoodQuery(search);
    // Skip text scoring when the search contains no usable terms.
    if (!query.length) return recipes;
    return searchIndex
      // Keep the original recipe alongside its temporary search score.
      .map(({ recipe, entry }) => ({
        recipe,
        score: foodMatchScore(query, entry),
      }))
      // Discard nonmatches before ranking by lowest score.
      .filter((hit) => Number.isFinite(hit.score))
      .sort((a, b) => a.score - b.score)
      .map((hit) => hit.recipe);
  }, [recipes, search, searchIndex]);
  // Reading filters from the URL lets a shared link restore the same search.
  const meal = params.get("meal");
  // Fall back to all meals if the URL contains an unknown meal category.
  const category = categories.includes(meal) ? meal : categories[0];
  const favorites = params.get("favourites") === "1";
  // Interpret the URL flag explicitly because strings are truthy.
  const quick = params.get("quick") === "1";
  const safeOnly = params.get("safe") === "1";
  const collection = params.get("collection");
  // An absent country keeps every cuisine eligible.
  const country = params.get("country") || "";
  const goal = params.get("goal") || "";
  const tier = params.get("tier") || "";
  // An empty sort preserves the existing ranking.
  const order = params.get("sort") || "";
  // Count only active advanced filters for the badge.
  const advancedCount = [country, goal, tier, order].filter(Boolean).length;
  const pricedOnly = params.get("priced") === "1";
  const pantryOnly = params.get("pantry") === "1";
  const noPurchase = params.get("no-purchase") === "1";
  // Apply equipment restrictions only when requested.
  const kitchenOnly = params.get("kitchen") === "1";
  // Accept collection names defined by the app itself.
  const collectionTag = Object.hasOwn(collections, collection)
    ? `${collections[collection]} collection`
    : "";
  const [logging, setLogging] = useState(null);
  const [cookServings, setCookServings] = useState(null);
  const [savedVariation, setSavedVariation] = useState(null);
  // Include sorting when deciding whether reset controls are needed.
  const filtered =
    search ||
    category !== categories[0] ||
    favorites ||
    quick ||
    safeOnly ||
    collectionTag ||
    country ||
    goal ||
    tier ||
    pricedOnly ||
    pantryOnly ||
    noPurchase ||
    kitchenOnly ||
    order;

  function changeFilter(key, value) {
    // Preserve rapid filter changes before the router updates.
    const next = new URLSearchParams(latestParams.current);
    if (value) next.set(key, value);
    else next.delete(key);
    latestParams.current = next;
    // Replace history so each keystroke does not add a Back step.
    setParams(next, { replace: true, preventScrollReset: true });
  }

  // Reset browsing controls without rebuilding unrelated URL state.
  function clearFilters() {
    const next = new URLSearchParams(latestParams.current);
    // Clear known filters while preserving unrelated URL parameters.
    for (const key of [
      "q",
      "meal",
      "favourites",
      "quick",
      "safe",
      "collection",
      "country",
      "goal",
      "tier",
      "sort",
      "priced",
      "pantry",
      "no-purchase",
      "kitchen",
    ])
      next.delete(key);
    latestParams.current = next;
    // Reset the filters without adding a redundant browser history entry.
    setParams(next, { replace: true, preventScrollReset: true });
    searchInput.current?.focus();
  }

  // Read the recipe ID from the dynamic route.
  const { recipeId } = useParams();
  // Support both recipe links and older query-string links.
  const selectedId = recipeId || params.get("recipe");
  // Resolve the requested ID against the loaded catalogue.
  const selected = recipes.find((recipe) => recipe.id === selectedId);
  // Keep the selected recipe addressable through browser navigation.
  function setSelected(recipe) {
    // Copy the latest parameters before opening a detail route.
    const next = new URLSearchParams(latestParams.current);
    if (recipe) {
      next.delete("recipe");
      navigate({ pathname: `/recipes/${encodeURIComponent(recipe.id)}`, search: next.toString() }, {
        state: { fromRecipeCollection: true },
        preventScrollReset: true,
      });
    } else if (location.state?.fromRecipeCollection) {
      // Return to the exact results page that opened this dish.
      navigate(-1);
    } else {
      // A direct link has no collection page to go back to.
      next.delete("recipe");
      navigate({ pathname: "/recipes", search: next.toString() }, { replace: true, preventScrollReset: true });
    }
  }
  // Apply the active filters after ranking text matches.
  const rows = searchResults.filter(
    (r) =>
      (!country || r.origin === country) &&
      (!tier || r.tier === tier) &&
      (!goal || goalMatches(r, goal)) &&
      (!pricedOnly || r.checkout != null) &&
      (!pantryOnly || r.pricing?.pantryCovered > 0) &&
      (!noPurchase || r.checkout === 0) &&
      (!kitchenOnly || kitchenFits(r.equipment, user.profile?.kitchenTools)) &&
      (category === "All recipes" || r.category === category) &&
      (!collectionTag || r.tags.includes(collectionTag)) &&
      (!quick || r.time <= 20) &&
      (!favorites || user.favorites.includes(r.id)) &&
      (!safeOnly || isSafeRecipe(r, foods, user.profile?.allergies || [])),
  );
  // Keep search relevance unless the user chooses another order.
  if (order) rows.sort((a, b) => compareRecipes(a, b, order));
  return (
    <>
      <PageHeading
        eyebrow="Nutrition"
        title="Recipe collection"
        description="Explore dishes from Tunisia and around the world. Find one that fits your kitchen, appetite and budget."
      />
      {selectedId &&
        !catalogueLoading &&
        db.recipes.length > 0 &&
        !selected && (
          <p className="note-box" role="status">
            This recipe is unavailable.{" "}
            <Link to="/recipes">View the collection</Link>
          </p>
        )}
      {/* Keep saved variations separate from shared catalogue results. */}
      {user.membership?.tier === "pro" && user.recipeVariations?.length > 0 && (
        <details className="panel personal-recipe-list">
          <summary>
            My recipe variations ({user.recipeVariations.length})
          </summary>
          <ul>
            {user.recipeVariations.map(({ id, recipe }) => (
              <li key={id}>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSavedVariation(recipe)}
                >
                  {recipe.name}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <section className="recipe-filters" aria-label="Recipe filters">
        <div className="recipe-filter-tools">
          <div className="search-input recipe-search">
            <Icon name="search" />
            <input
              ref={searchInput}
              aria-label="Search recipes"
              placeholder="Search in English, français, العربية"
              value={search}
              // Write search text into the shareable URL.
              onChange={(e) => changeFilter("q", e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Escape" &&
                  search &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  changeFilter("q", "");
                }
              }}
            />
            {/* Only expose the clear action when there is a query. */}
            {search && (
              <button
                type="button"
                aria-label="Clear recipe search"
                title="Clear search (Esc)"
                onClick={() => {
                  changeFilter("q", "");
                  searchInput.current?.focus();
                }}
              >
                <Icon name="close" size={16} />
              </button>
            )}
          </div>
          <select
            className="recipe-collection-filter"
            aria-label="Recipe collection"
            value={collectionTag ? collection : ""}
            // Route collection changes through the same filter helper.
            onChange={(event) => changeFilter("collection", event.target.value)}
          >
            <option value="">All collections</option>
            {Object.entries(collections).map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
          <button
            className="btn-soft recipe-filter-toggle"
            type="button"
            aria-controls="recipe-advanced-filters"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            Filters{advancedCount > 0 && ` (${advancedCount})`}
            <Icon name="chevron" size={14} />
          </button>
          <button
            className={favorites ? "btn-primary" : "btn-soft"}
            // Removing the parameter clears the favourites restriction.
            onClick={() => changeFilter("favourites", favorites ? "" : "1")}
            aria-pressed={favorites}
          >
            <Icon name="heart" size={18} />
            Favourites
          </button>
          <button
            className={quick ? "btn-primary" : "btn-soft"}
            // Expose the time filter as a toggle button.
            aria-pressed={quick}
            onClick={() => changeFilter("quick", quick ? "" : "1")}
          >
            <Icon name="clock" size={17} /> 20 min or less
          </button>
          {(user.profile?.allergies?.length > 0 || safeOnly) && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={safeOnly}
                onChange={(e) =>
                  changeFilter("safe", e.target.checked ? "1" : "")
                }
              />
              Hide recipes with unverified allergy information
            </label>
          )}
        </div>
        <div
          className="recipe-filter-details"
          id="recipe-advanced-filters"
          data-open={advancedOpen}
        >
          <label>
            Country
            <select
              value={country}
              // Keep other search criteria when narrowing results by country.
              onChange={(e) => changeFilter("country", e.target.value)}
            >
              <option value="">All countries</option>
              {countries.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            Goal
            <select
              // Keep the goal control synchronized with browser history.
              value={goal}
              onChange={(e) => changeFilter("goal", e.target.value)}
            >
              <option value="">Any goal</option>
              <option value="loss">Weight loss · lighter meals</option>
              <option value="bulk">Bulking · higher protein</option>
              <option value="gain">Weight gain · higher energy</option>
              <option value="vegan">Vegan maintenance</option>
            </select>
          </label>
          <label>
            Access
            <select
              value={tier}
              onChange={(e) => changeFilter("tier", e.target.value)}
            >
              <option value="">Free and Pro</option>
              <option value="free">Free recipes</option>
              <option value="pro">Pro recipes</option>
            </select>
          </label>
          <label>
            Order by
            <select
              value={order}
              // Use the URL sort key to preserve ordering on Back navigation.
              onChange={(e) => changeFilter("sort", e.target.value)}
            >
              <option value="">Catalogue order</option>
              <option value="az">Name · A to Z</option>
              <option value="za">Name · Z to A</option>
              <option value="cal-asc">Calories · low to high</option>
              <option value="cal-desc">Calories · high to low</option>
              <option value="price-asc">Checkout · low to high</option>
              <option value="price-desc">Checkout · high to low</option>
              <option value="time">Quickest first</option>
            </select>
          </label>
        </div>
        <div className="recipe-categories" role="group" aria-label="Meal type">
          {categories.map((c) => (
            <button
              className={c === category ? "active" : ""}
              // Keep category buttons stable during result updates.
              key={c}
              aria-pressed={c === category}
              onClick={() => changeFilter("meal", c === categories[0] ? "" : c)}
            >
              {c}
            </button>
          ))}
          <label className="check-label">
            <input
              type="checkbox"
              checked={pricedOnly}
              // Encode the price restriction as a presence flag.
              onChange={(e) =>
                changeFilter("priced", e.target.checked ? "1" : "")
              }
            />
            Priced at my stores
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              // Read the pantry restriction from the active search parameters.
              checked={pantryOnly}
              onChange={(event) =>
                changeFilter("pantry", event.target.checked ? "1" : "")
              }
            />
            Uses my pantry
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={noPurchase}
              onChange={(event) =>
                changeFilter("no-purchase", event.target.checked ? "1" : "")
              }
            />
            No groceries to buy
          </label>
          {/* A missing kitchen setup differs from selecting no appliances. */}
          {Array.isArray(user.profile?.kitchenTools) && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={kitchenOnly}
                onChange={(e) =>
                  changeFilter("kitchen", e.target.checked ? "1" : "")
                }
              />
              Fits my kitchen
            </label>
          )}
        </div>
      </section>
      <div className="recipe-results">
        <span aria-live="polite" aria-atomic="true">
          {/* Keep existing results visible during background refreshes. */}
          {catalogueLoading && !db.recipes.length ? (
            "Loading recipes…"
          ) : (
            <>
              <strong>{rows.length}</strong>
              {rows.length < recipes.length ? ` of ${recipes.length}` : ""}
              {recipes.length === 1 ? " recipe" : " recipes"}
            </>
          )}
        </span>
        {!filtered && recipes.length > 0 && (
          <span>
            {recipes.filter((r) => r.tier === "free").length} Free ·{" "}
            {recipes.filter((r) => r.tier === "pro").length} Pro
          </span>
        )}
        {/* Offer a reset when filters might explain an empty list. */}
        {filtered && (
          <button className="text-button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>
      {!catalogueLoading &&
        recipes.length > 0 &&
        db.pricedRecipeIds.length === 0 && (
          <p className="note-box">
            Your selected stores have incomplete ingredient prices. You can
            browse the collection, or{" "}
            <Link to="/profile">change stores in Profile</Link> to find a
            complete checkout price.
          </p>
        )}
      {catalogueLoading && !recipes.length && (
        <div className="recipe-grid" aria-hidden="true">
          {Array.from({ length: 3 }, (_, index) => (
            <div className="recipe-card recipe-skeleton" key={index}>
              <div />
              <span />
              <span />
            </div>
          ))}
        </div>
      )}
      <div className="recipe-grid">
        {rows.slice(0, visibleCount).map((r) => {
          // Calculate the card values from the current recipe and food data.
          const n = recipeNutrition(r, foods),
            safe = isSafeRecipe(r, foods, user.profile?.allergies || []);
          return (
            <article className="recipe-card" key={r.id}>
              <button
                className={`recipe-image emoji-${r.category.toLowerCase()}`}
                // Open the selected recipe through the router.
                onClick={() => setSelected(r)}
                aria-label={`View ${r.name}`}
                aria-description={
                  r.locked ? "Pro recipe. Open for a preview." : undefined
                }
              >
                <RecipeArtwork recipe={r} />
                <RecipeFlag recipe={r} className="recipe-image-flag" />
                {r.tier === "pro" && (
                  <PremiumBadge className="recipe-pro-badge" locked={r.locked}>
                    Pro
                  </PremiumBadge>
                )}
                <span className="recipe-time">
                  <Icon name="clock" size={13} />
                  {r.time} min
                </span>
              </button>
              <button
                className={`favorite-button ${user.favorites.includes(r.id) ? "saved" : ""}`}
                aria-label={`${user.favorites.includes(r.id) ? "Remove" : "Save"} ${r.name} favourite`}
                aria-pressed={user.favorites.includes(r.id)}
                // Toggle against the latest user state to preserve concurrent changes.
                onClick={() =>
                  updateUser((u) => ({
                    ...u,
                    // Toggle membership using the latest saved favourites.
                    favorites: u.favorites.includes(r.id)
                      ? u.favorites.filter((id) => id !== r.id)
                      : [...u.favorites, r.id],
                  }))
                }
              >
                <Icon name="heart" size={18} />
              </button>
              <div className="recipe-card-body">
                <span className="eyebrow">
                  {r.category} · {r.origin}
                </span>
                <button className="recipe-title" onClick={() => setSelected(r)}>
                  {r.name}
                </button>
                {r.culture?.paragraph && (
                  <p className="recipe-story-preview">{r.culture.paragraph}</p>
                )}
                <small className="recipe-cost">
                  {r.checkout == null
                    ? "Checkout price unavailable at your stores"
                    : r.checkout === 0
                      ? "Covered by your pantry"
                      : `${money(r.checkout)} to buy for ${r.servings} servings`}
                  {r.pricing?.servingCost != null &&
                    ` · ${money(r.pricing.servingCost)} in ingredients per serving`}
                </small>
                <div className="recipe-card-footer">
                  <span>
                    <strong>{round(n.calories)}</strong> kcal <i />{" "}
                    {round(n.protein)} g protein
                  </span>
                  <button
                    className="round-add"
                    aria-label={
                      r.locked
                        ? `See Pro access for ${r.name}`
                        : `Log ${r.name}`
                    }
                    // Leave locked cards clickable so they can explain access limits.
                    disabled={!r.locked && !safe}
                    onClick={() => {
                      setCookServings(null);
                      // Route locked actions through the membership preview.
                      if (r.locked) setSelected(r);
                      else setLogging(r);
                    }}
                  >
                    <Icon name={r.locked ? "lock" : "plus"} size={18} />
                  </button>
                </div>
                {!safe && (
                  <small className="field-error">
                    Allergy safety is unverified
                  </small>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {catalogueLoading && db.recipes.length > 0 && (
        <WorkingStatus>Updating recipes…</WorkingStatus>
      )}
      {catalogueError && (
        <div className="note-box" role="alert">
          <p>{catalogueError}</p>
          <button className="btn-soft" onClick={() => refreshCatalogue()}>
            Retry loading recipes
          </button>
        </div>
      )}
      {!catalogueLoading && !catalogueError && !rows.length && (
        <Empty
          mascot={recipes.length ? "thinking" : "worried"}
          title={
            recipes.length ? "No matching recipes" : "No recipes available"
          }
          text={
            !recipes.length
              ? "The recipe collection is currently empty."
              : pricedOnly
                ? "Try another store in your profile or clear the price filter."
                : favorites
                  ? "Try turning off Favourites, or save a recipe using the heart on its card."
                  : "Try another ingredient, country or goal."
          }
          action={
            !recipes.length ? (
              <button
                type="button"
                className="btn-soft"
                // Retry the catalogue request without reloading the session.
                onClick={() => refreshCatalogue()}
              >
                Refresh collection
              </button>
            ) : filtered ? (
              <button type="button" className="btn-soft" onClick={clearFilters}>
                Reset search
              </button>
            ) : null
          }
        />
      )}
      {rows.length > visibleCount && (
        <div className="recipe-load-more">
          <button
            className="btn-soft"
            type="button"
            onClick={() =>
              // Tie the expanded result count to the current filter combination.
              setPage({ key: browsingKey, size: visibleCount + recipePageSize })
            }
          >
            Show more recipes
          </button>
          <small>
            {visibleCount} of {rows.length} shown
          </small>
        </div>
      )}
      <RecipeDetails
        recipe={selected}
        onHide={() => setSelected(null)}
        onLog={(r, servings) => {
          setCookServings(servings);
          // Close the routed detail view before mounting the log.
          setSelected(null);
          setLogging(r);
        }}
      />
      {user.membership?.tier === "pro" && (
        <RecipeDetails
          recipe={savedVariation}
          onHide={() => setSavedVariation(null)}
          onLog={(recipe, servings) => {
            setCookServings(servings);
            // Clear the variation dialog separately from catalogue selection.
            setSavedVariation(null);
            setLogging(recipe);
          }}
        />
      )}
      {/* Keep the chosen serving count when moving from cooking to logging. */}
      {logging && (
        <LogRecipeDialog
          key={logging.id}
          recipe={logging}
          initialServings={cookServings}
          onHide={() => setLogging(null)}
        />
      )}
    </>
  );
}

// Apply the chosen ordering independently of the search and filter rules.
function compareRecipes(a, b, order) {
  // Use locale-aware comparison for accented dish names.
  const name = a.name.localeCompare(b.name);
  // Reverse the name comparison for descending alphabetical order.
  if (order === "az" || order === "za") return order === "az" ? name : -name;
  if (order === "time") return a.time - b.time || name;
  const price = order.startsWith("price-");
  // Use checkout cost for price sorting and calories for nutrition sorting.
  const first = price ? a.checkout : a.nutrition.calories;
  const second = price ? b.checkout : b.nutrition.calories;
  // Keep unknown prices or calories at the end in either sort direction.
  if (first == null || second == null)
    return Number(first == null) - Number(second == null) || name;
  // Only reverse the numeric sort so ties still use A to Z.
  return (first - second) * (order.endsWith("desc") ? -1 : 1) || name;
}

function goalMatches(recipe, goal) {
  // Use the recipe's own nutrient values when evaluating goal filters.
  const { calories, protein } = recipe.nutrition;
  // Snacks have smaller thresholds than full meals.
  const snack = recipe.category === "Snack";
  if (goal === "vegan") return recipe.tags.includes("vegan");
  // A collection tag or the calorie cutoff can qualify a recipe.
  if (goal === "loss")
    return (
      recipe.tags.includes("Weight loss collection") ||
      calories <= (snack ? 200 : 450)
    );
  // Bulk checks protein while weight gain checks calories.
  if (goal === "bulk")
    return (
      recipe.tags.includes("Muscle building & weight gain collection") ||
      protein >= (snack ? 10 : 25)
    );
  // Weight gain uses calories per serving rather than the bulk protein test.
  if (goal === "gain")
    return (
      recipe.tags.includes("Muscle building & weight gain collection") ||
      calories >= (snack ? 270 : 550)
    );
  return true;
}
