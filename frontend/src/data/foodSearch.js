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
  "couscous|kouskous|cous cous|kous kous|kosksi|كسكسي|كسكس",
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

const aliases = new Map(
  names.flatMap((group) => group.map((word) => [normalize(word), group])),
);

export function foodSearchTerms(query) {
  const group = aliases.get(normalize(query));
  return [...new Set([query.trim(), ...(group || [])].filter(Boolean))];
}

function closeSpelling(a, b) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1)
    return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  // After the common prefix, allow one extra letter, one replacement or a swapped pair.
  if (a.length !== b.length) {
    const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
    return shorter.slice(i) === longer.slice(i + 1);
  }
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

export function indexFoodFields(fields) {
  const values = fields.map(normalize);
  return {
    title: values[0] || "",
    titleWords: (values[0] || "").split(" "),
    text: values.join("\n"),
    words: [...new Set(values.join(" ").split(" "))],
  };
}

export function compileFoodQuery(query) {
  const tokens = normalize(query).split(" ").filter(Boolean);
  const groups = [];
  for (let i = 0; i < tokens.length;) {
    // Try the longest alias first so "pomme de terre" counts as one search term for potato.
    let size = Math.min(3, tokens.length - i);
    while (size > 1 && !aliases.has(tokens.slice(i, i + size).join(" ")))
      size--;
    const term = tokens.slice(i, i + size).join(" ");
    const group =
      aliases.get(term) ??
      [...aliases.keys()]
        .filter((key) => closeSpelling(term, key))
        .flatMap((key) => aliases.get(key));
    groups.push([...new Set([term, ...group.map(normalize)])]);
    i += size;
  }
  return groups;
}

// A lower score brings dish-name matches ahead of ingredient and spelling matches.
export function foodMatchScore(groups, entry) {
  let score = 0;
  for (const terms of groups) {
    if (terms.some((term) => entry.title.includes(term))) continue;
    if (entry.titleWords.some((word) => closeSpelling(terms[0], word)))
      score += 1;
    else if (terms.some((term) => entry.text.includes(term))) score += 2;
    else if (entry.words.some((word) => closeSpelling(terms[0], word)))
      score += 3;
    else return Infinity;
  }
  return score;
}

export function matchesFoodSearch(query, fields) {
  return Number.isFinite(
    foodMatchScore(compileFoodQuery(query), indexFoodFields(fields)),
  );
}
