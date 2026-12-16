import { ingredientIcon } from "../../data/ingredientIcons";

// Keep the ingredient-to-symbol lookup consistent across lists.
export default function IngredientEmoji({ item }) {
  // The ingredient name already labels the item for screen readers.
  return (
    <span className="ingredient-icon" aria-hidden="true">
      {ingredientIcon(item)}
    </span>
  );
}
