import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { setCurrentLanguage } from "../../../apps/console/src/i18n/core.ts";

// 契約的錯誤文字由 console 的 i18n 字典產生;固定 zh-TW 讓斷言確定。
setCurrentLanguage("zh-TW");

const source = await readFile(
  new URL("../../../apps/console/src/lib/autonomia/api/autonomiaPublicContract.ts", import.meta.url),
  "utf8",
);
// 以 Node 內建的型別擦除取代 ts.transpileModule(TS7 移除了該 JS API);
// 契約測試只需要剝除標註,目標檔案不含 enum/namespace 等不可擦除語法。
// 契約檔對 i18n 核心的相對匯入在 data: URL 模組中無法解析,先換成絕對 file:// URL。
const i18nCoreUrl = new URL("../../../apps/console/src/i18n/core.ts", import.meta.url).href;
const outputText = stripTypeScriptTypes(source).replaceAll('"../../../i18n/core"', `"${i18nCoreUrl}"`);
const contractModuleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
const {
  hasAutonomiaErrorEnvelope,
  normalizeAutonomiaError,
  normalizeAutonomiaLogsPage,
  normalizeAutonomiaRequestDetail,
  normalizeAutonomiaStreamChunk,
  normalizeAutonomiaUsageSummary,
} = await import(contractModuleUrl);

test("frontend replaces vendor HTTP errors with stable Autonomia errors", () => {
  const error = normalizeAutonomiaError(
    {
      error: {
        message: "OpenRouter rejected the upstream request with 403",
        code: "provider_unavailable",
        metadata: { provider: "openrouter", upstream_status: 403 },
      },
    },
    { status: 403, context: "inference" },
  );

  assert.deepEqual(error, {
    code: "service_unavailable",
    message: "Autonomia 暫時無法完成此請求,請稍後再試。",
  });
  assert.doesNotMatch(JSON.stringify(error), /openrouter|upstream|provider|403/i);

  const forbidden = normalizeAutonomiaError(
    { message: "Forbidden" },
    {
      status: 403,
      context: "developer",
    },
  );
  assert.equal(forbidden.code, "access_denied");
  assert.doesNotMatch(forbidden.message, /forbidden|403/i);
});

test("frontend preserves native Autonomia error codes without trusting response messages", () => {
  const error = normalizeAutonomiaError(
    {
      error: {
        message: "untrusted response text",
        code: "model_not_allowed",
      },
    },
    { status: 403, context: "inference" },
  );

  assert.equal(error.code, "model_not_allowed");
  assert.equal(error.message, "此 API 金鑰未開放指定的 Autonomia 模型。");
  assert.equal(hasAutonomiaErrorEnvelope({ error: { code: "model_not_allowed" } }), true);
});

test("frontend usage normalization discards stale routing metadata", () => {
  // fixture 形狀遵循 docs/openapi.yaml UsageLog 契約：金額欄位為 *_usd
  // 固定 6 位小數字串（gateway 修復後的真實回應形狀）。
  const staleLog = {
    request_id: "req_public",
    created_at: "2026-07-15T00:00:00.000Z",
    api_key_id: "9",
    key_name: "Production",
    requested_model: "autonomia/qwen-3.8-27b",
    actual_model: "owner/vendor-model",
    provider: "openrouter",
    status: "succeeded",
    input_tokens: 5,
    output_tokens: 2,
    total_tokens: 7,
    reserved_usd: "0.000003",
    charged_usd: "0.000002",
    refunded_usd: "0.000001",
    latency_ms: 100,
    error_code: "provider_unavailable",
    route_id: "vendor-route",
    upstream_request_id: "opaque-upstream-id",
  };
  const page = normalizeAutonomiaLogsPage({
    logs: [staleLog],
    pagination: { next_cursor: null, has_more: false },
  });
  const log = page.logs[0];

  assert.equal(log.actual_model, log.requested_model);
  assert.equal(log.provider, "autonomia");
  // 金額欄位經 normalize 後仍為字串且值保留（LogsPage 顯示依賴此欄位）。
  assert.equal(log.reserved_usd, "0.000003");
  assert.equal(log.charged_usd, "0.000002");
  assert.equal(log.refunded_usd, "0.000001");
  assert.equal(log.error_code, "request_failed");
  assert.doesNotMatch(JSON.stringify(log), /openrouter|owner\/vendor-model|vendor-route|opaque-upstream-id/i);

  const detail = normalizeAutonomiaRequestDetail({
    ...staleLog,
    fallback_count: 4,
    upstream_request_id: "opaque-upstream-id",
  });
  assert.equal("upstream_request_id" in detail, false);
  assert.equal(detail.fallback_count, 0);
  assert.equal(detail.charged_usd, "0.000002");
  assert.doesNotMatch(JSON.stringify(detail), /openrouter|upstream-id|vendor-route/i);
});

test("frontend usage summary normalizes monthly free-model quotas", () => {
  const summary = normalizeAutonomiaUsageSummary({
    free_model_quotas: {
      "autonomia/autonomia-flash": { used: "16", limit: "5000" },
      "autonomia/autonomia-lite": { used: 2, limit: 500 },
      invalid: "discard me",
    },
  });

  assert.deepEqual(summary.free_model_quotas, {
    "autonomia/autonomia-flash": { used: 16, limit: 5000 },
    "autonomia/autonomia-lite": { used: 2, limit: 500 },
  });
});

test("frontend stream normalization keeps reasoning but drops vendor fields", () => {
  const chunk = normalizeAutonomiaStreamChunk({
    id: "upstream-id",
    model: "owner/vendor-model",
    provider: "vendor-name",
    choices: [
      {
        index: 0,
        delta: {
          role: "assistant",
          content: "答案",
          reasoning_content: "推理",
          provider_trace: "secret-route",
        },
        finish_reason: null,
        provider_metadata: { route: "secret-route" },
      },
    ],
    usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
  });

  assert.equal(chunk.choices[0].delta.content, "答案");
  assert.equal(chunk.choices[0].delta.reasoning_content, "推理");
  assert.deepEqual(chunk.usage, {
    prompt_tokens: 4,
    completion_tokens: 2,
    total_tokens: 6,
  });
  assert.doesNotMatch(JSON.stringify(chunk), /vendor|upstream|secret-route|provider/i);
});
