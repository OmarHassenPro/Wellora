import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { z } from "zod";
import { requireUser } from "./auth.js";
import { HttpError, parse } from "../utils/http.js";
import { AiUsage, CoachThread } from "../../database/models.js";
import { squareSize } from "./photos.js";
import { matchesMascotPhoto } from "../services/mascot-photo.js";
import { membership } from "../services/accounts/subscriptions.js";
import { hasAcceptedTerms } from "../../frontend/src/lib/terms.js";
import { today } from "../../frontend/src/lib/core.js";
import { balanceTargets } from "../../frontend/src/lib/targetBalance.js";
import { coachSuggestions } from "../../frontend/src/data/coachSuggestions.js";

const topics = Object.fromEntries(Object.entries(coachSuggestions).map(([key, item]) => [key, item.prompt]));
const foodPresets = {
  lablabi: {
    label: "Lablabi · 1 bowl",
    name: "Tunisian lablabi",
    reference: { calories: 365, protein: 15, carbs: 55, fat: 9 },
    description:
      "one 350 g bowl of Tunisian lablabi with chickpeas, broth, bread and a teaspoon of olive oil, without egg or tuna",
  },
  ojja: {
    label: "Egg ojja · 1 plate",
    name: "Egg ojja",
    reference: { calories: 245, protein: 14, carbs: 13, fat: 15 },
    description:
      "one serving of Tunisian ojja with two eggs, 150 g tomato and pepper sauce, and one teaspoon of oil, without bread",
  },
  couscous: {
    label: "Vegetable couscous · 1 cup",
    name: "Vegetable couscous",
    reference: { calories: 245, protein: 8, carbs: 43, fat: 5 },
    description:
      "one 240 g cup of prepared Tunisian couscous with cooked semolina, carrots, zucchini, chickpeas and a small amount of oil",
  },
  mechouia: {
    label: "Mechouia salad · 1 cup",
    name: "Mechouia salad",
    reference: { calories: 95, protein: 2, carbs: 12, fat: 4 },
    description:
      "one 150 g cup of Tunisian mechouia made with grilled pepper and tomato, with one teaspoon of olive oil, without tuna or egg",
  },
  chickpeas: {
    label: "Cooked chickpeas · 100 g",
    name: "Cooked chickpeas",
    reference: { calories: 164, protein: 8.9, carbs: 27.4, fat: 2.6 },
    description:
      "100 g of cooked, drained plain chickpeas without added oil or salt",
  },
};
const foodPresetChoices = Object.entries(foodPresets).map(
  ([id, { label }]) => ({
    id,
    label,
  }),
);
const coachShape = z.object({ answer: z.string().trim().min(1).max(4000) });
const estimateShape = z.object({
  name: z.string().trim().min(2).max(100),
  assumptions: z.string().trim().min(4).max(400),
  nutrition: z.object({
    calories: z.number().min(0).max(6000),
    protein: z.number().min(0).max(1000),
    carbs: z.number().min(0).max(1000),
    fat: z.number().min(0).max(1000),
  }),
});

const cloudflareModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const cloudflareVisionModel = "@cf/meta/llama-4-scout-17b-16e-instruct";

export function providers(env = process.env) {
  const cloudflareAccount = env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
  return [
    {
      id: "Gemini",
      protocol: "gemini",
      model: env.GEMINI_MODEL,
      key: env.GEMINI_API_KEY,
      enabled: env.GEMINI_ZERO_COST_CONFIRMED === "true",
      privateText: false,
      photos: false,
    },
    {
      id: "Groq",
      protocol: "groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      model: env.GROQ_MODEL,
      visionModel: env.GROQ_VISION_MODEL,
      key: env.GROQ_API_KEY,
      enabled: env.GROQ_ZERO_COST_CONFIRMED === "true",
      privateText: env.GROQ_ALLOW_PRIVATE_TEXT === "true",
      photos:
        env.GROQ_ALLOW_FOOD_PHOTOS === "true" &&
        env.GROQ_VISION_MODEL === "qwen/qwen3.8-27b",
    },
    {
      id: "Cloudflare",
      protocol: "cloudflare",
      url: `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccount}/ai/v1/chat/completions`,
      model: cloudflareModel,
      visionModel: cloudflareVisionModel,
      key: env.CLOUDFLARE_API_TOKEN,
      enabled:
        env.CLOUDFLARE_ZERO_COST_CONFIRMED === "true" &&
        /^[0-9a-f]{32}$/i.test(cloudflareAccount),
      privateText: env.CLOUDFLARE_ALLOW_PRIVATE_TEXT === "true",
      photos: env.CLOUDFLARE_ALLOW_FOOD_PHOTOS === "true",
    },
    {
      id: "OpenRouter",
      protocol: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      model: env.OPENROUTER_MODEL,
      key: env.OPENROUTER_API_KEY,
      enabled:
        env.OPENROUTER_ZERO_COST_CONFIRMED === "true" &&
        env.OPENROUTER_MODEL === "openrouter/free",
      privateText: env.OPENROUTER_ALLOW_PRIVATE_TEXT === "true",
      photos: env.OPENROUTER_ALLOW_FOOD_PHOTOS === "true",
    },
    {
      id: "Z.ai",
      protocol: "zai",
      url: "https://api.z.ai/api/paas/v4/chat/completions",
      model: "glm-4.7-flash",
      key: env.ZAI_API_KEY?.trim(),
      enabled: env.ZAI_ZERO_COST_CONFIRMED === "true",
      privateText: env.ZAI_ALLOW_PRIVATE_TEXT === "true",
      photos: false,
    },
  ].filter(
    (provider) =>
      provider.enabled && provider.key?.trim() && provider.model?.trim(),
  );
}

export class SafetyRefusal extends Error {}

export async function fallback(
  providers,
  runProvider,
  shape,
  unavailableMessage,
) {
  for (const provider of providers) {
    try {
      const raw = await runProvider(provider);
      // Strip Markdown fences before validating the provider's JSON.
      const data = shape.safeParse(
        JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")),
      );
      if (data.success) return { ...data.data, provider: provider.id };
    } catch (error) {
      // A safety refusal ends the request without trying another provider.
      if (error instanceof SafetyRefusal)
        throw new HttpError(422, "The AI provider declined this request.");
    }
  }
  throw new HttpError(
    503,
    unavailableMessage ||
      "No eligible AI provider is available for this request. Use the recipe planner or manual food log.",
  );
}

export async function providerCall(
  provider,
  prompt,
  image,
  fetcher = fetch,
  conversation = {},
) {
  const gemini = provider.protocol === "gemini";
  const groq = provider.protocol === "groq";
  const cloudflare = provider.protocol === "cloudflare";
  const router = provider.protocol === "openrouter";
  const zai = provider.protocol === "zai";
  const defaultTimeout = router ? 15000 : 12000;
  const timeout = Number(
    (router ? process.env.OPENROUTER_TIMEOUT_MS : process.env.AI_TIMEOUT_MS) ||
      defaultTimeout,
  );
  const signal = AbortSignal.timeout(
    Math.min(
      router ? 20000 : 12000,
      Math.max(
        1000,
        Number.isFinite(timeout) ? Math.floor(timeout) : defaultTimeout,
      ),
    ),
  );
  if (image && !provider.photos)
    throw new Error("This provider does not accept food photos.");
  const model =
    image && provider.visionModel ? provider.visionModel : provider.model;
  const url = gemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`
    : provider.url;
  const systemPrompt =
    conversation.instructions ||
    "Return only a JSON object. Provide general educational wellness information. Never give medical advice, diagnose, or claim ingredient, allergen, or price verification.";
  const instructions = zai
    ? `${systemPrompt}\nRespond with a single valid JSON object, without Markdown or commentary.`
    : systemPrompt;
  const history = conversation.history || [];
  const data = gemini
    ? {
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [
          ...history.map(({ role, content }) => ({
            role: role === "assistant" ? "model" : "user",
            parts: [{ text: content }],
          })),
          { role: "user", parts: [{ text: prompt }] },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          maxOutputTokens: 1500,
          ...(provider.model === "gemini-4-hydrogen"
            ? { thinkingConfig: { thinkingLevel: "LOW" } }
            : {}),
        },
      }
    : {
        model,
        messages: [
          { role: "system", content: instructions },
          ...history,
          {
            role: "user",
            content: image
              ? [
                  { type: "text", text: prompt },
                  {
                    type: "image_url",
                    image_url: {
                      url: `data:image/jpeg;base64,${image.toString("base64")}`,
                    },
                  },
                ]
              : prompt,
          },
        ],
        ...(zai || (cloudflare && image)
          ? {}
          : { response_format: { type: "json_object" } }),
        ...(zai ? { thinking: { type: "disabled" } } : {}),
        ...(cloudflare ? { options: { rejectIfBusy: true } } : {}),
        ...(groq
          ? {
              max_completion_tokens: 1500,
              ...(/^openai\/gpt-oss-(20b|120b)$/.test(model)
                ? { reasoning_effort: "low", include_reasoning: false }
                : {}),
              ...(model === "qwen/qwen3.8-27b"
                ? { reasoning_effort: "none" }
                : {}),
            }
          : { max_tokens: cloudflare ? 800 : 1500 }),
        ...(router
          ? {
              provider: {
                require_parameters: true,
                max_price: { prompt: 0, completion: 0, image: 0, request: 0 },
                ...(provider.privateInput
                  ? { data_collection: "deny", zdr: true }
                  : {}),
              },
            }
          : {}),
      };
  const response = await fetcher(url, {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "content-type": "application/json",
      ...(gemini
        ? { "x-goog-api-key": provider.key }
        : { authorization: `Bearer ${provider.key}` }),
    },
    body: JSON.stringify(data),
  });
  const output = await response.json();
  if (gemini) {
    const first = output.candidates?.[0];
    if (
      output.promptFeedback?.blockReason ||
      [
        "SAFETY",
        "BLOCKLIST",
        "PROHIBITED_CONTENT",
        "SPII",
        "RECITATION",
        "IMAGE_SAFETY",
      ].includes(first?.finishReason)
    )
      throw new SafetyRefusal();
    if (!response.ok) throw new Error("The provider is unavailable.");
    return (
      first?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text || "")
        .join("") || ""
    );
  }
  const first = output.choices?.[0];
  if (
    first?.message?.refusal ||
    first?.finish_reason === "content_filter" ||
    (zai && (first?.finish_reason === "sensitive" || String(output.error?.code) === "1301")) ||
    /content.?policy|safety|content.?filter/i.test(output.error?.code || "") ||
    (cloudflare && Array.isArray(output.errors) && output.errors.some(({ message }) =>
      /content.?policy|safety|content.?filter/i.test(message || ""),
    ))
  )
    throw new SafetyRefusal();
  if (!response.ok) throw new Error("The provider is unavailable.");
  return first?.message?.content || "";
}

export async function useQuota(user) {
  const owner = user._id;
  await AiUsage.init();
  const configured = Number(process.env.AI_DAILY_LIMIT || 8);
  const freeLimit = Number.isFinite(configured)
    ? Math.min(50, Math.max(1, Math.floor(configured)))
    : 8;
  const limit =
    membership(user).tier === "pro" ? Math.min(50, freeLimit * 2) : freeLimit;
  try {
    // Check and increment the daily count in one database write.
    await AiUsage.updateOne(
      { owner, date: today(), count: { $lt: limit } },
      {
        $inc: { count: 1 },
        $setOnInsert: { expires: new Date(Date.now() + 172800000) },
      },
      { upsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    throw new HttpError(
      429,
      "Today's AI allowance has been used. Manual tools remain available.",
    );
  }
}

const foodSchemaPrompt =
  "Return {name, assumptions, nutrition:{calories,protein,carbs,fat}} for one estimated portion, with grams for macros. Keep assumptions explicit.";
const photoPrompt =
  'Look at the food in this image. If no identifiable meal or food is visible, return only {"foodVisible":false}. Otherwise estimate the full portion shown. Return JSON {name, assumptions, nutrition:{calories,protein,carbs,fat}}. Use numbers for total kcal and grams of macros. Briefly state your portion assumption and any uncertainty about oils or hidden ingredients (under 400 characters).';
const photoEstimateShape = z.union([
  estimateShape,
  z.object({ foodVisible: z.literal(false) }).strict(),
]);
const imageUpload = multer({
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 1 },
});
export const aiRouter = Router();
aiRouter.use(requireUser);
function requireAiTerms(user) {
  if (!hasAcceptedTerms(user))
    throw new HttpError(
      403,
      "Review and accept the current terms before sending content to AI.",
      { code: "TERMS_ACCEPTANCE_REQUIRED" },
    );
}
aiRouter.get("/", async (req, res) => {
  const list = providers();
  const pro = membership(req.user).tier === "pro";
  const text = list.some((provider) => provider.privateText);
  const thread = await CoachThread.findOne({ owner: req.user._id }).lean();
  res.json({
    publicCoach: list.length > 0,
    text,
    coachText: pro && text,
    coachUpgrade: !pro && text,
    photos: pro && list.some((p) => p.photos),
    photoUpgrade: !pro && list.some((p) => p.photos),
    foodPresets: foodPresetChoices,
    topics: Object.keys(topics),
    entries: (thread?.entries || [])
      .filter((entry) => pro || Object.hasOwn(topics, entry.topicKey))
      .map(publicCoachEntry),
  });
});

function publicCoachEntry({ topic, topicKey, answer, date }) {
  return { topic, topicKey, answer, date };
}

const macroGrams = z.object({
  protein: z.number().min(0).max(1000),
  carbs: z.number().min(0).max(1000),
  fat: z.number().min(0).max(1000),
});
aiRouter.post("/targets", async (req, res) => {
  const { previous, field, value } = parse(
    z.strictObject({
      previous: macroGrams.extend({ calories: z.number().min(1200).max(6000) }),
      field: z.enum(["calories", "protein", "carbs", "fat"]),
      value: z.number(),
      consent: z.boolean().optional(),
    }),
    req.body,
  );
  let local;
  try {
    local = balanceTargets(previous, field, value);
  } catch (err) {
    throw new HttpError(422, err.message);
  }
  if (!hasAcceptedTerms(req.user))
    return res.json({
      targets: local,
      mode: "local",
      reason: "Used your previous proportions.",
    });
  const list = providers().filter((p) => p.privateText);
  try {
    if (!list.length) throw new HttpError(503, "AI is unavailable.");
    await useQuota(req.user);
    const proposal = await fallback(
      list,
      (provider) =>
        providerCall(
          { ...provider, privateInput: true },
          `Keep ${field} at ${value} and daily energy at ${local.calories} kcal. Prior split in grams: protein ${previous.protein}, carbs ${previous.carbs}, fat ${previous.fat}. Return the proportionally adjusted grams.`,
          undefined, fetch, {
            instructions: 'Calculate a proportional energy split using 4 kcal/g for protein and carbs and 9 for fat. Respond in JSON with exactly three numeric fields named "protein", "carbs", and "fat". Round each to one decimal place.',
          },
        ),
      macroGrams,
    );
    const targets = balanceTargets(previous, field, value, proposal);
    // An outlier from a model must not quietly replace the member's existing split.
    if (
      ["protein", "carbs", "fat"].some(
        (k) => Math.abs(targets[k] - local[k]) > Math.max(5, local[k] * 0.15),
      )
    )
      return res.json({
        targets: local,
        mode: "local",
        reason:
          "The AI suggestion diverged from your existing split. Used your previous proportions.",
      });
    res.json({ targets, mode: "ai" });
  } catch (error) {
    if (![429, 503].includes(error.status)) throw error;
    res.json({
      targets: local,
      mode: "local",
      reason:
        error.status === 429
          ? "Daily AI allowance reached. Used your previous proportions."
          : "AI is unavailable. Used your previous proportions.",
    });
  }
});

aiRouter.post("/coach", async (req, res) => {
  const input = parse(
    z
      .object({
        topic: z.enum(Object.keys(topics)).optional(),
        message: z.string().trim().min(1).max(500).optional(),
        contextTopics: z
          .array(z.enum(Object.keys(topics)))
          .max(4)
          .default([]),
      })
      .refine((entry) => Boolean(entry.topic) !== Boolean(entry.message)),
    req.body,
  );
  if (input.message && membership(req.user).tier !== "pro")
    throw new HttpError(
      403,
      "Choose a free suggestion or upgrade to Pro to send your own message.",
      { code: "COACH_PRO_REQUIRED" },
    );
  if (input.message) requireAiTerms(req.user);
  const list = providers().filter(
    (provider) => input.topic || provider.privateText,
  );
  if (!list.length)
    throw new HttpError(503, "No eligible coach provider is configured.");
  await useQuota(req.user);
  const topic = input.topic ? topics[input.topic] : input.message;
  const thread = await CoachThread.findOne({ owner: req.user._id }).lean();
  const recent = (thread?.entries || [])
    .filter((entry) => input.message || Object.hasOwn(topics, entry.topicKey))
    .slice(-4);
  const history = recent.flatMap((entry) => [
    { role: "user", content: entry.topic },
    { role: "assistant", content: entry.answer },
  ]);
  const result = await fallback(
    list,
    (provider) =>
      providerCall(
        { ...provider, privateInput: Boolean(input.message) },
        topic,
        undefined,
        fetch,
        {
          history,
          instructions:
            'You are Wellora’s conversational food, grocery and movement coach in Tunisia. Answer the latest message directly, remember details in this conversation and match the user’s language. For suggested questions, give two or three practical steps and keep the reply concise. Give general ideas, never diagnose or claim to have verified prices or allergens. Return a JSON object with one string field "answer".',
        },
      ),
    coachShape,
    "Coach could not reach an available AI service. Your message is still here. Try sending it again.",
  );
  const entry = { topic, topicKey: input.topic, ...result, date: new Date() };
  await CoachThread.findOneAndUpdate(
    { owner: req.user._id },
    { $push: { entries: { $each: [entry], $slice: -20 } } },
    { upsert: true },
  );
  res.json({ entry: publicCoachEntry(entry) });
});

aiRouter.post("/food", async (req, res) => {
  const input = parse(
    z.union([
      z.strictObject({ preset: z.enum(Object.keys(foodPresets)) }),
      z.strictObject({
        description: z.string().trim().min(4).max(300),
        consent: z.boolean().optional(),
      }),
    ]),
    req.body,
  );
  if (input.description) requireAiTerms(req.user);
  const list = providers().filter(
    (provider) => input.preset || provider.privateText,
  );
  const preset = foodPresets[input.preset];
  const reference = () => res.json({
    name: preset.name,
    assumptions: `Reference estimate for ${preset.description}. Adjust for your portion and ingredients.`,
    nutrition: preset.reference,
    provider: "reference",
  });
  if (!list.length && preset) return reference();
  if (!list.length)
    throw new HttpError(
      503,
      "Food descriptions need an AI provider configured on this server. Try Common meals or enter nutrition manually.",
    );
  try {
    await useQuota(req.user);
    const description = preset?.description ?? input.description;
    const estimate = await fallback(
      list,
      (provider) =>
        providerCall(
          { ...provider, privateInput: !input.preset },
          `${foodSchemaPrompt} Reference portion: ${description}`,
        ),
      estimateShape,
    );
    return res.json(estimate);
  } catch (error) {
    if (preset && [429, 503].includes(error.status)) return reference();
    throw error;
  }
});

function requirePro(req, _res, next) {
  if (membership(req.user).tier !== "pro")
    throw new HttpError(403, "Photo estimates are included with Wellora Pro.");
  next();
}

aiRouter.post(
  "/food-photo",
  requirePro,
  (req, _res, next) => {
    requireAiTerms(req.user);
    next();
  },
  imageUpload.single("photo"),
  async (req, res) => {
    if (!req.file)
      throw new HttpError(400, "Choose a cropped food-only photo.");
    let photo;
    try {
      const pipeline = sharp(req.file.buffer, { limitInputPixels: 32_000_000 });
      const meta = await pipeline.metadata();
      if (
        !["jpeg", "png", "webp"].includes(meta.format) ||
        (meta.pages || 1) > 1
      )
        throw new Error("Unsupported photo");
      if (await matchesMascotPhoto(pipeline, meta)) {
        return res.json({
          kind: "mascot",
          message: "hey!! that's me^^..I'm not food...oh and SIX SEEVEN",
        });
      }
      const size = squareSize(meta, 960);
      photo = await pipeline
        .autoOrient()
        .resize(size, size, { fit: "cover", withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
    } catch {
      throw new HttpError(400, "Use a JPEG, PNG or WebP image.");
    }
    const list = providers().filter((provider) => provider.photos);
    if (!list.length)
      throw new HttpError(
        503,
        "Meal photos need a vision provider configured on this server. Try Common meals or enter nutrition manually.",
      );
    await useQuota(req.user);
    const draft = await fallback(
      list,
      (provider) =>
        providerCall({ ...provider, privateInput: true }, photoPrompt, photo),
      photoEstimateShape,
      "The photo estimate service is temporarily unavailable. Retry the photo or enter calories manually.",
    );
    if (draft.foodVisible === false)
      throw new HttpError(
        422,
        "No meal could be identified. Try a clearer food photo or log the meal manually.",
      );
    res.json(draft);
  },
);
