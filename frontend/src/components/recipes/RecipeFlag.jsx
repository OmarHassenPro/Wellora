export default function RecipeFlag({ recipe, className = "" }) {
  const flag = recipe.originDetails?.flag_emoji || "";
  if (!/^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(flag)) return null;
  const code = Array.from(flag, (symbol) =>
    String.fromCodePoint(symbol.codePointAt(0) - 0x1f1e6 + 97),
  ).join("");

  return (
    <img
      className={`recipe-flag ${className}`}
      src={`/flags/${code}.png`}
      alt={`Flag of ${recipe.origin}`}
      title={recipe.origin}
      width={32}
      height={24}
      decoding="async"
    />
  );
}
