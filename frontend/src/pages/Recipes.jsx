import { useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { useApp } from "../context/AppContext";
import { PageHeading, Icon, Empty, WorkingStatus } from "../components/UI";
import { RecipeDetails, LogRecipeDialog } from "../components/RecipeDetails";
import RecipeFlag from "../components/RecipeFlag";
import RecipeArtwork from "../components/RecipeArtwork";
import { recipeNutrition, isSafeRecipe, round } from "../lib/core";
import "./recipes.css";

const categories = ["All recipes", "Breakfast", "Lunch", "Dinner", "Snack"];
const collections = {
  loss: "Weight loss",
  gain: "Muscle building & weight gain",
  vegan: "Vegan maintenance",
  budget: "Budget-friendly",
  premium: "Premium",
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
  const { foods } = db;
  const pricedIds = new Set(db.pricedRecipeIds);
  const pricedRecipes = db.recipes.filter(
    (recipe) => pricedIds.has(recipe.id) && recipe.reviewStatus !== "rejected",
  );
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const searchInput = useRef(null);
  const search = params.get("q") || "";
  const searchTerm = search.trim().toLowerCase();
  const meal = params.get("meal");
  const category = categories.includes(meal) ? meal : categories[0];
  const favorites = params.get("favourites") === "1";
  const quick = params.get("quick") === "1";
  const safeOnly = params.get("safe") === "1";
  const collection = params.get("collection");
  const collectionTag = Object.hasOwn(collections, collection)
    ? `${collections[collection]} collection`
    : "";
  const [logging, setLogging] = useState(null);
  const filtered =
    search ||
    category !== categories[0] ||
    favorites ||
    quick ||
    safeOnly ||
    collectionTag;

  function changeFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
  }

  function clearFilters() {
    const next = new URLSearchParams(params);
    for (const key of [
      "q",
      "meal",
      "favourites",
      "quick",
      "safe",
      "collection",
    ])
      next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
    searchInput.current?.focus();
  }

  const selected = pricedRecipes.find(
    (recipe) => recipe.id === params.get("recipe"),
  );
  function setSelected(recipe) {
    const next = new URLSearchParams(params);
    if (recipe) {
      next.set("recipe", recipe.id);
      setParams(next, {
        state: { fromRecipeCollection: true },
        preventScrollReset: true,
      });
    } else if (location.state?.fromRecipeCollection) {
      navigate(-1);
    } else {
      next.delete("recipe");
      setParams(next, { replace: true, preventScrollReset: true });
    }
  }
  const rows = pricedRecipes.filter(
    (r) =>
      [
        r.name,
        r.origin,
        ...r.tags,
        ...r.ingredients.map((part) => part.name),
      ].some((name) => name.toLowerCase().includes(searchTerm)) &&
      (category === "All recipes" || r.category === category) &&
      (!collectionTag || r.tags.includes(collectionTag)) &&
      (!quick || r.time <= 20) &&
      (!favorites || user.favorites.includes(r.id)) &&
      (!safeOnly || isSafeRecipe(r, foods, user.profile?.allergies || [])),
  );
  return (
    <>
      <PageHeading
        eyebrow="Nutrition"
        title="Recipe collection"
        description="Find Tunisian and international dishes with priced ingredients at your selected stores."
      />
      {params.has("recipe") &&
        !catalogueLoading &&
        db.recipes.length > 0 &&
        !selected && (
          <p className="note-box" role="status">
            This recipe is outside the priced collection for your selected
            stores. <Link to="/profile">Review store preferences</Link>
          </p>
        )}
      <section className="recipe-filters" aria-label="Recipe filters">
        <div className="recipe-filter-tools">
          <div className="search-input recipe-search">
            <Icon name="search" />
            <input
              ref={searchInput}
              aria-label="Search recipes"
              placeholder="Search dishes or ingredients"
              value={search}
              onChange={(e) => changeFilter("q", e.target.value)}
            />
            {search && (
              <button
                type="button"
                aria-label="Clear recipe search"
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
            className={favorites ? "btn-primary" : "btn-soft"}
            onClick={() => changeFilter("favourites", favorites ? "" : "1")}
            aria-pressed={favorites}
          >
            <Icon name="heart" size={18} />
            Favourites
          </button>
          <button
            className={quick ? "btn-primary" : "btn-soft"}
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
        <div className="recipe-categories" role="group" aria-label="Meal type">
          {categories.map((c) => (
            <button
              className={c === category ? "active" : ""}
              key={c}
              aria-pressed={c === category}
              onClick={() => changeFilter("meal", c === categories[0] ? "" : c)}
            >
              {c}
            </button>
          ))}
        </div>
      </section>
      <div className="recipe-results">
        <span aria-live="polite" aria-atomic="true">
          {catalogueLoading && !db.recipes.length ? (
            "Loading recipes…"
          ) : (
            <>
              {rows.length} {rows.length === 1 ? "recipe" : "recipes"}
            </>
          )}
        </span>
        {filtered && (
          <button className="text-button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>
      <div className="recipe-grid">
        {rows.map((r) => {
          const n = recipeNutrition(r, foods),
            safe = isSafeRecipe(r, foods, user.profile?.allergies || []);
          return (
            <article className="recipe-card" key={r.id}>
              <button
                className={`recipe-image emoji-${r.category.toLowerCase()}`}
                onClick={() => setSelected(r)}
                aria-label={`View ${r.name}`}
              >
                <RecipeArtwork recipe={r} />
                <RecipeFlag recipe={r} className="recipe-image-flag" />
                <span className="recipe-time">
                  <Icon name="clock" size={13} />
                  {r.time} min
                </span>
              </button>
              <button
                className={`favorite-button ${user.favorites.includes(r.id) ? "saved" : ""}`}
                aria-label={`${user.favorites.includes(r.id) ? "Remove" : "Save"} ${r.name} favourite`}
                aria-pressed={user.favorites.includes(r.id)}
                onClick={() =>
                  updateUser((u) => ({
                    ...u,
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
                <p className="recipe-story-preview">{r.culture?.paragraph}</p>
                <div className="recipe-card-footer">
                  <span>
                    <strong>{round(n.calories)}</strong> kcal <i />{" "}
                    {round(n.protein)} g protein
                  </span>
                  <button
                    className="round-add"
                    aria-label={`Log ${r.name}`}
                    disabled={!safe}
                    onClick={() => setLogging(r)}
                  >
                    <Icon name="plus" size={18} />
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
          emoji="🍃"
          title={
            pricedRecipes.length
              ? "No matching recipes"
              : "No fully priced recipes for your stores"
          }
          text={
            pricedRecipes.length
              ? "Try another ingredient or clear your search filters."
              : "Recipes appear here once every ingredient has a usable price at your selected stores."
          }
          action={
            pricedRecipes.length ? null : (
              <div className="action-row justify-content-center">
                <Link className="btn-soft" to="/profile">
                  Review store preferences
                </Link>
                <button className="btn-soft" onClick={() => refreshCatalogue()}>
                  Recheck prices
                </button>
              </div>
            )
          }
        />
      )}
      <RecipeDetails
        recipe={selected}
        onHide={() => setSelected(null)}
        onLog={(r) => {
          setSelected(null);
          setLogging(r);
        }}
      />
      {logging && (
        <LogRecipeDialog
          key={logging.id}
          recipe={logging}
          onHide={() => setLogging(null)}
        />
      )}
    </>
  );
}
