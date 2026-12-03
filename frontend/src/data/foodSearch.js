const names = [
  "chickpeas|chickpea|pois chiche|pois chiches|حمص",
  "tomato|tomates|tomate|طماطم",
  "potato|potatoes|pomme de terre|pommes de terre|بطاطا|بطاطس",
  "egg|eggs|oeuf|oeufs|بيض",
  "chicken|poulet|دجاج|جاج",
  "beef|bœuf|boeuf|لحم بقري",
  "lentils|lentille|lentilles|عدس",
  "oats|avoine|شوفان",
  "rice|riz|أرز|روز",
  "couscous|kouskous|كسكسي|كسكس",
  "pumpkin|courge|قرع|يقطين",
  "carrot|carotte|جزر|سفنارية",
  "onion|oignon|بصل",
  "eggplant|aubergine|باذنجان",
  "zucchini|courgette|قرع أخضر|كوسة",
  "cucumber|concombre|خيار",
  "pepper|poivron|فلفل",
  "olive oil|huile d’olive|زيت زيتون",
  "milk|lait|حليب",
  "yogurt|yaourt|ياغورت|زبادي",
  "cheese|fromage|جبن",
  "pasta|pâtes|معكرونة|مقرونة",
  "bread|pain|خبز",
  "apple|pomme|تفاح",
  "lemon|citron|ليمون|قارص",
  "dates|dattes|تمر",
  "semolina|semoule|سميد",
  "harissa|هريسة",
  "merguez|مرقاز",
  "tajine|tagine|طاجين",
  "tunisia|tunisian|tunisie|tunisien|تونس|تونسي",
  "united states|american|états unis|américain|أمريكي|أمريكا",
].map((row) => row.split("|"));

function normalize(value) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}|ـ/gu, "")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function foodSearchTerms(query) {
  const key = normalize(query);
  const group = names.find((row) =>
    row.some((word) => normalize(word) === key),
  );
  return [...new Set([query.trim(), ...(group || [])].filter(Boolean))];
}

export function matchesFoodSearch(query, fields) {
  if (!query.trim()) return true;
  const values = fields.map(normalize);
  return foodSearchTerms(query).some((word) => {
    const term = normalize(word);
    return term && values.some((value) => value.includes(term));
  });
}
