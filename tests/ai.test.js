import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { fallback, SafetyRefusal } from "../server/ai.js";

const providers = [
  { id: "Gemini" },
  { id: "Fallback 2" },
  { id: "Fallback 3" },
];
const shape = z.object({ answer: z.string() });

test("AI skips an unavailable provider and uses the next validated result after malformed output", async () => {
  const visited = [];
  const result = await fallback(
    providers,
    async (provider) => {
      visited.push(provider.id);
      if (provider.id === "Gemini") throw new Error("Quota unavailable");
      if (provider.id === "Fallback 2") return '{"answer": 1}';
      return '{"answer":"Valid"}';
    },
    shape,
  );
  assert.deepEqual(result, { answer: "Valid", provider: "Fallback 3" });
  assert.deepEqual(
    visited,
    providers.map((row) => row.id),
  );
});

test("explicit AI safety refusals stop the fallback chain", async () => {
  let calls = 0;
  await assert.rejects(
    fallback(
      providers,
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
