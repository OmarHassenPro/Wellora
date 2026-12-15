import { ingredientIcon } from "../../data/ingredientIcons";

export default function IngredientEmoji({ item }) {
  return (
    <span className="ingredient-icon" aria-hidden="true">
      {ingredientIcon(item)}
    </span>
  );
}
