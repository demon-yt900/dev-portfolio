import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  assertDevEngineEnabled,
  isDevEngineEnabled,
} from "../lib/dev-engine/feature-flag";
import {
  decryptApiKey,
  encryptApiKey,
  maskApiKey,
  redactDevSecrets,
  rotateEncryptedRecord,
} from "../lib/dev-engine/vault";

const KEY_V1 = randomBytes(32).toString("base64");
const KEY_V2 = randomBytes(32).toString("base64");
const WRONG_KEY = randomBytes(32).toString("base64");

describe("DEV Engine feature flag", () => {
  it("defaults to disabled when DEV_ENGINE_ENABLED is unset or false", () => {
    assert.equal(isDevEngineEnabled({}), false);
    assert.equal(isDevEngineEnabled({ DEV_ENGINE_ENABLED: "false" }), false);
    assert.throws(() => assertDevEngineEnabled({ DEV_ENGINE_ENABLED: "false" }), /disabled/i);
  });

  it("enables only when DEV_ENGINE_ENABLED=true", () => {
    assert.equal(isDevEngineEnabled({ DEV_ENGINE_ENABLED: "true" }), true);
    assert.doesNotThrow(() => assertDevEngineEnabled({ DEV_ENGINE_ENABLED: "true" }));
  });
});

describe("DEV Engine AES-256-GCM credential vault", () => {
  const envV1 = { VAULT_MASTER_KEY_V1: KEY_V1, VAULT_ACTIVE_KEY_VERSION: "1" };

  it("encrypts and decrypts round-trip with masked keyHint", () => {
    const secret = "sk-proj-test-1234567890abcdef";
    const record = encryptApiKey(
      { userId: "google-user-1", provider: "openai", keyId: "key-1", plaintextKey: secret },
      envV1
    );

    assert.notEqual(record.encryptedKey, secret);
    assert.equal(record.keyVersion, 1);
    assert.equal(record.keyHint, maskApiKey(secret));
    assert.equal(record.keyHint.includes("1234567890"), false);

    const plain = decryptApiKey(record, "google-user-1", envV1);
    assert.equal(plain, secret);
  });

  it("rejects wrong master key", () => {
    const record = encryptApiKey(
      { userId: "user-1", provider: "anthropic", keyId: "key-1", plaintextKey: "sk-ant-test-9988776655" },
      envV1
    );
    assert.throws(() =>
      decryptApiKey(record, "user-1", { VAULT_MASTER_KEY_V1: WRONG_KEY })
    );
  });

  it("rejects modified ciphertext and modified authTag", () => {
    const record = encryptApiKey(
      { userId: "user-1", provider: "deepseek", keyId: "key-1", plaintextKey: "sk-ds-test-1122334455" },
      envV1
    );

    const rawCipher = Buffer.from(record.encryptedKey, "base64");
    rawCipher[0] ^= 0xff;
    assert.throws(() =>
      decryptApiKey({ ...record, encryptedKey: rawCipher.toString("base64") }, "user-1", envV1)
    );

    const rawTag = Buffer.from(record.authTag, "base64");
    rawTag[0] ^= 0xff;
    assert.throws(() =>
      decryptApiKey({ ...record, authTag: rawTag.toString("base64") }, "user-1", envV1)
    );
  });

  it("rejects modified AAD fields (userId, provider, keyId)", () => {
    const record = encryptApiKey(
      { userId: "user-1", provider: "gemini", keyId: "key-1", plaintextKey: "AIzaSyTestSecretKey123456" },
      envV1
    );

    assert.throws(() =>
      decryptApiKey({ ...record, provider: "openai" }, "user-1", envV1)
    );
    assert.throws(() =>
      decryptApiKey({ ...record, keyId: "key-2" }, "user-1", envV1)
    );
    assert.throws(() =>
      decryptApiKey({ ...record, userId: "user-2" }, "user-2", envV1)
    );
  });

  it("enforces strict cross-user isolation", () => {
    const record = encryptApiKey(
      { userId: "user-A", provider: "openai", keyId: "key-1", plaintextKey: "sk-userA-secret-123456" },
      envV1
    );

    assert.throws(
      () => decryptApiKey(record, "user-B", envV1),
      /cross-user credential access denied/i
    );
  });

  it("rotates encrypted records cleanly from V1 to V2", () => {
    const secret = "sk-ant-rotate-me-abcdef123456";
    const v1Record = encryptApiKey(
      { userId: "user-1", provider: "anthropic", keyId: "key-rot", plaintextKey: secret },
      envV1
    );
    assert.equal(v1Record.keyVersion, 1);

    const dualEnv = {
      VAULT_MASTER_KEY_V1: KEY_V1,
      VAULT_MASTER_KEY_V2: KEY_V2,
      VAULT_ACTIVE_KEY_VERSION: "2",
    };
    const v2Record = rotateEncryptedRecord(v1Record, "user-1", 2, dualEnv);
    assert.equal(v2Record.keyVersion, 2);
    assert.notEqual(v2Record.encryptedKey, v1Record.encryptedKey);
    assert.equal(decryptApiKey(v2Record, "user-1", dualEnv), secret);

    // Retiring V1 still allows V2 decryption
    const v2OnlyEnv = { VAULT_MASTER_KEY_V2: KEY_V2, VAULT_ACTIVE_KEY_VERSION: "2" };
    assert.equal(decryptApiKey(v2Record, "user-1", v2OnlyEnv), secret);
  });

  it("redacts OpenAI, Anthropic, Gemini, DeepSeek and extra secrets", () => {
    const text =
      "Failed with sk-proj-abc1234567890xyz and sk-ant-xyz9876543210abc and AIzaSyMockKey1234567890 and custom-token-99887766";
    const redacted = redactDevSecrets(text, ["custom-token-99887766"]);
    assert.equal(redacted.includes("sk-proj-abc"), false);
    assert.equal(redacted.includes("sk-ant-xyz"), false);
    assert.equal(redacted.includes("AIzaSyMockKey"), false);
    assert.equal(redacted.includes("custom-token-99887766"), false);
    assert.match(redacted, /\[REDACTED_KEY\]/);
  });
});
