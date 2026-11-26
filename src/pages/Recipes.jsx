import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { PageHeading, Icon, Empty } from "../components/UI";
import { RecipeDetails, LogRecipeDialog } from "../components/RecipeDetails";
import RecipeFlag from "../components/RecipeFlag";
import { recipeNutrition, isSafeRecipe, round } from "../lib/core";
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
  const selected = pricedRecipes.find(
    (recipe) => recipe.id === params.get("recipe"),
  );
  const setSelected = (recipe) =>
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (recipe) next.set("recipe", recipe.id);
      else next.delete("recipe");
      return next;
    });
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All recipes"),
    [favorites, setFavorites] = useState(false),
    [quick, setQuick] = useState(false),
    [safeOnly, setSafeOnly] = useState(false),
    [logging, setLogging] = useState(null);
  const rows = pricedRecipes.filter(
    (r) =>
      [
        r.name,
        r.origin,
        ...r.tags,
        ...r.ingredients.map((part) => part.name),
      ].some((name) =>
        name.toLowerCase().includes(search.trim().toLowerCase()),
      ) &&
      (category === "All recipes" || r.category === category) &&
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
      <div className="filter-toolbar">
        <div className="search-input">
          <Icon name="search" />
          <input
            aria-label="Search recipes"
            placeholder="Search dishes or ingredients"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button
          className={favorites ? "btn-primary" : "btn-soft"}
          onClick={() => setFavorites(!favorites)}
          aria-pressed={favorites}
        >
          <Icon name="heart" size={18} />
          Favourites
        </button>
        <button
          className={quick ? "btn-primary" : "btn-soft"}
          aria-pressed={quick}
          onClick={() => setQuick(!quick)}
        >
          <Icon name="clock" size={17} /> 20 min or less
        </button>
        <label className="check-label">
          <input
            type="checkbox"
            checked={safeOnly}
            onChange={(e) => setSafeOnly(e.target.checked)}
          />
          Hide recipes with unverified allergy information
        </label>
      </div>
      <div className="tab-row">
        {["All recipes", "Breakfast", "Lunch", "Dinner", "Snack"].map((c) => (
          <button
            className={c === category ? "active" : ""}
            key={c}
            aria-pressed={c === category}
            onClick={() => setCategory(c)}
          >
            {c}
          </button>
        ))}
        <span className="muted" aria-live="polite">
          {rows.length} {rows.length === 1 ? "recipe" : "recipes"}
        </span>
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
                <span aria-hidden="true">{r.emoji}</span>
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
      {catalogueLoading && <p role="status">Loading the recipe catalogue…</p>}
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
            pricedRecipes.length ? (
              <button
                className="btn-soft"
                onClick={() => {
                  setSearch("");
                  setCategory("All recipes");
                  setFavorites(false);
                  setQuick(false);
                  setSafeOnly(false);
                }}
              >
                Clear search filters
              </button>
            ) : (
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
