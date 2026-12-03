import { useState } from "react";

export default function RecipeArtwork({ recipe }) {
  const [failed, setFailed] = useState(null);
  const id = recipe?.id || recipe?.recipeId;
  if (!/^WEL-[BLDS]-\d+$/.test(id) || failed === id)
    return <span aria-hidden="true" className="recipe-art-placeholder" />;
  return (
    <img
      src={
        id === "WEL-D-053" ? "/editorial/couscous.webp" : `/recipes/${id}.webp`
      }
      className="recipe-artwork"
      data-locked={recipe.locked || undefined}
      alt=""
      width="320"
      height="320"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(id)}
    />
  );
}
