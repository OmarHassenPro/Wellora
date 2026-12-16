// Rule order matters when an ingredient name matches more than one food group.
const icons = [
  ["🥜", /\b(peanut butter|nut butter|pistachio)/i],
  ["🍠", /\b(sweet potato)/i],
  ["🥑", /\b(avoca)/i],
  ["🥖", /\b(baguette)/i],
  ["🌽", /\b(cornmeal|cornstarch|sweetcorn)/i],
  ["🍿", /\b(popcorn)/i],
  ["🫚", /\b(ginger|gingembre)/i],
  ["🍑", /\b(apricot|abricot|peach)/i],
  ["🥬", /\b(celery|nori|mloukhiya)/i],
  ["🫜", /\b(radish|turnip|beetroot)/i],
  ["🧀", /\b(grana padano|fromage)/i],
  ["🍝", /\b(orzo)/i],
  ["🍞", /\b(panko|yeast)/i],
  ["🥟", /\b(malsouka|pastry)/i],
  ["🫙", /\b(mayonnaise|miso|mustard|food colou?ring)/i],
  ["🌾", /\b(baking powder|tapioca)/i],
  ["🌿", /\b(basil|coriander|mint|oregano|parsley|zaatar)/i],
  ["🧂", /\b(cardamom|curry|garam masala|allspice)/i],
  ["🍈", /\b(figs?|pomegranate)/i],
  [
    "🐟",
    /\b(fish|tuna|salmon|cod|sardine|mackerel|anchov|sea bass|trout|seabream)/i,
  ],
  ["🦐", /\b(shrimp|prawn|shellfish)/i],
  ["🦑", /\b(squid|cuttlefish|octopus)/i],
  ["🍗", /\b(chicken|turkey|poultry)/i],
  ["🥩", /\b(beef|lamb|veal|steak|meat|merguez)/i],
  ["🥚", /\begg(s)?\b/i],
  ["🧀", /\b(cheese|ricotta|feta|mozzarella|parmesan)/i],
  ["🥛", /\b(milk|yogurt|cream|lben|kefir)/i],
  ["🧈", /\b(butter|ghee)/i],
  ["🫒", /\b(olive|oil)/i],
  ["🍅", /\b(tomato|passata)/i],
  ["🫑", /\b(bell pepper|sweet pepper|capsicum)/i],
  ["🌶️", /\b(harissa|chili|chilli|pepper|paprika)/i],
  ["🧅", /\b(onion|shallot|leek)/i],
  ["🧄", /\bgarlic/i],
  ["🥕", /\bcarrot/i],
  ["🥔", /\bpotato/i],
  ["🍆", /\b(eggplant|aubergine)/i],
  ["🥒", /\b(cucumber|zucchini|courgette)/i],
  ["🥬", /\b(spinach|lettuce|chard|cabbage|kale|greens)/i],
  ["🥦", /\b(broccoli|cauliflower)/i],
  ["🍄", /\bmushroom/i],
  ["🎃", /\b(pumpkin|squash)/i],
  ["🍋", /\b(lemon|lime)/i],
  ["🍎", /\bapple/i],
  ["🍌", /\bbanana/i],
  ["🍊", /\b(orange|mandarin)/i],
  ["🍓", /\b(berr|strawberr)/i],
  ["🍇", /\b(grape|raisin)/i],
  ["🌴", /\bdate(s)?\b/i],
  ["🥜", /\b(almond|walnut|nut|peanut|hazelnut|tahini)/i],
  ["🫘", /\b(chickpea|lentil|bean|peas|tofu|edamame)/i],
  ["🍞", /\b(bread|toast|pita|wrap|flatbread)/i],
  ["🍚", /\brice/i],
  ["🍝", /\b(pasta|noodle|spaghetti|penne|soba)/i],
  [
    "🌾",
    /\b(couscous|semolina|oat|flour|bsissa|bulgur|wheat|barley|seed|sesame)/i,
  ],
  ["🍯", /\b(honey|syrup)/i],
  ["🍫", /\b(chocolate|cocoa)/i],
  ["🧂", /\b(salt|sugar|vinegar|sauce|cumin|spice|cinnamon|turmeric)/i],
  ["💧", /\b(water|broth|stock)/i],
];

// Use ingredient metadata to choose a symbol even when the row has no artwork.
export function ingredientIcon(ingredient) {
  // Try ingredient labels before falling back to internal identifiers.
  const names =
    // Accept raw search labels and structured grocery records.
    typeof ingredient === "string"
      ? [ingredient]
      : [
          ingredient?.ingredientName,
          ingredient?.name,
          ingredient?.foodId,
          ingredient?.key,
        ];
  for (const name of names) {
    // Skip missing fields before applying string methods.
    if (!name) continue;
    // Split compound IDs so word boundaries match readable labels.
    const text = name.replace(/[_-]/g, " ");
    // Put specific patterns first because the earliest match wins.
    const match = icons.find(([, pattern]) => pattern.test(text));
    if (match) return match[0];
  }
  return "🍽️";
}
