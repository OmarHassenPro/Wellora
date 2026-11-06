import { useState } from "react";
import { useApp } from "../context/AppContext";
import { PageHeading, Icon, Pill, Empty } from "../components/UI";
import { RecipeDetails, LogRecipeDialog } from "../components/RecipeDetails";
import { recipeNutrition, isSafeRecipe, round } from "../lib/core";
import { foods } from "../data/catalog";
export default function Recipes() {
  const { user, db, updateUser } = useApp();
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All recipes"),
    [favorites, setFavorites] = useState(false),
    [safeOnly, setSafeOnly] = useState(true),
    [selected, setSelected] = useState(null),
    [logging, setLogging] = useState(null);
  const rows = db.recipes.filter(
    (r) =>
      r.reviewStatus === "approved" &&
      r.name.toLowerCase().includes(search.toLowerCase()) &&
      (category === "All recipes" || r.category === category) &&
      (!favorites || user.favorites.includes(r.id)) &&
      (!safeOnly || isSafeRecipe(r, foods, user.profile?.allergies || [])),
  );
  return (
    <>
      <PageHeading
        eyebrow="A LITTLE INSPIRATION"
        title="Good food, made simple."
        description="Familiar ingredients. Nourishing recipes. A little joy in every plate."
      />
      <div className="recipe-feature">
        <span>🍋</span>
        <div>
          <Pill>TUNISIAN ROOTS, EVERYDAY RECIPES</Pill>
          <h2>Your next favourite is already here.</h2>
          <p>
            Explore the sample collection, save a favourite, and log what you
            enjoy.
          </p>
        </div>
        <span className="feature-sprig">🌿</span>
      </div>
      <div className="filter-toolbar">
        <div className="search-input">
          <Icon name="search" />
          <input
            aria-label="Search recipes"
            placeholder="Find something delicious…"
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
        <label className="check-label">
          <input
            type="checkbox"
            checked={safeOnly}
            onChange={(e) => setSafeOnly(e.target.checked)}
          />
          Hide allergy conflicts
        </label>
      </div>
      <div className="tab-row">
        {["All recipes", "Breakfast", "Lunch", "Dinner", "Snack"].map((c) => (
          <button
            className={c === category ? "active" : ""}
            key={c}
            onClick={() => setCategory(c)}
          >
            {c}
          </button>
        ))}
        <span className="muted">{rows.length} recipes</span>
      </div>
      <div className="recipe-grid">
        {rows.map((r, i) => {
          const n = recipeNutrition(r, foods),
            safe = isSafeRecipe(r, foods, user.profile?.allergies || []);
          return (
            <article className="recipe-card" key={r.id}>
              <button
                className={`recipe-image emoji-${r.category.toLowerCase()}`}
                onClick={() => setSelected(r)}
                aria-label={`View ${r.name}`}
              >
                <span>{r.emoji}</span>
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
                <span className="eyebrow">{r.category}</span>
                <button className="recipe-title" onClick={() => setSelected(r)}>
                  {r.name}
                </button>
                <p>{r.description}</p>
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
                    Contains one of your allergens
                  </small>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!rows.length && (
        <Empty
          emoji="🍃"
          title="Nothing on the menu just yet"
          text="Try a different search or category. Allergy filters keep your preferences in mind."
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
