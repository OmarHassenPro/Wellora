// Express mounts this router at /api/ai. The paths below are relative to that prefix.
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
// Both sides share topic IDs so a button label can change without breaking saved chats.
import { coachSuggestions } from "../../frontend/src/data/coachSuggestions.js";

// Resolve suggestion keys from the shared Coach definitions.
const topics = Object.fromEntries(Object.entries(coachSuggestions).map(([key, item]) => [key, item.prompt]));
// Each preset pairs a fixed portion with a reference estimate.
const foodPresets = {
  // The reference portion defines what one bowl means when no custom description is sent.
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
// Expose picker labels separately from internal nutrition data.
const foodPresetChoices = Object.entries(foodPresets).map(
  ([id, { label }]) => ({
    id,
    label,
  }),
);
// Reject blank replies even if the provider returned valid JSON.
const coachShape = z.object({ answer: z.string().trim().min(1).max(4000) });
const estimateShape = z.object({
  name: z.string().trim().min(2).max(100),
  // Require the model to explain its portion assumptions.
  assumptions: z.string().trim().min(4).max(400),
  nutrition: z.object({
    // Reject implausible numeric output before returning a draft.
    calories: z.number().min(0).max(6000),
    protein: z.number().min(0).max(1000),
    carbs: z.number().min(0).max(1000),
    fat: z.number().min(0).max(1000),
  }),
});

// Keep the default text model separate from vision routing.
const cloudflareModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const cloudflareVisionModel = "@cf/meta/llama-4-scout-17b-16e-instruct";

// Provider order determines which eligible service runs first.
// Passing an environment explicitly lets tests check routing without real credentials.
export function providers(env = process.env) {
  const cloudflareAccount = env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
  return [
    {
      id: "Gemini",
      protocol: "gemini",
      model: env.GEMINI_MODEL,
      key: env.GEMINI_API_KEY,
      // A configured key alone does not enable Gemini.
      enabled: env.GEMINI_ZERO_COST_CONFIRMED === "true",
      // Exclude this provider from private chat and photo requests.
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
      // Groq photo access also requires the selected vision model.
      photos:
        env.GROQ_ALLOW_FOOD_PHOTOS === "true" &&
        env.GROQ_VISION_MODEL === "qwen/qwen3.8-27b",
    },
    {
      id: "Cloudflare",
      protocol: "cloudflare",
      // Cloudflare inference uses an account-specific endpoint.
      url: `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccount}/ai/v1/chat/completions`,
      model: cloudflareModel,
      visionModel: cloudflareVisionModel,
      // Use an account token for Workers AI requests.
      key: env.CLOUDFLARE_API_TOKEN,
      enabled:
        env.CLOUDFLARE_ZERO_COST_CONFIRMED === "true" &&
        /^[0-9a-f]{32}$/i.test(cloudflareAccount),
      privateText: env.CLOUDFLARE_ALLOW_PRIVATE_TEXT === "true",
      // Photo permission is independent of private chat permission.
      photos: env.CLOUDFLARE_ALLOW_FOOD_PHOTOS === "true",
    },
    {
      id: "OpenRouter",
      protocol: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      model: env.OPENROUTER_MODEL,
      key: env.OPENROUTER_API_KEY,
      // Restrict this adapter to the free router configuration.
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
      // Only include GLM after explicit cost confirmation.
      enabled: env.ZAI_ZERO_COST_CONFIRMED === "true",
      privateText: env.ZAI_ALLOW_PRIVATE_TEXT === "true",
      // GLM participates only in text requests.
      photos: false,
    },
  ].filter(
    (provider) =>
      // Skip incomplete configurations before attempting network calls.
      provider.enabled && provider.key?.trim() && provider.model?.trim(),
  );
}

// Distinguish policy refusals from retryable service failures.
export class SafetyRefusal extends Error {}

// The caller supplies both the operation to retry and the schema for its result.
export async function fallback(
  providers,
  runProvider,
  shape,
  unavailableMessage,
) {
  // Try eligible providers in order until one returns valid data.
  for (const provider of providers) {
    try {
      // Await each attempt before spending another provider's quota.
      const raw = await runProvider(provider);
      // Strip Markdown fences before validating the provider's JSON.
      const data = shape.safeParse(
        JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")),
      );
      // A schema mismatch lets the next provider try.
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

// Injecting fetcher lets tests simulate timeouts and provider responses offline.
export async function providerCall(
  provider,
  prompt,
  image,
  fetcher = fetch,
  conversation = {},
) {
  // Select wire formats by protocol rather than the display name.
  const gemini = provider.protocol === "gemini";
  const groq = provider.protocol === "groq";
  const cloudflare = provider.protocol === "cloudflare";
  const router = provider.protocol === "openrouter";
  const zai = provider.protocol === "zai";
  // OpenRouter gets extra time for routing.
  const defaultTimeout = router ? 15000 : 12000;
  // Read timeout overrides as milliseconds.
  const timeout = Number(
    (router ? process.env.OPENROUTER_TIMEOUT_MS : process.env.AI_TIMEOUT_MS) ||
      defaultTimeout,
  );
  // Bound each provider call so a stalled request can fall through to the next one.
  const signal = AbortSignal.timeout(
    Math.min(
      router ? 20000 : 12000,
      Math.max(
        1000,
        Number.isFinite(timeout) ? Math.floor(timeout) : defaultTimeout,
      ),
    ),
  );
  // Guard image eligibility even when called outside the router.
  if (image && !provider.photos)
    throw new Error("This provider does not accept food photos.");
  // Use the configured vision model when the request includes a photo.
  const model =
    image && provider.visionModel ? provider.visionModel : provider.model;
  const url = gemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`
    : provider.url;
  // Allow each task to supply its own response instructions.
  const systemPrompt =
    conversation.instructions ||
    "Return only a JSON object. Provide general educational wellness information. Never give medical advice, diagnose, or claim ingredient, allergen, or price verification.";
  // Reinforce JSON formatting for the GLM adapter.
  const instructions = zai
    ? `${systemPrompt}\nRespond with a single valid JSON object, without Markdown or commentary.`
    : systemPrompt;
  // Pass prior turns to the provider alongside the current prompt.
  const history = conversation.history || [];
  // Only the request format changes here. Both branches receive the same conversation.
  const data = gemini
    ? {
        // Keep Gemini system instructions separate from conversation turns.
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [
          ...history.map(({ role, content }) => ({
            // Gemini uses the model role for prior assistant replies.
            role: role === "assistant" ? "model" : "user",
            parts: [{ text: content }],
          })),
          { role: "user", parts: [{ text: prompt }] },
        ],
        generationConfig: {
          // Request structured output before validating it locally.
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
            // Text-only requests use a string instead of multimodal parts.
            content: image
              ? [
                  { type: "text", text: prompt },
                  {
                    type: "image_url",
                    image_url: {
                      // Inline the JPEG so the provider needs no public photo URL.
                      url: `data:image/jpeg;base64,${image.toString("base64")}`,
                    },
                  },
                ]
              : prompt,
          },
        ],
        // Omit JSON mode for Z.ai and Cloudflare vision requests.
        ...(zai || (cloudflare && image)
          ? {}
          : { response_format: { type: "json_object" } }),
        ...(zai ? { thinking: { type: "disabled" } } : {}),
        // A busy Workers AI endpoint can yield to the next provider instead of queuing.
        ...(cloudflare ? { options: { rejectIfBusy: true } } : {}),
        ...(groq
          ? {
              max_completion_tokens: 1500,
              // Only matching GPT-OSS models receive these reasoning flags.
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
                // Require the routed model to honor supplied parameters.
                require_parameters: true,
                // Restrict OpenRouter to routes with zero usage fees.
                max_price: { prompt: 0, completion: 0, image: 0, request: 0 },
                // Private requests also require zero data retention.
                ...(provider.privateInput
                  ? { data_collection: "deny", zdr: true }
                  : {}),
              },
            }
          : {}),
      };
  // This is the outbound request to the selected provider, separate from the browser request.
  const response = await fetcher(url, {
    method: "POST",
    // Prevent redirects from sending the request to another endpoint.
    redirect: "error",
    signal,
    headers: {
      "content-type": "application/json",
      // Gemini expects a dedicated key header. The other adapters use bearer tokens.
      ...(gemini
        ? { "x-goog-api-key": provider.key }
        : { authorization: `Bearer ${provider.key}` }),
    },
    body: JSON.stringify(data),
  });
  // Read the error body too, since providers can report refusals on failed requests.
  const output = await response.json();
  // Gemini returns candidates rather than chat completion choices.
  if (gemini) {
    const first = output.candidates?.[0];
    // Check refusal signals before classifying transport errors.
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
        // Concatenate text chunks without inserting characters into JSON.
        .map((part) => part.text || "")
        .join("") || ""
    );
  }
  // Read only the first completion because each request expects one structured answer.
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
  // Empty replies will fail validation and allow another attempt.
  return first?.message?.content || "";
}

// Track usage by member across all configured providers.
export async function useQuota(user) {
  const owner = user._id;
  // Wait for the usage index before competing quota writes.
  await AiUsage.init();
  // An unset allowance gives a free member eight attempts per day.
  const configured = Number(process.env.AI_DAILY_LIMIT || 8);
  // Clamp the configured free allowance to a whole number.
  const freeLimit = Number.isFinite(configured)
    ? Math.min(50, Math.max(1, Math.floor(configured)))
    : 8;
  // Pro doubles the base allowance up to the shared ceiling.
  const limit =
    membership(user).tier === "pro" ? Math.min(50, freeLimit * 2) : freeLimit;
  try {
    // Check and increment the daily count in one database write.
    await AiUsage.updateOne(
      { owner, date: today(), count: { $lt: limit } },
      {
        $inc: { count: 1 },
        // Expiry cleans up old counters while the date selects today's quota.
        $setOnInsert: { expires: new Date(Date.now() + 172800000) },
      },
      // Create the day's counter on the first request, then increment that same document.
      { upsert: true },
    );
  } catch (error) {
    // A capped counter collides with the unique owner and date key.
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
// Accept an explicit no-food response alongside nutrition estimates.
const photoEstimateShape = z.union([
  estimateShape,
  z.object({ foodVisible: z.literal(false) }).strict(),
]);
const imageUpload = multer({
  // Limit multipart input before decoding image pixels.
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 1 },
});
export const aiRouter = Router();
// Authentication sets req.user before any route reads membership or journal data.
aiRouter.use(requireUser);
function requireAiTerms(user) {
  if (!hasAcceptedTerms(user))
    throw new HttpError(
      403,
      "Review and accept the current terms before sending content to AI.",
      { code: "TERMS_ACCEPTANCE_REQUIRED" },
    );
}
// Opening Coach reads capabilities and history without spending an AI request.
aiRouter.get("/", async (req, res) => {
  const list = providers();
  const pro = membership(req.user).tier === "pro";
  // Custom messages require at least one private-text provider.
  const text = list.some((provider) => provider.privateText);
  // lean() returns plain objects because this route only reads the thread.
  const thread = await CoachThread.findOne({ owner: req.user._id }).lean();
  res.json({
    // Suggestions can use providers that reject private chat.
    publicCoach: list.length > 0,
    text,
    coachText: pro && text,
    // Avoid pitching chat upgrades when private chat is unavailable.
    coachUpgrade: !pro && text,
    photos: pro && list.some((p) => p.photos),
    photoUpgrade: !pro && list.some((p) => p.photos),
    foodPresets: foodPresetChoices,
    // The UI only needs topic keys to match its own labels and icons.
    topics: Object.keys(topics),
    entries: (thread?.entries || [])
      // Hide custom exchanges when membership no longer allows chat.
      .filter((entry) => pro || Object.hasOwn(topics, entry.topicKey))
      .map(publicCoachEntry),
  });
});

function publicCoachEntry({ topic, topicKey, answer, date }) {
  // Return only fields needed to render a conversation turn.
  return { topic, topicKey, answer, date };
}

const macroGrams = z.object({
  protein: z.number().min(0).max(1000),
  carbs: z.number().min(0).max(1000),
  fat: z.number().min(0).max(1000),
});
// Calculate a baseline first so a provider outage cannot block a target edit.
aiRouter.post("/targets", async (req, res) => {
  const { previous, field, value } = parse(
    z.strictObject({
      previous: macroGrams.extend({ calories: z.number().min(1200).max(6000) }),
      // Restrict the editable key before using it in target calculations.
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
  // Keep local balancing available without sending targets externally.
  if (!hasAcceptedTerms(req.user))
    return res.json({
      targets: local,
      mode: "local",
      // Explain why the original nutrient proportions were retained.
      reason: "Used your previous proportions.",
    });
  // Even a numeric target adjustment uses the private-text permission.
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
    // Reapply the member's fixed value to the model proposal.
    const targets = balanceTargets(previous, field, value, proposal);
    // An outlier from a model must not quietly replace the member's existing split.
    if (
      ["protein", "carbs", "fat"].some(
        // Allow the larger of five grams or fifteen percent per macro.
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
    // Recover locally only for quota or availability failures.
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

// Use the same handler for guided prompts and free text.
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
      // Require exactly one input mode per Coach request.
      .refine((entry) => Boolean(entry.topic) !== Boolean(entry.message)),
    req.body,
  );
  // Check chat access independently of the React controls.
  if (input.message && membership(req.user).tier !== "pro")
    throw new HttpError(
      403,
      "Choose a free suggestion or upgrade to Pro to send your own message.",
      { code: "COACH_PRO_REQUIRED" },
    );
  if (input.message) requireAiTerms(req.user);
  // A preset sends a server-defined prompt. A typed question may contain personal details.
  const list = providers().filter(
    (provider) => input.topic || provider.privateText,
  );
  if (!list.length)
    throw new HttpError(503, "No eligible coach provider is configured.");
  // Charge once for the request across all fallback attempts.
  await useQuota(req.user);
  // Resolve the current question separately from earlier turns in the thread.
  const topic = input.topic ? topics[input.topic] : input.message;
  // Rebuild context from the signed-in member's stored thread, independent of client history.
  const thread = await CoachThread.findOne({ owner: req.user._id }).lean();
  // For suggestion requests, include only earlier suggestion turns.
  const recent = (thread?.entries || [])
    .filter((entry) => input.message || Object.hasOwn(topics, entry.topicKey))
    // Limit context to four eligible exchanges.
    .slice(-4);
  // Format each exchange as a user turn followed by an assistant turn.
  const history = recent.flatMap((entry) => [
    { role: "user", content: entry.topic },
    { role: "assistant", content: entry.answer },
  ]);
  const result = await fallback(
    list,
    (provider) =>
      providerCall(
        // Flag custom prompts for provider-specific privacy settings.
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
  // Save a topic key with suggestions so history can filter them later.
  const entry = { topic, topicKey: input.topic, ...result, date: new Date() };
  // Upsert creates the member's thread on their first successful reply.
  await CoachThread.findOneAndUpdate(
    { owner: req.user._id },
    // Append and trim history in one database operation.
    { $push: { entries: { $each: [entry], $slice: -20 } } },
    { upsert: true },
  );
  // Return the public reply fields without provider metadata.
  res.json({ entry: publicCoachEntry(entry) });
});

// Text estimates bypass multipart upload processing.
// This endpoint returns a draft. The user still decides whether to log it.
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
  // The preset path uses a fixed portion and does not transmit a member's description.
  if (input.description) requireAiTerms(req.user);
  const list = providers().filter(
    (provider) => input.preset || provider.privateText,
  );
  const preset = foodPresets[input.preset];
  // A known portion can still be estimated without a model.
  const reference = () => res.json({
    name: preset.name,
    assumptions: `Reference estimate for ${preset.description}. Adjust for your portion and ingredients.`,
    nutrition: preset.reference,
    provider: "reference",
  });
  // Built-in food presets can use their reference estimate without a provider.
  if (!list.length && preset) return reference();
  if (!list.length)
    throw new HttpError(
      503,
      "Food descriptions need an AI provider configured on this server. Try Common meals or enter nutrition manually.",
    );
  try {
    // Provider retries share this one allowance deduction for the estimate.
    await useQuota(req.user);
    // Prefer the server's portion description for known dishes.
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
    // Never substitute a preset for an arbitrary description.
    if (preset && [429, 503].includes(error.status)) return reference();
    throw error;
  }
});

function requirePro(req, _res, next) {
  if (membership(req.user).tier !== "pro")
    throw new HttpError(403, "Photo estimates are included with Wellora Pro.");
  next();
}

// Check access before Multer buffers the upload or Sharp decodes it.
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
      // The pixel limit also bounds images that compress into very small files.
      const pipeline = sharp(req.file.buffer, { limitInputPixels: 32_000_000 });
      // Inspect dimensions before allocating a resized image.
      const meta = await pipeline.metadata();
      if (
        !["jpeg", "png", "webp"].includes(meta.format) ||
        (meta.pages || 1) > 1
      )
        throw new Error("Unsupported photo");
      // Handle the mascot locally before consuming the photo allowance.
      if (await matchesMascotPhoto(pipeline, meta)) {
        return res.json({
          kind: "mascot",
          message: "hey!! that's me^^..I'm not food...oh and SIX SEEVEN",
        });
      }
      // Cap the square sent for inference at 960 pixels.
      const size = squareSize(meta, 960);
      photo = await pipeline
        .autoOrient()
        .resize(size, size, { fit: "cover", withoutEnlargement: true })
        // Normalize accepted uploads to one image encoding.
        .jpeg({ quality: 82 })
        .toBuffer();
    } catch {
      throw new HttpError(400, "Use a JPEG, PNG or WebP image.");
    }
    // Select only providers enabled for food photos.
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
    // Keep non-food results out of the meal editor.
    if (draft.foodVisible === false)
      throw new HttpError(
        422,
        "No meal could be identified. Try a clearer food photo or log the meal manually.",
      );
    res.json(draft);
  },
);
