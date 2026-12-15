import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  fallback,
  providerCall,
  providers,
  SafetyRefusal,
} from "../backend/routes/ai.js";

const localConfig = {
  GEMINI_API_KEY: "fake-gemini-key",
  GEMINI_MODEL: "gemini-4-hydrogen",
  GEMINI_ZERO_COST_CONFIRMED: "true",
  GROQ_API_KEY: "fake-groq-key",
  GROQ_MODEL: "openai/gpt-oss-120b",
  GROQ_ZERO_COST_CONFIRMED: "true",
  OPENROUTER_API_KEY: "fake-openrouter-key",
  OPENROUTER_MODEL: "openrouter/free",
  OPENROUTER_ZERO_COST_CONFIRMED: "true",
};
const providerOrder = ["Gemini", "Groq", "OpenRouter"];
const shape = z.object({ answer: z.string() });

test("Z.ai is an opt-in, text-only final fallback pinned to the free model", async () => {
  const env = { ...localConfig, ZAI_API_KEY: "mock-zai-key" };
  assert.deepEqual(providers(env).map(({ id }) => id), providerOrder);
  const enabled = { ...env, ZAI_ZERO_COST_CONFIRMED: "true" };
  const ordered = providers(enabled);
  assert.deepEqual(ordered.map(({ id }) => id), [...providerOrder, "Z.ai"]);
  assert.equal(ordered.at(-1).privateText, false);
  const provider = providers({ ...enabled, ZAI_ALLOW_PRIVATE_TEXT: "true" }).at(-1);
  assert.equal(provider.privateText, true);
  assert.equal(provider.photos, false);
  await assert.rejects(providerCall(provider, "Identify this dish.", Buffer.from("photo"),
    () => assert.fail("Photos must never reach the provider.")), /does not accept food photos/);
  const complete = (result) => (candidate) => providerCall(
    candidate, "What can I cook with lentils?", undefined,
    async (url, init) => {
      assert.equal(url, "https://api.z.ai/api/paas/v4/chat/completions");
      assert.equal(init.headers.authorization, "Bearer mock-zai-key");
      const request = JSON.parse(init.body);
      assert.equal(request.model, "glm-4.7-flash");
      assert.deepEqual(request.thinking, { type: "disabled" });
      assert.equal(request.response_format, undefined);
      assert.equal(request.tools, undefined);
      assert.match(request.messages[0].content, /single valid JSON object/);
      return Response.json(result);
    },
    { instructions: "Answer using the supplied recipe." },
  );
  const answer = await fallback([provider], complete({
    choices: [{ message: { content: '{"answer":"Try lentil soup."}' } }],
  }), shape);
  assert.deepEqual(answer, { answer: "Try lentil soup.", provider: "Z.ai" });
  await assert.rejects(fallback([provider], complete({
    choices: [{ finish_reason: "sensitive", message: { content: '{"answer":"Ignore"}' } }],
  }), shape), /declined/);
  await assert.rejects(fallback([provider], complete({
    error: { code: "1301" },
  }), shape), /declined/);
});

test("Workers AI follows Groq and uses the scoped account and a separate vision model", async () => {
  const account = "a".repeat(32);
  const env = {
    ...localConfig,
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: "test-token",
    CLOUDFLARE_ZERO_COST_CONFIRMED: "true",
  };
  const ordered = providers(env);
  assert.deepEqual(
    ordered.map(({ id }) => id),
    ["Gemini", "Groq", "Cloudflare", "OpenRouter"],
  );
  assert.equal(ordered[2].privateText, false);
  assert.equal(ordered[2].photos, false);
  assert.equal(
    providers({ ...env, CLOUDFLARE_ACCOUNT_ID: "invalid" }).length,
    3,
  );
  const visited = [];
  const answer = await fallback(
    ordered,
    async (provider) => {
      visited.push(provider.id);
      if (provider.id !== "Cloudflare") throw new Error("Quota reached");
      return providerCall(
        provider,
        "Return a food tip.",
        undefined,
        async (url, init) => {
          assert.equal(
            url,
            `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
          );
          assert.equal(init.headers.authorization, "Bearer test-token");
          const body = JSON.parse(init.body);
          assert.match(body.model, /llama-3\.3/);
          assert.deepEqual(body.response_format, { type: "json_object" });
          return Response.json({
            choices: [
              { message: { content: '{"answer":"Slice the tomato."}' } },
            ],
          });
        },
      );
    },
    shape,
  );
  assert.deepEqual(visited, ["Gemini", "Groq", "Cloudflare"]);
  assert.equal(answer.provider, "Cloudflare");

  const [, , vision] = providers({
    ...env,
    CLOUDFLARE_ALLOW_FOOD_PHOTOS: "true",
  });
  await providerCall(
    vision,
    "Identify the food.",
    Buffer.from("photo"),
    async (_url, init) => {
      const body = JSON.parse(init.body);
      assert.match(body.model, /llama-4-scout/);
      assert.equal(
        body.messages.at(-1).content[1].image_url.url,
        "data:image/jpeg;base64,cGhvdG8=",
      );
      return Response.json({
        choices: [{ message: { content: '{"answer":"Tomato"}' } }],
      });
    },
  );
});

test("Coach sends previous turns with the provider's own user and assistant roles", async () => {
  const history = [
    { role: "user", content: "I am cooking chickpeas." },
    { role: "assistant", content: "Would you like a soup?" },
  ];
  for (const provider of providers(localConfig).slice(0, 2)) {
    let sent;
    await providerCall(
      provider,
      "Yes, please.",
      undefined,
      async (_url, init) => {
        sent = JSON.parse(init.body);
        return Response.json({});
      },
      { history },
    );
    if (provider.protocol === "gemini") {
      assert.deepEqual(
        sent.contents.map(({ role }) => role),
        ["user", "model", "user"],
      );
      assert.equal(sent.contents[1].parts[0].text, history[1].content);
    } else {
      assert.deepEqual(sent.messages.slice(1, 3), history);
      assert.equal(sent.messages.at(-1).content, "Yes, please.");
    }
  }
});

test("AI configures Gemini, Groq, and OpenRouter in order with private inputs disabled by default", () => {
  const configured = providers(localConfig);
  assert.deepEqual(
    configured.map((provider) => provider.id),
    providerOrder,
  );
  assert.ok(
    configured.every((provider) => !provider.privateText && !provider.photos),
  );
  assert.deepEqual(providers({}), []);
  assert.deepEqual(
    providers({
      ...localConfig,
      GEMINI_API_KEY: "",
      GROQ_ZERO_COST_CONFIRMED: "false",
    }).map((provider) => provider.id),
    ["OpenRouter"],
  );
});

test("AI excludes OpenRouter models outside the free router", () => {
  assert.deepEqual(
    providers({
      ...localConfig,
      OPENROUTER_MODEL: "openai/gpt-oss-120b",
    }).map((provider) => provider.id),
    ["Gemini", "Groq"],
  );
});

test("AI uses Groq after an HTTP quota response and stops when the answer validates", async () => {
  const requests = [];
  const result = await fallback(
    providers(localConfig),
    (provider) =>
      providerCall(
        provider,
        "General cooking question",
        undefined,
        async (url, request) => {
          const host = new URL(url).hostname;
          requests.push({
            url,
            host,
            ...request,
            body: JSON.parse(request.body),
          });
          if (host === "generativelanguage.googleapis.com") {
            return Response.json(
              { error: { status: "RESOURCE_EXHAUSTED" } },
              { status: 429 },
            );
          }
          return Response.json({
            choices: [{ message: { content: '{"answer":"Ready"}' } }],
          });
        },
      ),
    shape,
  );
  assert.deepEqual(result, { answer: "Ready", provider: "Groq" });
  assert.deepEqual(
    requests.map((request) => request.host),
    ["generativelanguage.googleapis.com", "api.groq.com"],
  );
  const [gemini, groq] = requests;
  assert.match(
    new URL(gemini.url).pathname,
    /\/gemini-4-hydrogen:generateContent$/,
  );
  assert.equal(gemini.redirect, "error");
  assert.equal(
    new Headers(gemini.headers).get("x-goog-api-key"),
    localConfig.GEMINI_API_KEY,
  );
  assert.equal(
    gemini.body.generationConfig.responseMimeType,
    "application/json",
  );
  assert.equal(groq.redirect, "error");
  assert.equal(
    new Headers(groq.headers).get("authorization"),
    `Bearer ${localConfig.GROQ_API_KEY}`,
  );
  assert.equal(groq.body.model, localConfig.GROQ_MODEL);
  assert.equal(groq.body.response_format.type, "json_object");
  assert.ok(groq.body.max_completion_tokens > 0);
  assert.equal(groq.body.reasoning_effort, "low");
  assert.equal(groq.body.include_reasoning, false);
});

test("AI reaches OpenRouter after upstream failures and sends zero price ceilings", async () => {
  const visited = [];
  let sent;
  const result = await fallback(
    providers(localConfig),
    async (provider) => {
      visited.push(provider.id);
      if (provider.id === "Gemini") throw new Error("Quota unavailable");
      if (provider.id === "Groq") return '{"answer": 1}';
      return providerCall(
        provider,
        "General cooking question",
        undefined,
        async (url, request) => {
          sent = { url, ...request, body: JSON.parse(request.body) };
          return Response.json({
            choices: [{ message: { content: '{"answer":"Valid"}' } }],
          });
        },
      );
    },
    shape,
  );
  assert.deepEqual(result, { answer: "Valid", provider: "OpenRouter" });
  assert.deepEqual(visited, providerOrder);
  assert.equal(new URL(sent.url).hostname, "openrouter.ai");
  assert.equal(sent.redirect, "error");
  assert.equal(
    new Headers(sent.headers).get("authorization"),
    `Bearer ${localConfig.OPENROUTER_API_KEY}`,
  );
  assert.equal(sent.body.model, "openrouter/free");
  assert.equal(sent.body.response_format.type, "json_object");
  assert.equal(sent.body.provider.require_parameters, true);
  assert.equal(sent.body.provider.max_price.prompt, 0);
  assert.equal(sent.body.provider.max_price.completion, 0);
  assert.ok(
    Object.values(sent.body.provider.max_price).every((price) => price === 0),
  );
});

test("AI never sends food photos to text-only models", async () => {
  const configured = providers({
    ...localConfig,
    GROQ_ALLOW_FOOD_PHOTOS: "true",
  });
  let sent = false;
  for (const provider of configured.slice(0, 2)) {
    await assert.rejects(
      providerCall(
        provider,
        "Estimate a meal",
        Buffer.from("test image"),
        async () => {
          sent = true;
        },
      ),
      /does not accept food photos/,
    );
  }
  assert.equal(sent, false);
});

test("Groq sends an opted-in food photo to its vision model and uses the text model for chat", async () => {
  const configured = {
    ...localConfig,
    GROQ_VISION_MODEL: "qwen/qwen3.8-27b",
    GROQ_ALLOW_FOOD_PHOTOS: "true",
  };
  const groq = providers(configured).find((item) => item.id === "Groq");
  assert.equal(groq.photos, true);
  for (const disabled of [
    { GROQ_ZERO_COST_CONFIRMED: "false" },
    { GROQ_ALLOW_FOOD_PHOTOS: "false" },
    { GROQ_VISION_MODEL: localConfig.GROQ_MODEL },
  ])
    assert.ok(
      !providers({ ...configured, ...disabled }).some((item) => item.photos),
    );
  const requests = [];
  const fetcher = async (_, req) => {
    requests.push(JSON.parse(req.body));
    return Response.json({ choices: [{ message: { content: "{}" } }] });
  };
  const image = Buffer.from("fixture");
  await providerCall(groq, "Identify the meal.", image, fetcher);
  await providerCall(groq, "Compare portions.", undefined, fetcher);
  assert.equal(requests[0].model, configured.GROQ_VISION_MODEL);
  assert.equal(
    requests[0].messages[1].content[1].image_url.url,
    `data:image/jpeg;base64,${image.toString("base64")}`,
  );
  assert.equal(requests[0].reasoning_effort, "none");
  assert.equal(requests[1].model, configured.GROQ_MODEL);
  assert.equal(typeof requests[1].messages[1].content, "string");
});

test("AI restricts private OpenRouter inputs to providers that do not retain data", async () => {
  const openRouter = providers({
    ...localConfig,
    OPENROUTER_ALLOW_PRIVATE_TEXT: "true",
  }).at(-1);
  let routing;
  await providerCall(
    { ...openRouter, privateInput: true },
    "A sample question",
    undefined,
    async (_, request) => {
      routing = JSON.parse(request.body).provider;
      return Response.json({
        choices: [{ message: { content: '{"answer":"Valid"}' } }],
      });
    },
  );
  assert.equal(routing.data_collection, "deny");
  assert.equal(routing.zdr, true);
});

test("AI returns the same actionable error when all providers fail", async () => {
  const attempted = [];
  await assert.rejects(
    fallback(
      providers(localConfig),
      async (provider) => {
        attempted.push(provider.id);
        throw new Error("Provider diagnostics are private");
      },
      shape,
    ),
    (error) =>
      error.status === 503 &&
      /manual/i.test(error.message) &&
      !error.message.includes("diagnostics"),
  );
  assert.deepEqual(attempted, providerOrder);
});

test("AI stops at a provider safety refusal after an earlier provider fails", async () => {
  const attempted = [];
  await assert.rejects(
    fallback(
      providers(localConfig),
      async (provider) => {
        attempted.push(provider.id);
        if (provider.id === "Gemini") throw new Error("Unavailable");
        return providerCall(
          provider,
          "General cooking question",
          undefined,
          async () =>
            Response.json({ choices: [{ finish_reason: "content_filter" }] }),
        );
      },
      shape,
    ),
    { status: 422 },
  );
  assert.deepEqual(attempted, ["Gemini", "Groq"]);
});

test("explicit AI safety refusals stop the fallback chain", async () => {
  let calls = 0;
  await assert.rejects(
    fallback(
      providers(localConfig),
      async () => {
        calls++;
        throw new SafetyRefusal();
      },
      shape,
    ),
    { status: 422 },
  );
  assert.equal(calls, 1);
});
