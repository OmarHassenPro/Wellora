import { useState } from "react";

export default function RecipeArtwork({ recipe }) {
  // Track image failure separately so the rest of the recipe card remains usable.
  const [failed, setFailed] = useState(null);
  // Saved entries and catalogue cards use different ID fields.
  const id = recipe?.id || recipe?.recipeId;
  // Scope image failures to the current dish.
  // Only catalogue IDs have matching image files.
  if (!/^WEL-[BLDS]-\d+$/.test(id) || failed === id)
    return <span aria-hidden="true" className="recipe-art-placeholder" />;
  // The adjacent recipe name supplies the label for this decorative image.
  return (
    <img
      src={
        // Reuse the editorial couscous photo for the featured recipe.
        id === "WEL-D-053" ? "/editorial/couscous.webp" : `/recipes/${id}.webp`
      }
      className="recipe-artwork"
      // CSS blurs locked dishes when this attribute is present.
      data-locked={recipe.locked || undefined}
      alt=""
      // Reserve a square before the lazy image loads.
      width="320"
      height="320"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(id)}
    />
  );
}
