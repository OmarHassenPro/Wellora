import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { z } from "zod";
import { requireUser } from "./auth.js";
import { HttpError, parse } from "./http.js";
import { AiUsage, CoachThread } from "./models.js";
import { squareSize } from "./photos.js";
import { today } from "../src/lib/core.js";

const topics = {
  leftovers:
    "Share a general food-prep strategy for planning leftovers and reducing waste.",
  pantry:
    "Explain how to plan balanced meals around staple foods from a Tunisian pantry.",
  budget:
    "Explain how to compare package sizes and plan a grocery budget in Tunisia.",
  movement:
    "Give general ideas for fitting comfortable walking into a student schedule.",
  meals:
    "Explain how to assemble a balanced meal using familiar affordable ingredients in Tunisia.",
};
const coachShape = z.object({ answer: z.string().trim().min(20).max(2400) });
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

function providers() {
  const env = process.env;
  const list = [
    {
      id: "Gemini",
      protocol: "gemini",
      model: env.GEMINI_MODEL,
      key: env.GEMINI_API_KEY,
      enabled: env.GEMINI_ZERO_COST_CONFIRMED === "true",
      privateText: false,
      photos: false,
    },
  ];
  for (const number of [2, 3]) {
    const prefix = `AI_FALLBACK_${number}_`;
    list.push({
      id: `Fallback ${number}`,
      protocol: "compatible",
      url: env[prefix + "URL"],
      key: env[prefix + "KEY"],
      model: env[prefix + "MODEL"],
      enabled: env[prefix + "ZERO_COST_CONFIRMED"] === "true",
      privateText: env[prefix + "ALLOW_PRIVATE_TEXT"] === "true",
      photos: env[prefix + "ALLOW_FOOD_PHOTOS"] === "true",
    });
  }
  return list.filter(
    (p) =>
      p.enabled &&
      p.key &&
      p.model &&
      (p.protocol === "gemini" || /^https:\/\//.test(p.url || "")),
  );
}

export class SafetyRefusal extends Error {}

export async function fallback(providers, runProvider, shape) {
  for (const provider of providers) {
    try {
      const raw = await runProvider(provider);
      const data = shape.safeParse(
        JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")),
      );
      if (data.success) return { ...data.data, provider: provider.id };
    } catch (error) {
      if (error instanceof SafetyRefusal)
        throw new HttpError(
          422,
          "The AI provider declined this request. Manual logging is available.",
        );
    }
  }
  throw new HttpError(
    503,
    "No eligible AI provider is available for this request. Use the recipe planner or manual food log.",
  );
}

async function providerCall(provider, prompt, image) {
  const timeout = Number(process.env.AI_TIMEOUT_MS || 5000);
  const signal = AbortSignal.timeout(
    Math.min(7000, Math.max(1000, Number.isFinite(timeout) ? timeout : 5000)),
  );
  const gemini = provider.protocol === "gemini";
  const url = gemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`
    : provider.url;
  const instructions =
    "Return only a JSON object. Provide general educational wellness information. Never give medical advice, diagnose, or claim ingredient, allergen, or price verification.";
  const data = gemini
    ? {
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          maxOutputTokens: 1500,
        },
      }
    : {
        model: provider.model,
        messages: [
          { role: "system", content: instructions },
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
        response_format: { type: "json_object" },
        max_tokens: 1500,
      };
  const response = await fetch(url, {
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
    /content.?policy|safety|content.?filter/i.test(output.error?.code || "")
  )
    throw new SafetyRefusal();
  if (!response.ok) throw new Error("The provider is unavailable.");
  return first?.message?.content || "";
}

async function useQuota(owner) {
  await AiUsage.init();
  const configured = Number(process.env.AI_DAILY_LIMIT || 8);
  const limit = Number.isFinite(configured)
    ? Math.min(50, Math.max(1, Math.floor(configured)))
    : 8;
  try {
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
const imageUpload = multer({
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 1 },
});
export const aiRouter = Router();
aiRouter.use(requireUser);
aiRouter.get("/", async (req, res) => {
  const list = providers();
  const thread = await CoachThread.findOne({ owner: req.user._id }).lean();
  res.json({
    publicCoach: list.length > 0,
    text: list.some((p) => p.privateText),
    photos: list.some((p) => p.photos),
    topics: Object.keys(topics),
    entries: thread?.entries || [],
  });
});

aiRouter.post("/coach", async (req, res) => {
  const input = parse(
    z
      .object({
        topic: z.enum(Object.keys(topics)).optional(),
        message: z.string().trim().min(4).max(500).optional(),
        consent: z.boolean().default(false),
        contextTopics: z
          .array(z.enum(Object.keys(topics)))
          .max(4)
          .default([]),
      })
      .refine((entry) => Boolean(entry.topic) !== Boolean(entry.message)),
    req.body,
  );
  const list = providers().filter(
    (provider) => input.topic || (input.consent && provider.privateText),
  );
  if (!list.length)
    throw new HttpError(503, "No eligible coach provider is configured.");
  await useQuota(req.user._id);
  const topic = input.topic ? topics[input.topic] : input.message;
  const context = input.contextTopics.map((key) => topics[key]).join(" ");
  const result = await fallback(
    list,
    (provider) =>
      providerCall(
        provider,
        `Answer this wellness question in {"answer":"..."}. Previous general topics in this conversation: ${context}. Current question: ${topic}`,
      ),
    coachShape,
  );
  const entry = { topic, ...result, date: new Date() };
  await CoachThread.findOneAndUpdate(
    { owner: req.user._id },
    { $push: { entries: { $each: [entry], $slice: -20 } } },
    { upsert: true },
  );
  res.json({ entry });
});

aiRouter.post("/food", async (req, res) => {
  const { description } = parse(
    z.object({
      description: z.string().trim().min(4).max(300),
      consent: z.literal(true),
    }),
    req.body,
  );
  const list = providers().filter((provider) => provider.privateText);
  if (!list.length)
    throw new HttpError(
      503,
      "No eligible provider is configured for food descriptions. Enter nutrition manually.",
    );
  await useQuota(req.user._id);
  res.json(
    await fallback(
      list,
      (provider) =>
        providerCall(provider, `${foodSchemaPrompt} Food: ${description}`),
      estimateShape,
    ),
  );
});

aiRouter.post("/food-photo", imageUpload.single("photo"), async (req, res) => {
  if (req.body.consent !== "true" || !req.file)
    throw new HttpError(400, "Confirm sharing of a cropped food-only photo.");
  const list = providers().filter((provider) => provider.photos);
  if (!list.length)
    throw new HttpError(
      503,
      "No eligible food photo provider is configured. Enter nutrition manually.",
    );
  await useQuota(req.user._id);
  let photo;
  try {
    const pipeline = sharp(req.file.buffer, { limitInputPixels: 32_000_000 });
    const meta = await pipeline.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages || 1) > 1)
      throw new Error("Unsupported photo");
    const size = squareSize(meta, 960);
    photo = await pipeline
      .autoOrient()
      .resize(size, size, { fit: "cover", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "Use a JPEG, PNG or WebP image.");
  }
  res.json(
    await fallback(
      list,
      (provider) => providerCall(provider, foodSchemaPrompt, photo),
      estimateShape,
    ),
  );
});
