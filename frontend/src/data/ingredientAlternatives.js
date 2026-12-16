// Each entry pairs a substitute food ID with advice for using it in the dish.
const swaps = {
  red_onion: [
    "onion",
    "Use the same weight in cooked dishes; yellow onion is sharper raw.",
  ],
  onion: [
    "red_onion",
    "Use the same weight. Red onion can add a little color.",
  ],
  bell_pepper: [
    "zucchini",
    "Use the same weight in sautéed or roasted dishes and cook off excess moisture.",
  ],
  zucchini: [
    "bell_pepper",
    "Use the same weight in a roast or skillet. The texture will be firmer.",
  ],
  pumpkin: [
    "sweet_potato",
    "Use the same weight in soups and roasts. Check tenderness a little earlier.",
  ],
  sweet_potato: [
    "pumpkin",
    "Use the same weight in a soup or tray bake. Pumpkin may release more water.",
  ],
  olive_oil: [
    "sunflower_oil",
    "Use the same volume for cooking. The flavor will be milder.",
  ],
  sunflower_oil: [
    "olive_oil",
    "Use the same volume for savory cooking. Olive oil will add its own flavor.",
  ],
  basmati_rice_dry: [
    "rice_dry",
    "Use the same dry weight and follow the package directions for water and cooking time.",
  ],
  rice_dry: [
    "basmati_rice_dry",
    "Use the same dry weight and follow the package directions for water and cooking time.",
  ],
};

// These fixed alternatives are independent of the AI recipe editor.
export function ingredientAlternative(item, bases, profile) {
  const swap = swaps[item.foodId];
  // Skip automatic swaps when the member has declared allergies.
  if (!swap || profile?.allergies?.length) return null;
  // Require matching units so the quantity still makes sense after substitution.
  const part = bases.find(
    (row) => row.foodId === swap[0] && row.unit === item.unit,
  );
  // Accept multiple separators when interpreting the profile's free-text dislikes.
  const dislikes = (profile?.dislikes || "")
    .toLowerCase()
    .split(/[,;\n]/)
    .map((word) => word.trim())
    .filter(Boolean);
  // Check the replacement itself against dislikes before displaying its tip.
  if (!part || dislikes.some((word) => part.name.toLowerCase().includes(word)))
    return null;
  return { ...part, tip: swap[1] };
}
