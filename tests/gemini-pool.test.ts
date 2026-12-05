import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  buildContinueGeminiBody,
  estimateGeminiCostUsd,
  extractGeminiUsage,
  redactSecrets,
} from "../lib/gemini";
import {
  checkGlobalBudget,
  classifyGeminiError,
  clearPoolMemoryForTests,
  markKeyFailure,
  markKeySuccess,
  recordGlobalUsage,
  selectEligibleKeys,
  type PoolKeyEntry,
} from "../lib/gemini-pool";

function make20Keys(): PoolKeyEntry[] {
  const projects = ["proj-a", "proj-b", "proj-c", "proj-d"];
  return Array.from({ length: 20 }, (_, i) => {
    const id = String(i + 1).padStart(2, "0");
    return {
      id,
      apiKey: `AIzaFakeTestKeySlot${id}ABCDEF123456`,
      projectId: projects[Math.floor(i / 5)],
      projectMapped: true,
    };
  });
}

describe("Gemini key pool & error classification", () => {
  beforeEach(() => {
    clearPoolMemoryForTests();
  });

  it("classifies the 5 Gemini error categories accurately", () => {
    assert.equal(
      classifyGeminiError(400, JSON.stringify({ error: { details: [{ reason: "API_KEY_INVALID" }] } })),
      "key_invalid"
    );
    assert.equal(
      classifyGeminiError(403, JSON.stringify({ error: { message: "Billing is disabled on project" } })),
      "billing_disabled"
    );
    assert.equal(
      classifyGeminiError(
        429,
        JSON.stringify({
          error: {
            status: "RESOURCE_EXHAUSTED",
            details: [{ violations: [{ quotaId: "GenerateContentRequestsPerMinutePerProject" }] }],
          },
        })
      ),
      "rpm_tpm_limit"
    );
    assert.equal(
      classifyGeminiError(
        429,
        JSON.stringify({
          error: {
            status: "RESOURCE_EXHAUSTED",
            details: [{ violations: [{ quotaId: "GenerateContentRequestsPerDayPerProject" }] }],
          },
        })
      ),
      "rpd_exhausted"
    );
    assert.equal(classifyGeminiError(503, "Service Unavailable"), "temp_failure");
    // Ambiguous 429 must NOT trigger rpd_exhausted/project-wide block
    assert.equal(classifyGeminiError(429, "Too many requests"), "rpm_tpm_limit");
  });

  it("simulates 20-key failover with project-level RPD isolation", async () => {
    const keys = make20Keys();
    const opts = { store: "memory" as const, keys, now: Date.UTC(2026, 5, 1, 10, 0, 0) };

    // Mark key 01 (proj-a) with RPD exhaustion -> all 5 keys in proj-a should be skipped
    await markKeyFailure(keys[0], "rpd_exhausted", opts);
    const eligibleAfterProjA = await selectEligibleKeys(opts);
    assert.equal(eligibleAfterProjA.length, 15);
    assert.ok(eligibleAfterProjA.every((k) => k.projectId !== "proj-a"));

    // Mark key 06 (proj-b) with RPM cooldown -> ONLY key 06 skipped, other proj-b keys remain eligible
    await markKeyFailure(keys[5], "rpm_tpm_limit", opts);
    const eligibleAfterRpm = await selectEligibleKeys(opts);
    assert.equal(eligibleAfterRpm.length, 14);
    assert.ok(eligibleAfterRpm.some((k) => k.projectId === "proj-b"));

    // Cooldown expires after 65s -> key 06 recovers
    const later = { ...opts, now: opts.now + 65_000 };
    const eligibleLater = await selectEligibleKeys(later);
    assert.equal(eligibleLater.length, 15);
    await markKeySuccess(keys[5], later);
  });

  it("handles total 20-key exhaustion cleanly", async () => {
    const keys = make20Keys();
    const opts = { store: "memory" as const, keys, now: Date.UTC(2026, 5, 1, 10, 0, 0) };
    for (const k of keys) {
      await markKeyFailure(k, "temp_failure", opts);
    }
    const eligible = await selectEligibleKeys(opts);
    assert.equal(eligible.length, 0);
  });

  it("redacts secrets and tracks estimated token/USD budget", async () => {
    const keys = make20Keys();
    const leaked = `Failed with key ${keys[0].apiKey} and AIzaAnotherSecretKey999999999999`;
    const redacted = redactSecrets(leaked, [keys[0].apiKey]);
    assert.ok(!redacted.includes(keys[0].apiKey));
    assert.ok(!redacted.includes("AIzaAnotherSecretKey"));

    const usage = extractGeminiUsage({
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500, totalTokenCount: 1500 },
    });
    assert.deepEqual(usage, { promptTokens: 1000, outputTokens: 500, totalTokens: 1500 });
    assert.ok(estimateGeminiCostUsd("gemini-3.1-flash-lite", 1_000_000, 1_000_000) > 0);

    const opts = { store: "memory" as const, keys, now: Date.UTC(2026, 5, 1, 10, 0, 0) };
    await recordGlobalUsage("gemini-3.1-flash-lite", 1000, 500, opts);
    const budget = await checkGlobalBudget(opts);
    assert.equal(budget.allowed, true);
    assert.equal(budget.tokensUsed, 1500);
  });

  it("builds safe continuation body without duplicating history", () => {
    const body = buildContinueGeminiBody({
      mode: "chat",
      messages: [{ role: "user", content: "Explain INDFood" }],
      partialText: "INDFood is a food business",
    });
    const contents = body.contents as Array<{ role: string; parts: Array<{ text: string }> }>;
    assert.equal(contents.length, 3);
    assert.equal(contents[1].role, "model");
    assert.match(contents[2].parts[0].text, /Continue strictly/i);
  });
});
