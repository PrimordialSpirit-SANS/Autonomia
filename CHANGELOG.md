# Changelog

All notable changes to Autonomia Gateway are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning follows [SemVer](https://semver.org/).

## [Unreleased]

### Security

- **Dependency audit clean: vulnerable `undici` pinned to patched versions
  (dev dependencies only).** `npm audit` reported 1 high (EventSource parser
  DoS, GHSA-4qv8-2p9j-2685, plus SIntegrity/content-encoding advisories) via
  two dev-only chains — `jsdom → undici 8.11.2` (console tests) and
  `wrangler → miniflare → undici 7.29.1` (Workers tooling). Neither reaches
  the production runtime (the gateway's runtime deps are `hono`, `pg`,
  `@neondatabase/serverless` and `dotenv` alongside `@autonomia/core`, plus
  `@hono/node-server` at the repo root for the Node topology), but CI's
  `npm audit --audit-level=high` gate would have failed. Root `package.json`
  now pins `jsdom → undici ^8.12.2` and `miniflare → undici ^7.30.1` via
  npm `overrides`; the lockfile was regenerated within the declared semver
  ranges (notably jsdom 30.1.2→30.1.3, wrangler 4.149.0→4.152.0,
  workerd 1.20261006.1→1.20261019.1, with the `allowScripts` install-script
  allowlist updated to the new workerd pin). The Workers bundle still builds
  (`wrangler deploy --dry-run` verified).
- **Audit remediation — authentication & session (S-01, S-08, S-09, S-17,
  S-20, S-21).** The login dummy-hash now derives its PBKDF2 iterations from
  `AUTONOMIA_PBKDF2_ITERATIONS` via a shared `configuredPbkdf2Iterations`
  helper, closing a timing oracle that revealed which e-mails were
  registered exactly in the low-iteration configuration `.dev.vars.example`
  recommends for the Workers free tier (a timing-budget test pins the
  parity). Logout now bumps the account's session epoch, so copied 30-day
  JWTs die with the logout button instead of at natural expiry, and the
  console reports a failed logout instead of pretending success. An
  unparseable `AUTONOMIA_SIGNUP_BONUS_USD` falls back to 0 USD (not 5.00)
  with a warning, a failed `BEGIN IMMEDIATE` no longer leaves the
  per-database txOpen flag set (which wedged every subsequent
  non-transactional query on that file), and missing/short `JWT_SECRET` /
  `AUTONOMIA_API_KEY_PEPPER` produce a startup warning instead of failing
  silently per-request.
- **Audit remediation — transport & deployment posture (S-02, S-03, S-04,
  S-11, S-22).** The credentialed CORS middleware now mounts only on the
  cookie-carrying `/api/auth/*` and `/api/ai/developer/*` scopes, so
  `AUTONOMIA_PUBLIC_ORIGINS` preflights on `/api/ai/v1/*` finally reach the
  public CORS layer (browser integrations were silently broken before), and
  `Access-Control-Allow-Credentials` no longer rides along on bearer-only
  401/403 responses. Remote PostgreSQL hosts default to verify-full TLS,
  with a startup warning when a connection is deliberately unverified;
  `docker-compose.yml` makes `AUTONOMIA_TRUST_PROXY` overridable and warns
  that direct port publishing requires `false`; the nginx console config
  and the Cloudflare Pages `_headers` ship baseline security headers
  (nosniff, `X-Frame-Options: DENY`, `Referrer-Policy`, a restrictive
  CSP).
- **Audit remediation — resource bounding (S-05, S-06).** Streaming
  responses only collect replay frames when the key opts into idempotent
  replay, and collection stops at the 2MB replay budget (previously every
  connection buffered a full decoded copy of the response); the `model`
  string echoed back in 404/400 errors is bounded and truncated.

### Added

- **Provider coverage enhancement — OpenRouter aggregation pool and
  Novita/Liquid direct routes (refs #54).** Two openai-compatible upstream
  providers join the registry: `novita` (`api.novita.ai/v3/openai`) and
  `liquid` (`inference.liquid.ai/v1`). The `openrouter-production` pool
  activates 33 aggregated routes covering the Meta, Microsoft, ByteDance,
  Xiaomi, inclusionAI, Upstage, Nous, Inception, Thinking Machines,
  Sakana, Reka, Writer, IBM, Tencent, MiniMax, StepFun, Mistral, Cohere,
  Perplexity, NVIDIA and Amazon model families, and 36 catalog models
  sourced from the live OpenRouter catalog (455 models surveyed) and
  Novita's model list gain real per-million USD pricing in
  `backend-pricing.v1.json` (58 models total). Dual-source fallback chains
  now cover deepseek-v3.1/r1, glm-4.6/4.5-air, qwen-plus, sonar-pro,
  lfm-2.5 and mimo-v2.6 (direct + OpenRouter), with Novita third-tier
  fallbacks for deepseek-v4-pro and kimi-k3 (price-verified). The console
  catalog syncs to 58 models / 74 provider offerings, the brand manifest
  gains 26 generated provider SVG badges, and model descriptions land in
  all six UI languages; the offerings loader currency guard
  (`autonomia_point` → `usd`) is fixed so the provider-offerings catalog
  loads at runtime. `docs/PROVIDERS.md` documents the 2026-11-05
  enhancement notes.
- **CSRF token bootstrap endpoint `GET /api/auth/csrf` (F-01, S-16).** In
  the documented cross-host, same-site topology (`console.example.com` +
  `api.example.com`) the host-only `csrf_token` cookie is unreadable from
  the console origin, so every mutating console call failed with 403
  `csrf_token_invalid` — a half-broken console that looks logged-in. The
  new endpoint returns (or mints) the token with the same cookie
  attributes as login, readable only from `FRONTEND_ORIGINS` via
  credentialed CORS; the console fetch layer obtains the token when the
  cookie is unreadable and retries once on `csrf_token_invalid` (the CSRF
  middleware rejects before any handler runs, so the retry is safe).
  `csrf_token_invalid` and `origin_forbidden` also gain actionable
  six-language console messages instead of a generic "feature
  unavailable".
- **Cross-platform line endings enforced via `.gitattributes`.** All text
  files now check out with LF on every platform (`* text=auto eol=lf`, with
  binary exceptions and CRLF preserved for `*.bat`/`*.cmd`/`*.ps1`). Without
  this, Windows contributors with the default `core.autocrlf` got a working
  tree full of CRLF files that Biome (the CI lint/format gate) rejects —
  `npx biome check .` failed locally with ~29 format errors while CI on
  Linux stayed green. Open-source onboarding should not depend on the
  contributor's git config.
- **Configurable shutdown grace for the Node topology.**
  `AUTONOMIA_SHUTDOWN_GRACE_MS` (default 3000) and
  `AUTONOMIA_SHUTDOWN_HARD_TIMEOUT_MS` (default 10000, automatically kept ≥
  grace + 2000) control how long the gateway waits for in-flight requests
  after SIGTERM/SIGINT before force-closing still-streaming SSE connections.
  Upstream streams can run up to `route.timeout_ms` (240s cap), so rolling
  deploys (k8s / compose) that want to drain streams instead of cutting them
  can now raise the grace. Effective values are logged in the
  `autonomia_gateway_listening` startup event.
- **Per-provider Prometheus metrics for failover health.** Three new
  `/metrics` families recorded on every audited upstream attempt:
  `autonomia_provider_attempts_total{provider,outcome}`,
  `autonomia_provider_failures_total{provider,error_category}`, and
  `autonomia_provider_attempt_duration_seconds_{sum,count}{provider,outcome}`
  (label values normalized to a safe charset and bounded, mirroring the
  `ai_provider_attempts` table). Previously a provider entering cooldown was
  invisible to Prometheus — operators had to query the database to learn
  which upstream was failing and why.

- **Console internationalization — six languages (#49).** The console,
  the public pages and the login screen are now localized in English,
  繁體中文, 简体中文, 日本語, Deutsch and Français via a new `I18nProvider`
  context (`apps/console/src/i18n/`), with the language preference
  persisted across browser sessions. A keyboard- and touch-accessible
  `LanguageSwitcher` (native `select`) is placed in the console sidebar,
  the public top bar and the login page, and `<html lang>`, the document
  title and the meta description follow the active language (SEO and
  accessibility). 13 unit tests (`i18n.test.ts`) pin dictionary
  completeness and fallback behavior.

### Changed

- **Console `/home` rebuilt as an architecture flow; auth screens split
  (follow-up to #52 / #53).** The landing page replaces the hero-plus-
  terminal shape with a `landing-*` layout that answers where the gateway
  actually sits: a three-column architecture figure (your application →
  `baseURL → /api/ai/v1` → the gateway's key / routing / billing services
  → upstream providers) whose caption states plainly that inference
  requests are routed to external providers; pricing moves into a real
  table with separate input and output per-million columns; the
  request-example block lets both the model and the code format be
  selected, copies out a runnable request (no line numbers, no fabricated
  response body) and warns that `AUTONOMIA_API_KEY` must be set first;
  model choices stay limited to chat-capable catalog entries, navigation
  and pricing survive a failed or chat-less catalog, brand assets degrade
  to text without losing model names or prices, and a skip-to-content
  link now precedes the hero. `/login` and `/register` become a split
  workspace-statement-plus-form layout with a password visibility toggle,
  an explicit minimum-length hint matching the gateway's 8-character
  rule, and `role="status"` / `role="alert"` result messaging. i18n:
  `home.*` / `login.*` grow from 352 to 379 keys per dictionary (27 net
  new, 8 rewritten) across all six locales, parity pinned by
  `i18n.test.ts`, with marketing phrasing replaced by verifiable copy.
  New `HomePage.test.tsx` (6 tests) and `LoginPage.test.tsx` (17 tests).

- **Console `/home` redesigned as an engineering spec sheet.** The landing
  page drops its template look (badge pill, centered hero, four-up metric
  band, icon feature cards, six model cards, boxed 01/02/03 steps, gradient
  final CTA card) for a quieter, product-first layout: an asymmetric hero
  (left-aligned copy beside a real terminal window walking the 3-step
  quickstart, one-click copyable), a hairline mono spec row for metrics, a
  real pricing table (model / provider / context window / per-million
  in-out pricing) in place of the model cards, a hairline icon-less 2x2
  feature list, a new verbatim "API surface" section (POST
  `/api/ai/v1/chat/completions`, `embeddings`, `responses`) and a flat
  hairline final CTA band. i18n: 11 new `home.*` keys across all six
  dictionaries (one stale key removed), parity pinned by `i18n.test.ts`.

- **Model catalog & pricing refresh — revision 2026-10-25.1 (#49).** The
  authoritative `packages/core/config/backend-pricing.v1.json` (and the
  console display copy under `apps/console/public/data/autonomia/`)
  moves to the new lineup — GPT-6.1 Sol, GPT-5.3 Codex, Claude Fable 5.1
  / Opus 5.5 / Sonnet 5.5 / Haiku 5.5, Gemini 4 Argon and Grok 4.7 —
  with pricing and the provider pool revised accordingly. README, docs
  and examples are aligned, and the front/back contract tests pin the
  new catalog.

### Removed

- **Offline demo mode (#49).** The `demoApi` mock backend and the
  three.js starfield/constellation visuals (`StarfieldCanvas`,
  `hiveConstellation`) are gone, along with the `?demo=1` /
  `VITE_AUTONOMIA_DEMO` entry points and the `three` dependency;
  README, the console README and `.env.example` no longer mention the
  demo. The console now requires a real gateway backend.

### Fixed

- **Release pipeline workflow lands (ECO-SUPPLY-3 completion).**
  `.github/workflows/release.yml` — pushing an annotated `v*` tag runs the
  CI gauntlet (`verify`), hard-fails if any of the four workspace manifests
  diverges from the tag (`guard-version-alignment`), stages + publishes
  `@autonomia/core` to npm with `NPM_TOKEN` (`publish-npm`), builds and pushes
  the `gateway`/`console` Docker targets to GHCR with version + `latest`
  tags and a lowercased owner path (`publish-ghcr`), and opens the GitHub
  Release with generated notes plus an npm registry availability probe
  (`github-release`). Stage 1 (#43) documented this pipeline in the
  CHANGELOG/docs before the `workflow`-scoped files could land; this commit
  is the file-level completion. Tag `v0.1.0` only after this lands
  (docs/RELEASING.md).
- **CI publish-face dry-run guardrail (ECO-SUPPLY-1).** A CI step assembles
  the staged publish artifact with the same `stage` pipeline the release
  job uses and pins the tarball shape: `dist/billing.js` present, no `src/`
  sources inside. Shape drift fails the build before anything can be
  published; no upload happens in CI.


- **Windows: core dist build smoke-import now uses `file://` URLs
  (ECO-SUPPLY-1 follow-up).** `packages/core/scripts/build-dist.mjs` and
  `packages/core/scripts/stage-publish.mjs` passed absolute paths to dynamic
  `import()`, which the Windows ESM loader rejects
  (`ERR_UNSUPPORTED_ESM_URL_SCHEME`) — the repo-standard root `npm run build`
  failed on the smoke-import step for Windows contributors. Both scripts now
  convert via `pathToFileURL`; Linux/macOS behavior is unchanged.
- **nginx console proxy body limit aligned with the gateway contract
  (ECO-SUPPLY-2 follow-up).** `client_max_body_size` was 20m while the
  gateway's contract-tested public body limit is 32MiB
  (`AUTONOMIA_PUBLIC_BODY_MAX_BYTES`), so 20–32 MiB bodies (e.g. base64 vision
  parts) were rejected with a raw 413 by nginx before the gateway's precise
  error path could run. The proxy guard is now 32m — never tighter than the
  gateway contract.
- **Audit remediation — functional batch (F-02, F-03, F-04, F-06, F-07,
  F-08, F-09).** Embeddings over-limit input now returns 400
  `context_length_exceeded` (param `input`) like chat, instead of a raw
  `RangeError` the gateway mapped to 503 with `Retry-After` (F-02);
  expired and long-released provider credential leases and inflight rows
  are cleaned up by the maintenance loop instead of growing without
  bound in the billing database (F-03); every schema migration runs in a
  transaction with its version insert, PostgreSQL ALTERs are idempotent,
  and a pre-fix partially-applied SQLite database self-heals on restart
  (F-04); all 7 runnable examples default to a model that exists in both
  catalogs, pinned by a contract test (F-06); the key-creation form
  exposes RPM / concurrency / model-allowlist fields (F-07); React error
  boundaries keep a component crash from blanking the whole console
  (F-08); inline `data:image` vision inputs are accepted up to 4MB (F-09).
- **Audit remediation — documentation & contract alignment (F-10, F-12,
  F-15, F-16, F-19, F-20, F-21, F-25, F-26, S-14, S-23).** Docs no longer
  claim unsupported endpoints return a distinguishable 400 (they 404
  `route_not_found`); the conservative byte-based input estimation is
  documented; the non-existent `insufficient_credits` code and the
  misspelled `idempotent_request_conflict` are corrected to
  `insufficient_balance` / `idempotency_conflict`; `AUTONOMIA_PORT` is
  documented; `maskAutonomiaApiKey` keeps its promised prefix shape;
  live/test key parity is stated up front; and the dangerous dead export
  `invokeWithProviderFallback` is marked `@deprecated` in favor of the
  supported `inference.ts` execution path.
- **Deep audit follow-up — phantom error codes, usage-log money fields and
  console session-expiry UX.** Three cross-endpoint contract breaks and one
  UX dead-end surfaced by the end-to-end re-audit are closed. (1) The
  gateway/core emitted `INVALID_AI_KEY_CONFIGURATION`,
  `AI_KEY_CONFIGURATION_UNAVAILABLE` and `AI_KEY_MANAGEMENT_UNAVAILABLE` on
  the key-management surface — none registered in the console's
  `ERROR_MESSAGE_KEYS` union, so the frontend's `knownErrorCode` discarded
  them and users only ever saw the generic 400/503 fallback text, losing the
  specific validation reason (e.g. an allowlist entry naming a
  non-existent model). The emitted codes now align with the registered
  `INVALID_AI_KEY_OPTIONS` / `AI_KEY_UNAVAILABLE`, and a contract test pins
  every gateway-emitted code against the console error contract while
  banning the phantom codes from returning. (2) `developerUsage.ts`
  serialized log/detail rows with `reserved_usd_micros` /
  `charged_usd_micros` / `refunded_usd_micros` numbers, violating the
  `docs/openapi.yaml` UsageLog schema (`*_usd` fixed 6-decimal USD strings,
  `additionalProperties: false`) — the console read `record.charged_usd`
  per the contract, got `undefined`, and LogsPage rendered `$0.00` for every
  row. Rows now expose `reserved_usd` / `charged_usd` / `refunded_usd` via
  the shared `usdMicrosToDecimalString` helper, matching the summary
  endpoint's `balance_usd`/`charged_usd` format, with tests pinning both
  list and detail shapes. (3) The console's auth error parser read
  `payload.error.code`, but the gateway's `/api/auth/*` errors use the flat
  envelope `{error: string, code}` — `.code` on a string is `undefined`, so
  every auth error degraded to `request_failed` and stable codes such as
  `email_taken` / `registration_disabled` were lost; the parser now reads
  the top-level `code` (object-envelope fallback kept for compatibility).
  (4) A mid-session 401 on the developer API (session expired, epoch-bumped
  or revoked) left the console showing a logged-in sidebar with stale
  balance until a full page reload; `apiFetch` now notifies a
  session-expired handler that `SessionProvider` registers to clear the
  login state, letting the login wall navigate to `/login` — `/auth/*`
  401s (wrong password, unauthenticated `/auth/me` probe) stay
  protocol-level and never trigger the handler (vitest regression).
  `docs/openapi.yaml` follows the code back to the shared contract: the
  session playground documents the full OpenAI error-envelope status set
  (400/402/404/408/409/413/429/503 via PublicError, 401 and pre-handler 403
  via the flat management envelope), `image_url` accepts data-URL parts up
  to 4,194,304 characters with the https:// 8192 limit stated,
  `messages` gains `maxItems: 256`, `spend_used_usd` becomes the
  fixed 6-decimal USD string the code always produced, and the API key
  `name` parameter documents its printable-ASCII pattern.

## [0.1.0] - 2026-10-15

### Security

- **Server-side session revocation via session epochs (SEC-01, schema v4).**
  The 7-day stateless `autonomia_token` JWT had no server-side kill switch:
  logout only deleted the browser cookie, a stolen token stayed valid until
  expiry, and the only global off-switch was rotating `JWT_SECRET` (which
  logs out every user). Schema migration v4 adds `users.session_epoch`
  (default 0; tokens issued before the upgrade carry no `epv` claim and are
  treated as epoch 0, so existing sessions survive the upgrade). The JWT
  contract gains exactly one fixed claim — `epv` — bound to the account's
  epoch at signing time (still no arbitrary claims; malformed `epv` values
  invalidate the whole token), and `authenticateToken` rejects tokens whose
  `epv` diverges from `users.session_epoch` with `401 session_revoked`.
  Revoking is `UPDATE users SET session_epoch = session_epoch + 1`, exposed
  as `node apps/gateway/scripts/revokeAutonomiaSessions.ts --all | --id <user>
  | --email <addr>` (also `npm run revoke:sessions -- --all` from
  `apps/gateway`; the script applies v4
  idempotently first, and the same `revokeAutonomiaSessions` util is the hook
  for the future change-password / admin-block flows). Bootstrap order
  changed: `ensureUsersSchema` now runs before the versioned migrations
  (v4 ALTERs `users`, mirroring how v1's partial indexes depend on
  `ledger_entries` existing). Pinned by the v3→v4 upgrade test in
  `packages/core/tests/schema-migration.test.ts` and the epoch
  mismatch / match / legacy-token cases in
  `apps/gateway/tests/sessionEpoch.test.ts`.
- **Untrusted-header rate-limit identity branch now warns (SEC-02).** When
  no socket address is injected and `AUTONOMIA_TRUST_PROXY` is unset, the
  auth rate limiter falls back to the spoofable `cf-connecting-ip` header
  (behavior kept: falling back to the shared `"local"` bucket would
  reintroduce the SN-2 site-wide lockout). That branch previously bypassed
  the one-time `autonomia_auth_rate_limit_identity_degraded` alert —
  embedders of `createApp()` (test harnesses, sidecars) were invisible to
  operators. It now emits the one-time
  `autonomia_auth_rate_limit_identity_untrusted_header` warning with an
  integration hint; pinned by `apps/gateway/tests/rateLimit.test.ts`.
- **Fixed-window rate-limit boundary documented (SEC-03, accepted).** The
  fixed-window counter allows up to `2 × max` requests across a window
  boundary (60/15 min login limit → theoretical 120 in seconds). With the
  8-character password minimum and PBKDF2-SHA256 at 600k iterations this
  does not weaken the brute-force defense target; eliminating it would
  need a multi-row sliding-window store plus a new forward-only migration.
  Documented as a known boundary in the header of
  `apps/gateway/src/middleware/rateLimit.ts` and in
  `docs/DEPLOYMENT.md` (new "Session revocation" and "Rate-limit window
  boundary" subsections).

### Added

- **OpenAI Responses API bridge (`ECO-04`).** `POST /api/ai/v1/responses`
  now serves a bridged subset of the OpenAI Responses API on top of the chat
  pipeline: `model`, `input` (string or message items, including
  `input_text`/`input_image` parts on vision models), `instructions`,
  `stream`, `max_output_tokens`, `temperature` and `top_p`. Execution,
  provider routing, the reserve→settle→refund ledger, idempotency and
  metrics are shared with chat completions and labeled `endpoint='responses'`.
  Non-streaming results are wrapped into a Responses object
  (`finish_reason=length` → `status=incomplete` with
  `incomplete_details.reason=max_output_tokens`); streaming responses are
  translated into the `response.*` SSE event sequence
  (`response.created` → `response.output_text.delta` → `response.completed`/
  `response.incomplete`) with in-band `error` events on mid-stream failures.
  Advanced Responses parameters (`background`, `previous_response_id`,
  `tools`, `reasoning`, `text`, `truncation`, …) return
  `400 unsupported_feature`; neutral ones (`user`, `store`, `metadata`,
  `service_tier`) are tolerated and dropped. New keys gain the `responses`
  scope by default and existing `chat:completions` keys keep working. The
  README and `docs/openapi.yaml` now carry a full OpenAI compatibility
  matrix (models / chat / embeddings / responses supported; audio, images,
  moderations, files, batches, realtime and legacy completions explicitly
  not), and the public path set is pinned by contract tests.

- **Structured outputs and JSON mode (`ECO-01`).** `response_format` is no
  longer rejected wholesale: `{type:"text"}` is silently accepted (the
  default), `json_object` is forwarded for models with the `json_mode`
  capability, and `json_schema` — validated for shape, depth (64) and size
  (64 KB) — is forwarded verbatim for models with the new
  `structured_outputs` capability (`openai`, `google`, `xai` routes; Anthropic
  models stay false because the Messages API has no response_format). Models
  without the capability return `400 unsupported_feature` with
  `param=response_format`. Catalog revision `2026-10-11.1` adds
  `structured_outputs` to every model and flips `json_mode` per provider
  documentation.

- **Vision (multimodal) message input (`ECO-03`).** Models with
  `capabilities.vision: true` (GPT-6 Astra, GPT-5.2, Claude 4.x, Gemini 3.x,
  Grok 4.6, Kimi K3, GLM-5.3 Flash, Qwen 3.8 Max/Flash — aligned with the
  console catalog's `input_modalities`) accept user messages whose `content`
  is an array of `text` / `image_url` parts. Image URLs must use `https://`
  or `data:image/` sources (1-8k chars, at most 64 parts per message, 32 MB
  body cap unchanged); every other role keeps the string-or-null contract and
  non-vision models reject parts. OpenAI-compatible upstreams receive the
  parts verbatim; the Anthropic adapter converts them into image source
  blocks (`https://` → url source, base64 data URLs → base64 source with the
  parsed media type). Each image part adds a conservative flat 1,000 input
  tokens to the reservation estimate.

- **Serverless PostgreSQL support across deployment platforms.** Setting
  `DATABASE_URL` to a `postgres://` string now works beyond long-lived
  servers: the adapter layer picks a driver per environment.
  `*.neon.tech` hosts (or an explicit `AUTONOMIA_PG_WS_PROXY`) select a
  Neon-compatible **WebSocket driver** (`db.pg.serverless.ts`) that runs a
  genuine interactive PG session — `BEGIN`/`COMMIT`, `FOR UPDATE` row locks
  and `pg_advisory_xact_lock` all execute statement-by-statement, so the
  billing invariants are identical to the TCP adapter; HTTP-only batch
  drivers are deliberately not used because the money path needs
  read-then-decide transactions. Everything else uses the TCP `pg` pool,
  hardened for serverless: remote hosts infer `sslmode=require` semantics
  automatically (URL params honored, `AUTONOMIA_PG_SSL=disable|require|
  verify-full` overrides, loopback/private/unix-socket hosts stay plaintext),
  pools default to one connection per instance on Vercel/Netlify/Lambda/
  Workers runtimes, pools are cached on `globalThis` to survive hot reloads,
  and idle-client errors are logged instead of crashing the process.
  `AUTONOMIA_PG_DRIVER=pg-pool|neon` forces a driver (unknown values fail
  fast). On Cloudflare Workers, a `DATABASE_URL` secret or a new `HYPERDRIVE`
  binding switches the entry off the Durable Object into a PG runtime that
  runs the Hono app directly (migrations on cold boot are serialized by a
  transaction-scoped advisory lock; cron calls maintenance without the DO
  hop); the default DO-SQLite topology is unchanged. PG adapter chunks are
  code-split and only loaded in PG mode, so DO deployments keep their cold
  start. Per-platform recipes (Vercel, Netlify, Render, Workers+Hyperdrive,
  Node VPS) are documented in `docs/DEPLOYMENT.md` (Topology C); the shared
  adapter factory and selection/SSL/pool logic are pinned by the new
  `pgServerless.test.ts`.

- **OpenAI-compatible embeddings endpoint.** `POST /api/ai/v1/embeddings`
  serves text embeddings for models whose pricing capabilities declare
  `embeddings` (new catalog entries `autonomia/text-embedding-3-small` at
  $0.02/M input tokens and `autonomia/text-embedding-3-large` at $0.13/M,
  routed through the openai pool). The endpoint reuses the chat pipeline
  verbatim — key auth, model allowlist, RPM/in-flight admission, the
  reserve→settle→refund ledger, provider attempt auditing and
  `Idempotency-Key` — with input-only billing: reservations are computed with
  zero output tokens, provider usage carries `prompt_tokens`/`total_tokens`
  only, and the minimum charge still applies. Requests accept a string or up
  to 2048 strings plus optional `dimensions`/`encoding_format`; chat models
  reject the embeddings endpoint and embedding models reject
  chat/completions. New API keys are granted the `embeddings` scope by
  default; existing keys with `chat:completions` keep working on the endpoint
  (backward-compatible scope check). Pricing revision `2026-09-19.1` also
  syncs the console's static model/provider catalogs.
- **Opt-in idempotent replay (OpenAI-compatible semantics).** API keys can now
  enable `idempotency_replay_ttl_seconds` (0-604800 seconds, default 0) at
  creation time. With a window greater than zero, successful responses — both
  JSON and full SSE frame sequences — are stored in the new
  `ai_idempotency_replays` table (schema v3) keyed by
  `(api_key_id, idempotency_key)`, and retrying a completed key with an
  identical request body replays the stored response (`200` +
  `X-Autonomia-Idempotent-Replay: true`) without a second execution, a second
  charge, or RPM/in-flight admission. A body mismatch under the same key
  returns `409 idempotency_conflict`, matching the reservation fingerprint
  check. Keys without the opt-in keep the default no-storage stance
  (`409 idempotent_request_replayed`), so prompts/completions are still never
  persisted unless a deployment explicitly chooses it per key. Replays are
  capped at 2 MB (larger responses skip storage silently), expired rows are
  purged by the maintenance loop (`expiredReplays` counter), and replay
  responses are served before admission so they cannot consume rate limit
  budget. Every replay hit also writes a lightweight `status='replayed'`
  request-log row (zero tokens, zero cost, `replay_of_request_id` pointing at
  the original request) so replays stay visible in the developer console and
  usage API; the console key form gained a matching 冪等重放 field and the
  request log a 重放 status label/filter. Requires `npm run migrate`
  (schema v3).
- **Prometheus metrics on the Node deployment.** `GET /metrics` (Node
  self-hosted topology only; not mounted on Workers, where in-process
  counters would be meaningless) exposes request counters by endpoint and
  HTTP status, request duration sums/counts, settled token usage by
  direction, settled spend in micro-USD, plus `autonomia_up`,
  `autonomia_process_uptime_seconds` and a live `autonomia_db_up` probe. Set
  `AUTONOMIA_METRICS_ENABLED=false` to opt out. The metrics module uses no
  Node-specific APIs and no dependencies; Workers imports remain inert.

### Changed

- **Console theme repainted to a dark monochrome black/white/gray palette.** The
  developer console design system (`apps/console/src/index.css`) previously
  used a light blue-accent theme (`#2563eb` on white) with green/red/blue
  semantic colors and slate-tinted neutrals. All CSS custom properties are
  now achromatic on a dark base: page/surface neutrals run `#0a0a0a` →
  `#141414` → `#1a1a1a` → `#242424` with gray hairlines, text is
  white-on-black (`#f5f5f5` / `#a8a8a8` / `#7a7a7a`), and the accent is
  near-white (`#fafafa`, hover `#ffffff`) with white-alpha soft/line tints —
  primary buttons render white with black label text. Semantic status colors
  are expressed as gray levels (error brightest `#ffffff`, success
  `#d6d6d6`, info `#a8a8a8`) so badges and alerts stay distinguishable
  without hue. Hardcoded values elsewhere in the stylesheet
  (`::selection`, badge/alert borders, auth-page gradient, dialog/drawer
  backdrops, shadows, code-block tints, demo badge) were flipped in place;
  the favicon `brand/autonomia/models/autonomia.svg` now renders in light
  gray and the static `api-404.html` already matches the dark base.
  Third-party provider logos under `public/brand/autonomia/providers/` are
  trademarks and are intentionally untouched.
- **Neutral OpenAI parameters are tolerated instead of rejected
  (`ECO-02`).** `user`, `store`, `metadata` and `service_tier` — common in
  OpenAI SDK defaults and official examples — are accepted and dropped
  (never forwarded, never fingerprinted), matching LiteLLM/one-api's ignore
  posture. Semantically meaningful parameters (`logprobs`, `top_logprobs`,
  `parallel_tool_calls`, `functions`, `function_call`) still return
  `400 unsupported_parameter` naming the field.
- **`n > 1` now fails with a distinguishable error (`ECO-05`).** Multiple
  choices remain unsupported, but the rejection is
  `400 unsupported_feature` ("send separate requests") instead of an opaque
  integer-range message; `n = 1` is still forwarded.
- **Dropped the stale root `sharp` override (`ECO-06`).** The pin to
  `^0.35.5` was dead configuration: miniflare resolves the same version on
  its own, so `npm ls sharp` output and the lockfile are unchanged after
  removal.

### Fixed

- **Opt-in idempotent replay: an expired TTL permanently killed the key
  (issue #13).** For keys with `idempotency_replay_ttl_seconds > 0`, once the
  stored replay expired, every retry with the same `Idempotency-Key` received
  `409 idempotent_request_replayed` forever: the gateway treated the expired
  replay row as a miss, but `billing.reserve`'s idempotency read found the
  original `ai_requests` row through the partial unique index
  `(api_key_id, idempotency_key)` — which has no time bound — and refused to
  re-execute. Responses over the 2 MB storage cap were never stored at all,
  so their keys were dead from the first retry, and the error code documented
  the *non-opt-in* stance, leaving opted-in clients unable to tell TTL expiry
  from "replay not stored" from "not opted in". The binding lifecycle now
  follows the replay window (OpenAI-compatible): `readIdempotency` joins the
  key's replay TTL and the replay row's expiry, and an expired (or purged)
  binding is released inside the reservation transaction — the old
  `ai_requests` row keeps its billing history with `idempotency_key` set to
  NULL and the retry executes as a brand-new request, re-storing its response
  via `ON CONFLICT … DO UPDATE` (previously `DO NOTHING` silently swallowed
  the new response against the expired-but-unpurged row). Oversized responses
  now store a same-TTL tombstone (`application/x-autonomia-replay-tombstone`)
  instead of skipping storage silently: within the window, same-key retries
  return the new distinguishable `409 idempotency_replay_not_stored` (no
  replay, no re-execution, no double charge); after the window the key is
  released like any other. Keys without the opt-in keep the permanent-binding
  stance (`409 idempotent_request_replayed`) unchanged, as do fingerprint
  conflicts (`409 idempotency_conflict`) and in-progress keys
  (`409 idempotent_request_in_progress`). The `Idempotency-Key` parameter
  docs in `docs/openapi.yaml`, the README, and the console docs page now
  document the full lifecycle.
- **Refund ledger entries recorded a shifted running balance.** The settle
  and refund paths computed the refund entry's `balance_before` as
  `read_balance − refunded` and wrote `balance_after` as the pre-update read,
  so every refund entry understated both columns by exactly the refund amount
  and the ledger chain diverged permanently from `users.balance` (a reserve of
  8 µUSD settled at 3 with a 5 µUSD refund recorded `999987 → 999992` while
  the real balance was `999997`). The ledger is the reconciliation surface, so
  every audit query would have disagreed with the account table by one refund
  per request. Both entries now record `before = read_value`,
  `after = read_value + refunded` (BigInt-exact), with a regression test pinning
  the full chain against the live `users.balance`.
- **The zero-cost settle guard was dead code.** The settle UPDATE's
  `AND (? > 0 OR reserved_usd_micros = 0)` guard bound `actualCostMicros` as a
  decimal TEXT string; SQLite's cross-type ordering places TEXT above INTEGER,
  so the guard compared true on every request and a non-zero reservation with
  a reported cost of 0 settled successfully (full silent refund) instead of
  being rejected as a data anomaly. The parameter is now `CAST` to BIGINT like
  its sibling in the same statement (the very trap the clamp was already
  casting around), turning the guard live; a zero-reservation request keeps
  its dedicated reserved-zero path, and a regression test pins
  `actual = 0 ∧ reserved > 0 ⇒ 409 invalid_billing_state` with the reservation
  left intact for reconciliation.
- **Unauthenticated and authenticated request bodies were buffered without
  any size limit.** `c.req.json()` on `/api/auth/*` (rate-limited to 60/15 min
  per IP but otherwise anonymous) and `/api/ai/v1/chat/completions` buffered
  the entire body into memory before any validation, and the developer
  console's `readJsonObject` read the full text before checking its 16 KB cap;
  with key-level RPM up to 6,000/min a valid key could amplify memory pressure
  arbitrarily. All three entry points now read bodies through a shared capped
  reader (Content-Length pre-check plus per-chunk hard cap: 32 MB on the
  public inference surface, 16 KB on auth and developer endpoints), the
  oversized public error is returned as a documented `413
  request_too_large`, and defense-in-depth caps were added inside request
  validation (`tool_calls[].function.arguments` ≤ 256 K chars,
  `tools[].function.parameters` ≤ 64 K serialized chars). Contract test
  updated to the dialect-neutral `is_active = 1` pin.
- **The developer console font stack referenced a font that does not exist.**
  The rebrand renamed `"Noto Sans TC"` to `"Noto Autonomia TC"` and the generic
  `sans-serif` fallback to an invalid `autonomia-serif`, so every client fell
  through to arbitrary system fonts. The real font names are restored.
- **Hono apps were rebuilt per request on the Durable Object path.** The
  earlier fix hoisted `createApp(env)` out of the per-request fetch on Node;
  the DO entry point still rebuilt the app (route registration, middleware
  assembly) on every request. The DO now builds its app once in the
  constructor.
- **The IP rate limiter's database path never activated on default
  deployments.** The middleware gated the database counter on
  `DATABASE_URL` being set, but the documented Node setup configures
  `AUTONOMIA_DB_PATH` (no `DATABASE_URL`), and Workers deployments never set it
  — so the documented "SQLite fixed-window limiter (global)" silently ran
  per-isolate in memory and reset on eviction. The limiter now always tries
  the installed adapter (node:sqlite, DO storage.sql, or PostgreSQL) and only
  falls back to the in-memory window when the database is unavailable, with
  the same fail-open behavior and warn log as before.

### Added

- **PostgreSQL is now a supported Node self-hosting database alongside
  SQLite.** The core stores were already dialect-aware; this release
  completes the port: versioned migrations and readiness checks carry a
  `postgres` dialect (BIGINT identity primary keys, `to_char(now() AT TIME
  ZONE 'UTC', …)` timestamp defaults, `information_schema`/`pg_indexes`
  catalog checks), timestamps remain UTC ISO-8601 TEXT strings so every
  string-comparison invariant is unchanged, and booleans stay INTEGER 1/0. A
  new `db.pg.ts` adapter (pg Pool, `?` → `$n` placeholder conversion,
  ALS-bound transactions) is installed automatically when `DATABASE_URL` is a
  `postgres://` URL. Money paths add the serialization SQLite got for free
  from its single-writer lock: `FOR UPDATE` row locks on the balance/spend
  rows read by reserve/settle/refund, and per-entity `pg_advisory_xact_lock`
  serialization for provider-pool claims and key RPM/in-flight admission.
  Six end-to-end tests on an embedded PostgreSQL (pglite) pin migration
  idempotency, the billing ledger chain, the zero-cost guard, idempotency
  replay, provider pool claim/release with health backoff, and admission
  control.
- react-router-dom was upgraded to ^7.18.4, clearing the two React Router
  moderate advisories (open redirect via backslash in `Link`/`useNavigate`
  and SSR `deserializeErrors()` constructor injection). The remaining two
  `@vitest/mocker` moderates are dev-only (no production surface) and await
  the vitest 5 major.

### Fixed

- **Settlement did not cap the charge at the reserved amount.** The `settle`
  SQL wrote `charged_usd_micros = ?` and `refunded_usd_micros = reserved - ?`
  directly from the provider-reported actual cost, so a malicious or buggy
  upstream that inflated usage could charge past the pre-authorized reservation,
  producing negative refunds and pushing user balances below what the
  reservation authorized (a reserve of 1,000 µUSD settled with an actual cost
  of 9,000 µUSD charged 9,000 and recorded a refund of −8,000). The SQL now
  clamps with `MIN(CAST(? AS INTEGER), reserved_usd_micros)` — the parameter
  must be CAST because micro-USD values bind as decimal strings (TEXT) and
  SQLite scalar functions do not apply column affinity, so an un-cast
  comparison would clamp to the wrong side; `LEAST()` is unavailable in the
  `node:sqlite` build (no `SQLITE_ENABLE_MATH_FUNCTIONS`). A regression test
  pins `actual > reserved` ⇒ `charged == reserved`, no negative refund, no
  refund ledger entry, and the balance debited exactly the reservation.
- **Node self-hosted auth rate limiting could be bypassed with a forged
  `cf-connecting-ip` header.** The login/register limiter keyed on the
  request header, which is only trustworthy behind Cloudflare; on a Node
  deployment an attacker could send a different fake IP per request to defeat
  the 60/15 min limit entirely (unlimited password brute force and signup
  farming). The Node entry point now injects the socket remote address into
  each request env (`AUTONOMIA_REMOTE_ADDR`) and the limiter uses it as the
  identity; the header is only honored when `AUTONOMIA_TRUST_PROXY=true`
  explicitly opts into a trusted reverse proxy. Cloudflare Workers/Durable
  Object deployments (where every request transits Cloudflare and the runtime
  cannot expose the socket address) keep using the header. Unit tests pin the
  full decision table.
- **Node SQLite adapter did not serialize transactions.**
  `withAutonomiaTransaction` executed `BEGIN IMMEDIATE` immediately; two
  overlapping transactions would make the second throw `cannot start a
  transaction within a transaction` (surfacing as a 503). It worked only by
  the accident that every transaction body so far contains only synchronous
  DB calls. The adapter now chains transaction starts on a per-database
  promise chain, mirroring `worker/doDb.ts`'s `txChain`, so a future real-I/O
  `await` inside a transaction can no longer surface as random 503s under
  concurrency. Tests pin serialization and rollback-releases-chain.
- **Registration race returned 500 instead of 409.** Two concurrent signups
  with the same email both passed the `findUserByEmail` check; the second
  INSERT then hit `UNIQUE(users.email)` and fell through `onError` as a 500.
  The constraint violation is now caught and mapped to `409 email_taken`.
- **`tool_choice: "none"` was ignored for Anthropic.** It was mapped to
  `undefined` (Anthropic's default `auto`), so a caller explicitly requesting
  "no tool calls this turn" could still get tool calls. OpenAI's `"none"` now
  maps to `{"type": "none"}` (supported by the Anthropic Messages API); `tools`
  stay in the request because histories containing `tool_use`/`tool_result`
  blocks require them. Tests pin all four `tool_choice` mappings.
- **Every request rebuilt the entire Hono app.** The Node server constructed
  `createApp(env)` per request; the app is now created once outside `serve()`.
- **Shutdown could hang on open SSE streams.** `server.close()` only fires its
  callback after all connections end, so live inference streams blocked the
  shutdown flow indefinitely. Connections are now tracked; after a 3s grace
  they are destroyed, and a 10s hard timeout forces exit regardless.

- **`AUTONOMIA_DB_PATH` was resolved against `process.cwd()`, so `npm run
  migrate` and `npm run dev:gateway` opened different databases.** `migrate`
  is a workspace script (cwd `apps/gateway/`) while `dev:gateway` /
  `start:gateway` run from the repo root; with the documented default
  `./autonomia.db` the schema landed in `apps/gateway/autonomia.db` but the server
  opened a fresh, empty `autonomia.db` at the repo root, and the first request
  failed with `500 no such table: users`. Relative paths — including the
  `sqlite://` / `file:` forms — now anchor to the gateway package directory
  regardless of cwd; absolute paths and `:memory:` keep their literal
  meaning. In passing, the `file:` prefix strip no longer eats the root
  slash of `file:///abs/path` (which previously degraded absolute paths to
  package-relative ones). Regression tests pin cwd-invariance from both the
  repo root and `apps/gateway/`.
- **Same-UTC-day API key expiry bypass.** `authenticateAutonomiaApiKey` compared
  `expires_at` (stored as UTC ISO-8601 text, e.g. `2026-09-15T10:00:00.000Z`)
  against SQLite `CURRENT_TIMESTAMP` (rendered with a space separator,
  `2026-09-15 10:00:00`). Lexicographically `T` > ` `, so a key expiring
  earlier on the current UTC day was treated as valid for the whole day. The
  comparison now binds a same-format ISO `now` parameter (matching the
  billing path). Regression tests pin the expired-same-day, expired-prior-day,
  unexpired and create/round-trip paths.
- **Phantom `points` field on authenticated keys.** The key-authentication
  SELECT never returned a `points` column (the users table has no such
  column; the billing ledger is USD-only), so `key.user.points` was always
  `NaN`. The field is removed, and the SELECT result is now typed by a
  `AutonomiaApiKeyAuthRow` interface so reading a column outside the SELECT is a
  compile-time error.
- **README documented a `AUTONOMIA_SIGNUP_BONUS_POINTS` environment variable**
  that does not exist; the row was removed.

### Added

- **`AUTONOMIA_TRUST_PROXY` configuration.** Opt-in flag (see Fixed above and
  `apps/gateway/.dev.vars.example`) controlling whether the auth rate limiter
  trusts the `cf-connecting-ip` header on Node self-hosted deployments behind
  a reverse proxy that overwrites it. Default (unset) uses the socket remote
  address; the Cloudflare Workers deployment is unaffected and always uses
  the header.
- **`GET /healthz` liveness/readiness probe.** Reports `200 ok` or
  `503 degraded` (with `database: ok|unavailable`) based on a `SELECT 1`
  probe through the installed DB adapter. The endpoint sits outside the
  `AUTONOMIA_ENABLED` fail-closed gate and sends `Cache-Control: no-store`, so
  load balancers can distinguish "alive but not ready" even before the
  gateway is enabled. Covered by a gateway surface test (degraded path via
  the missing adapter, ok path via a fake adapter).
- **Structured JSON logging.** New `src/utils/logger.ts`
  (`logAutonomiaEvent(level, event, fields)`) emits one JSON line per event
  (`time`, `level`, `event`, plus event metadata) on both runtimes; all
  free-text `console.error` call sites (gateway onError, key auth, key
  management, usage queries, rate-limit degradation, scheduled maintenance)
  were switched over. Only event metadata is logged — the no-prompts /
  no-keys rule from the security model is unchanged.
- **Opt-in provider smoke test** (`apps/gateway/tests/providerSmoke.test.ts`).
  Skipped by default so local runs and CI are unaffected; with
  `AUTONOMIA_SMOKE_TEST=1` (plus `AUTONOMIA_SMOKE_PROVIDER` / `AUTONOMIA_SMOKE_MODEL`
  to narrow scope and the matching provider credentials) it sends a minimal
  live completion over an enabled route, asserting route enablement,
  credential resolution, a 200 upstream response and the usage source — the
  real-upstream integration face the unit/contract suites cannot cover.
- Behavior tests for `reconcileStale`: stale reservations that already
  dispatched are quarantined (`needs_reconciliation`, balance untouched,
  awaiting the `resolveQuarantined` refund exit), while never-dispatched
  reservations are refunded in full (`reservation_expired`, 504, ledger
  credit). Previously only the stale-row SQL was covered.

### Changed

- **Idempotency replay semantics are now documented explicitly.** OpenAI
  replays the original response for a completed idempotency key; Autonomia
  (which never persists prompts/completions) returns
  `409 idempotent_request_replayed` with the original `X-Request-Id`, and
  `409 idempotent_request_in_progress` for keys still in flight. The README
  compatibility note, `docs/openapi.yaml` `Idempotency-Key` parameter, and the
  console docs page now call out the difference so replay-dependent clients
  are not surprised.
- **PBKDF2 password-hashing default raised from 25,000 to 600,000
  iterations** (OWASP Password Storage Cheat Sheet recommendation for
  PBKDF2-HMAC-SHA256). Old-format hashes still verify: the iteration count
  is stored inside the hash string, so no migration is needed. The
  timing-safe dummy hash used when an account does not exist now derives
  from `AUTONOMIA_PASSWORD_ITERATIONS` instead of a hardcoded `25000` literal,
  keeping both login paths equally expensive, and `verifyPassword` rejects
  iteration counts below the 10,000 floor the hasher already enforced.
  Cloudflare Workers free-plan CPU limits may require lowering
  `AUTONOMIA_PBKDF2_ITERATIONS` on that topology (documented in
  `.dev.vars.example`).
- **The core billing/provider-pool/attempt interfaces are fully typed.** New
  `packages/core/src/query.ts` defines the DB query contract
  (`AutonomiaQuery`/`AutonomiaQueryResult`) shared by the node:sqlite and Durable
  Object adapters; `billing.ts` exports `AutonomiaBillingStore`,
  `AutonomiaBillableBilling` (the runtime-consumed subset), typed
  reserve/settle/refund inputs and `AutonomiaBillingRow`; `providerPool.ts`
  exports `AutonomiaCredentialClaim`/`AutonomiaProviderPoolClaimStore`;
  `providerAttempts.ts` exports `AutonomiaAttemptAuditor`;
  `inference.ts`'s `createAutonomiaInferenceRuntime` now takes
  `AutonomiaInferenceRuntimeOptions` instead of `any`. The gateway side
  (`aiBilling.ts`, `aiProviderPool.ts`, `aiProviderAttempts.ts`,
  `createAutonomiaQuery`) and its runtime wiring lost their `any` annotations;
  a wrong field on a billing call is now a compile error instead of a
  runtime surprise. Test doubles were updated to the typed contracts.
- **All Biome a11y warnings fixed and the severity overrides removed.** The
  five `warn` downgrades in `biome.json` (`noSvgWithoutTitle`,
  `useAriaPropsSupportedByRole`, `useButtonType`, `useSemanticElements`,
  `noStaticElementInteractions`) are gone — these rules now fail CI at
  their default severity. Fixes: `role="group"` divs became semantic
  `<fieldset>` (key expiry / spend limit / auth mode pickers, with CSS
  resets), the log-detail backdrop became a real `<button>`, the code-tab
  buttons got `type="button"`, the brand-mark and modality badges declare
  `role="img"` for their `aria-label`s, a decorative `aria-label` on
  `<code>` became a `title`, and every brand SVG gained a `<title>`.
- **The gateway's Hono layer is fully typed.** New `src/types.ts` defines the
  shared `AutonomiaEnv` (Bindings: `AutonomiaRuntimeEnv`; Variables: `user`,
  `aiKey`, `aiUser`, `aiRequestId`) plus `AutonomiaAuthenticatedKey`; all
  middleware, routes and handlers now use `AutonomiaContext`/`AutonomiaNext`
  instead of `(c: any, next: any)`, `sendOpenAiError` takes `unknown` errors,
  `authenticateAutonomiaApiKey`/`ensureAutonomiaSessionCredential` have explicit
  return types, and `env` parameters across gateway utils are typed as
  `AutonomiaRuntimeEnv`. Remaining `any`s are limited to the deliberate
  boundary to `@autonomia/core`'s untyped inference-runtime factory.
- Removed the unused `distributed` option from `createRateLimit` (dead code;
  the DB path is selected by `DATABASE_URL` presence) and its one vestigial
  caller flag.
- `z-ai.svg`: dropped the deprecated Illustrator `enable-background` style
  attribute (flagged as an error by Biome's `noUnknownProperty`).

### Changed

- **Gateway imports `@autonomia/core` through the workspace package boundary.**
  All 19 gateway source/script/test files previously reached into
  `packages/core/src/*` via four-level relative paths; they now import
  subpaths (`@autonomia/core/billing`, `@autonomia/core/pricing`, …) declared in a
  new `exports` map in `packages/core/package.json`, with `@autonomia/core`
  added to the gateway's dependencies. The core boundary is now enforced by
  module resolution instead of convention. Behavior is unchanged; both the
  Node server and the Workers bundle resolve identically.
- **Removed the `POSTGRES_DB_URL` vestige.** Store-cache key helpers
  (`aiBilling`, `aiLimits`, `aiProviderAttempts`, `aiProviderPool`,
  `aiSchema`, `aiUsage`, `rateLimit`) accepted a `POSTGRES_DB_URL` alias
  left over from the PostgreSQL era; they now key off `DATABASE_URL` alone,
  and the stale "PostgreSQL fixed-window" comments in `rateLimit.ts` now
  describe the actual SQLite behavior.
- **Model catalog reorganized to the eight-family sample library (pricing
  revision `2026-09-14.1`).** The console catalog and gateway pricing now
  expose 19 current-generation models across GPT, Claude, Gemini, Grok,
  DeepSeek, Kimi, GLM and Qwen: GPT-6 Astra / GPT-5.2 / GPT-5.2 Codex,
  Claude Opus 4.8 / Sonnet 5 / Haiku 4.5, Gemini 3.5 Pro / 3.8 Flash /
  3.5 Flash-Lite, Grok 4.6 / 4.1 Fast, DeepSeek V4 Pro / V4.1 Flash,
  Kimi K3, GLM-5.3 / 5.3 Flash, Qwen 3.8 Max / Flash / 27B. The retired
  2025-era entries (Llama, Gemma, GPT-OSS, Mistral, Sonar, Command,
  MiniMax, Gemini 2.5, Grok 4.x, DeepSeek V3.2, Kimi K2, GLM-5.2) were
  removed from the catalogs and their tests/fixtures updated to match.
- **Official brand icons shipped locally.** `apps/console/public/brand/
  autonomia/providers/` now bundles each provider's official mark (downloaded
  from official sites / Wikimedia Commons: OpenAI blossom, Claude starburst,
  Gemini sparkle, xAI, DeepSeek whale, Kimi K, Z.ai, Qwen, Cloudflare), the
  manifest points `display_asset_url` at the local files instead of showing
  letter badges, and unused provider placeholder SVGs were removed. See
  `docs/BRAND_ASSETS.md` for sources and trademark attribution.

### Added

- **Cloudflare Workers deployment (Topology B).** The gateway now runs on
  Cloudflare Workers with the entire Hono app + SQLite inside a single
  SQLite-backed Durable Object (`apps/gateway/src/worker.ts`,
  `src/worker/gatewayDo.ts`, `src/worker/doDb.ts`, `wrangler.jsonc`); the
  Node self-host server (Topology A) is unchanged and remains the reference.
  - DB access is behind a swappable adapter registry (`src/utils/db.ts`):
    Node keeps `node:sqlite` (`db.node.ts`); the DO uses `ctx.storage.sql`
    with `ctx.storage.transaction()` for multi-statement atomicity
    (equivalent semantics to `BEGIN IMMEDIATE` + queued queries). The
    single-writer invariant is preserved by the singleton DO instance
    (`idFromName`); do not shard it.
  - Schema migrations + admin seed run inside the DO before the first
    request, sharing `src/utils/bootstrap.ts` with the Node migrate script;
    the maintenance loop is shared (`src/utils/maintenance.ts`) and driven
    by a `*/30 * * * *` cron trigger on Workers.
  - Console deploys to Cloudflare Pages (SPA `_redirects` added).
  - Fixed in passing: `upsertAdminUser` issued an UPDATE with two
    placeholders but one binding (hit when re-running migrate against an
    existing admin).

### Changed (breaking)

- **Database engine switched from PostgreSQL to SQLite.** The gateway now runs
  as a plain Node server (Node >= 22.18, built-in `node:sqlite`) via
  `@hono/node-server`; no Docker/PostgreSQL/Cloudflare account required.
  - Billing, API-limit, provider-pool and attempt logic rewritten from
    single-statement data-modifying CTEs to explicit transactions
    (`BEGIN IMMEDIATE` ... `COMMIT`) with identical semantics.
  - Timestamps stored as UTC ISO-8601 TEXT (millisecond precision); booleans
    as 1/0; JSON columns as TEXT.
  - Schema migration history reset for the SQLite engine (v1 canonical schema,
    v2 IP rate-limit windows).
  - `docker-compose.yml` and the Cloudflare Worker entrypoint (`index.ts`,
    `wrangler.toml`) removed; new Node entrypoint `apps/gateway/src/nodeServer.ts`.
  - `AUTONOMIA_DB_PATH` replaces `DATABASE_URL`/`POSTGRES_DB_URL`.
- Core behavioral tests upgraded from fake query mocks to a real in-memory
  SQLite database (`packages/core/tests/sqliteTestDb.ts`).

### Added

- Gateway-layer test suite (auth session, CSRF double-submit, fail-closed gate,
  input validation, rate-limit fallback paths) running under `node --test`.
- Distributed rate limiting for auth and key-management endpoints: fixed-window
  counters stored in PostgreSQL (`autonomia_ip_rate_limit_windows`), effective across
  Worker isolates, with an in-isolate memory limiter as degraded fallback.
- Biome lint/format toolchain (`npm run lint`), enforced in CI.
- `npm audit` dependency check in CI; Dependabot for npm actions/updates.

- Schema migration v7 (`autonomia_ip_rate_limit_windows`): the IP rate-limit table
  is created through the versioned migration instead of ad-hoc DDL, per the
  "schema only moves forward" rule in CONTRIBUTING.md.

### Changed

- README rate-limit documentation now matches the actual enforcement semantics.
- Console a11y findings tracked as lint warnings (10 known, see `biome.json`).

### Security

- **The Node gateway now binds to loopback by default.** `nodeServer.ts`
  previously accepted connections on every interface (`0.0.0.0`), silently
  exposing a freshly started self-hosted deployment to the whole network —
  including the unauthenticated `/healthz`, CORS preflight handling and the
  auth endpoints — before any firewall or reverse proxy had been configured.
  The server now binds to `127.0.0.1` unless `AUTONOMIA_HOST` (or `HOST`) is
  set explicitly; containerized or proxied deployments that need external
  reachability set `AUTONOMIA_HOST=0.0.0.0` themselves and own access control
  in front of the process. The `autonomia_gateway_listening` log line now also
  records the bound address so operators can verify it.
- **Signup no longer doubles as an account-enumeration oracle.**
  `POST /api/auth/register` used to answer a duplicate email with
  `409 email_taken` and short-circuited before the password hash, so an
  unauthenticated attacker could both read existence straight from the
  response and infer it from the missing PBKDF2 cost. Registration now (1)
  always hashes the password before touching the database, equalizing
  response timing with the login endpoint's dummy-hash technique, and
  (2) answers duplicate emails with an indistinct `202 {"ok": true}` accepted
  response — no session cookie, no user object, no `email_taken` code — with
  the duplicate concealed behind a `autonomia_signup_duplicate_concealed` warn
  log for operator visibility. Console registration handles the
  session-less 202 by guiding the user to the login form. Private,
  internal-only deployments can restore the explicit `409 email_taken`
  contract with `AUTONOMIA_SIGNUP_ANTI_ENUMERATION=false`; public deployments
  should additionally consider `AUTONOMIA_DISABLE_REGISTRATION=true`.
- **Dev dependency audit is clean again.** `vitest` is bumped from
  `^3.2.4` to `^4.1.11` in `apps/console`, clearing the moderate-severity
  path traversal in `@vitest/mocker` (GHSA-82fw-gwwq-j7x9, `npm audit`
  2 moderate → 0). The advisory is dev-only (test-time mock resolution), but
  the fix keeps `npm audit` a usable CI gate.

### Security

- **Pre-auth endpoints now block cross-site login CSRF with an Origin check.**
  The CSRF double-submit cookie only protects requests that already carry a
  `csrf_token` cookie, and `SameSite=Lax` cannot mitigate login CSRF: the
  session cookie is set by the *response*, so a hidden cross-site form
  posting the attacker's own credentials silently logs the victim's browser
  into the attacker's account (enabling after-the-fact monitoring of the
  victim's console activity). `POST /api/auth/login`, `/register` and
  `/logout` now reject any request whose `Origin` (or `Referer` origin) is
  neither same-origin nor in the CORS allowlist — browsers always attach
  `Origin` to cross-site POSTs, so the vector dies at the header layer,
  before any body parsing. Requests without `Origin`/`Referer` (curl, SDKs)
  pass through unaffected: CSRF is a browser-only threat model. The check
  reuses `isCredentialedOriginAllowed`, so "origins allowed to make
  credentialed cross-origin requests" and "origins allowed to submit login
  forms" remain a single list and cannot drift. Same-origin detection
  rebuilds the deployment's own origin from `x-forwarded-proto` /
  `x-forwarded-host` when `AUTONOMIA_TRUST_PROXY=true` — behind a
  TLS-terminating reverse proxy the socket URL stays `http://` while the
  browser's Origin is `https://`, so without the forwarded headers a
  same-origin console deployment that never listed its public origin would
  be locked out; without the opt-in the forgeable headers stay untrusted.
  Rejections are visible as `autonomia_auth_origin_rejected` warn logs and
  still consume the auth rate-limit budget.
- **Fresh and duplicate signups are now truly indistinguishable in
  anti-enumeration mode.** The concealed-signup feature answered a duplicate
  email with `202 {"ok":true}` — but a *fresh* email still got `201 {user}`
  plus a session cookie, so the status code alone was a complete
  account-enumeration oracle, defeating the concealment the README already
  promises ("不可區分" / indistinguishable). In
  `AUTONOMIA_SIGNUP_ANTI_ENUMERATION` mode (the default), both paths now
  return the byte-identical `202` accepted response: no user object, no
  session cookie, same PBKDF2-equalized timing. Fresh signups no longer
  auto-login; the console registration form already guides users to the
  login flow (the session-less 202 path was built for it), and the account
  is immediately usable with the registered credentials. The explicit
  opt-out contract for internal-only deployments is unchanged:
  `AUTONOMIA_SIGNUP_ANTI_ENUMERATION=false` still returns `201` + auto-login
  for fresh signups and `409 email_taken` for duplicates. The deployment
  smoke test in `docs/DEPLOYMENT.md` now probes for the identical-202
  property instead of the old 201-then-202 distinction.
- **Usernames now reject control and invisible characters.** Registration
  only checked username length (2-40), so interior newlines, zero-width
  spaces, bidi override controls and BOM were accepted. Console output is
  escaped, so this was never an XSS vector, but the characters still
  pollute structured logs and list UI rendering, and zero-width/bidi
  characters enable username spoofing (inserting a zero-width space or RLO
  override to impersonate another user's display name). A character
  denylist (C0/C1 controls, DEL, soft hyphen, line/paragraph separators,
  zero-width and bidi controls including ALM, the Mongolian vowel
  separator, the invisible-operator/deprecated-control range U+2060-U+206F,
  and BOM) now rejects such usernames with the existing `400
  invalid_username` before the database is touched. All other visible
  characters remain allowed — CJK and single-codepoint emoji included;
  ZWJ compound emoji (family, professions, flag-with-symbol sequences) are
  intentionally excluded along with the other invisible joiners, since
  ZWJ is itself a spoofing vector.

### Ecosystem

First-release remediation of the 2026-10-15 ecosystem audit
("supply & distribution" / "community visibility" / "integration & docs"
tracked as ECO-SUPPLY / ECO-COMM / ECO-INTEG; the runbook-level tracking
conventions and the two platform settings that cannot be committed as files
are in `docs/RELEASING.md`).

- **Publish `@autonomia/core` to npm (ECO-SUPPLY-1).** The portable core was
  previously unpublished — the README's "portable library" claim was
  unverifiable by dependency management. The in-repo manifest stays
  `private: true` (an accidental `npm publish` in `packages/core` is refused
  by npm itself), and the publishable artifact is assembled by
  `packages/core/scripts/stage-publish.mjs`: it rebuilds `dist/`, derives
  the `exports`→dist manifest mechanically from the src map (no duplicated
  table to drift), strips `scripts`/`devDependencies` (an artifact never
  runs lifecycle code), and verifies every exports target on disk plus
  smoke-imports all 16 modules from the stage directory. `dist/` itself is
  produced by `scripts/build-dist.mjs` using `amaro` (`strip-only`) — the
  same erasable-syntax type-stripping transform Node applies when the repo
  runs its TypeScript sources directly, so published behavior is
  byte-identical to development behavior — plus `tsc --emitDeclarationOnly`
  for `.d.ts`. npm 11's deprecated `publishConfig.exports` override was
  evaluated and rejected: it silently fails to apply. CI now pins the whole
  pipeline with a dry-run "publish artifact sanity" step (grep the staged
  tarball for `dist/billing.js`, assert no `src/billing.ts`).
- **Docker distribution (ECO-SUPPLY-2).** Multi-stage `Dockerfile` with two
  runnable targets: `gateway` (node:22-slim, production dependency tree via
  `npm ci --omit=dev --ignore-scripts`, unprivileged `node` user, SQLite on
  the `/data` volume, `AUTONOMIA_HOST=0.0.0.0`, `/healthz` healthcheck,
  TypeScript sources executed directly — same runtime mode as the bare-metal
  topology) and `console` (nginx:1.27-alpine serving the Vite build with
  same-origin `/api`, hashed-asset immutable caching, SPA fallback).
  `docker-compose.yml` wires both with a named data volume and
  `AUTONOMIA_TRUST_PROXY=true`; `deploy/nginx-console.conf` implements the
  README's identity-header contract (overwrites `cf-connecting-ip` from the
  socket, appends `X-Forwarded-For`) and SSE-safe proxying (buffering off,
  3600s read timeout). Documented as Topology D in `docs/DEPLOYMENT.md`
  (first deploy, upgrade/rollback, volume backup, PostgreSQL variant,
  GHCR images); `.dockerignore` keeps secrets, databases and local state out
  of image contexts; Dependabot now tracks the docker ecosystem alongside
  npm and actions.
- **Tag-driven release automation (ECO-SUPPLY-3).** `.github/workflows/
  release.yml`: pushing an annotated `v*` tag runs the full CI gauntlet,
  hard-fails if any of the four workspace manifests diverges from the tag
  (`guard-version-alignment`), stages + publishes `@autonomia/core` to npm
  (`NPM_TOKEN`), builds and pushes both Docker targets to GHCR (lowercased
  repository path, `gateway`/`console` image names, version + `latest`
  tags), and opens the GitHub Release with generated notes — including a
  registry availability probe. `docs/RELEASING.md` is the operator runbook:
  version-alignment pre-flight, CHANGELOG cut, the one-time platform
  settings (repo topics list, Discussions enablement — both web-UI-only),
  the `NPM_TOKEN` creation recipe, post-release verification, and the
  2–4-week ecosystem metrics review (stars / external forks / external
  PRs, `@autonomia/core` weekly downloads, external mentions).
- **Version anchors (ECO-SUPPLY-4).** Release-ready state: the CHANGELOG's
  accumulated `[Unreleased]` history is cut into a dated `[0.1.0]` section,
  and all four workspace manifests align at `0.1.0`. Cutting the annotated
  `v0.1.0` git tag (per `docs/RELEASING.md`) publishes npm + GHCR and
  activates the compare/release links recorded at the bottom of this file;
  until that tag is pushed, those links are placeholders. Future releases
  follow `docs/RELEASING.md`.
- **Community facilities (ECO-COMM-1..5).** `CODEOWNERS` now names the real
  maintainer accounts (the org and the release runner) instead of the
  unconfigured `@your-handle` template; `CODE_OF_CONDUCT.md` adopts
  Contributor Covenant 2.1 with private reporting through the same channel
  as security reports; `SUPPORT.md` routes questions/bugs/security to the
  right channel; `.github/PULL_REQUEST_TEMPLATE.md` mirrors CONTRIBUTING's
  five rules as a checklist with the audit-ID tracking conventions; repo
  topics and Discussions enablement are specified in `docs/RELEASING.md`
  (web-UI settings, not committable files).
- **Integration & documentation reach (ECO-INTEG-1..4).** `examples/` with
  runnable Node OpenAI SDK (chat, SSE streaming, idempotency 409/replay
  semantics), Python OpenAI SDK and cURL examples, each with a README and
  shared environment conventions; `docs/INTEGRATIONS.md` covers LangChain
  (JS + Python), Vercel AI SDK, OpenWebUI and LobeChat wiring plus the
  three cross-framework semantic differences; `docs/MIGRATION.md` maps
  LiteLLM and one-api concepts (virtual keys/tokens, channels/provider
  pools, budgets/quota, model naming) onto Autonomia with a
  post-migration verification checklist; `README.en.md` provides the full
  English README with bilingual switch links, CI/license/npm badges, and
  the Docker topology. Both READMEs, `CONTRIBUTING.md` and the docs tables
  now reference the new material.

[Unreleased]: https://github.com/PrimordialSpirit-SANS/autonomia/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/PrimordialSpirit-SANS/autonomia/releases/tag/v0.1.0
