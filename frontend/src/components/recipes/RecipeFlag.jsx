// A missing or invalid country marker leaves the card usable without a flag.
export default function RecipeFlag({ recipe, className = "" }) {
  // Older recipes may lack origin metadata.
  const flag = recipe.originDetails?.flag_emoji || "";
  // Skip entries whose flag is missing or cannot map to a country code.
  if (!/^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(flag)) return null;
  // Map each regional indicator to its lowercase country-code letter.
  // Array.from reads whole Unicode symbols, including surrogate pairs.
  const code = Array.from(flag, (symbol) =>
    String.fromCodePoint(symbol.codePointAt(0) - 0x1f1e6 + 97),
  ).join("");

  // Use a bundled image so flags display consistently across devices.
  return (
    <img
      className={`recipe-flag ${className}`}
      src={`/flags/${code}.png`}
      // Use the full country name for screen readers.
      alt={`Flag of ${recipe.origin}`}
      title={recipe.origin}
      width={32}
      height={24}
      decoding="async"
    />
  );
}
