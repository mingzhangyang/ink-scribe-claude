/** Worker 绑定与环境变量。变量在 wrangler.jsonc 的 vars 中声明，均为字符串；密钥通过 `wrangler secret put` 设置。 */
export interface Env {
  AI: Ai;
  ASSETS?: Fetcher;
  RATE_LIMITER?: RateLimit;
  METRICS?: AnalyticsEngineDataset;
  /** 发布的笔记与 API 密钥。 */
  DB?: D1Database;

  WEEKLY_REPORT_ENABLED?: string;
  WEEKLY_REPORT_FROM?: string;
  WEEKLY_REPORT_TO?: string;
  WEEKLY_REPORT_EMAIL?: SendEmail;

  AI_MODEL?: string;
  AI_DOODLE_MODEL?: string;
  AI_API_STYLE?: string;
  AI_RESPONSE_FORMAT?: string;
  AI_EXTRA_PARAMS?: string;
  AI_TEMPERATURE?: string;
  AI_MAX_OUTPUT_TOKENS?: string;
  AI_TIMEOUT_MS?: string;
  AI_MAX_RETRIES?: string;
  AI_GATEWAY_ID?: string;
  AI_DAILY_LIMIT?: string;
  AI_DAILY_LIMIT_PER_CLIENT?: string;
  AI_MOCK?: string;

  MAX_INPUT_CHARS?: string;
  MAX_BODY_BYTES?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  DOODLE_API_ENABLED?: string;
  DOODLE_CACHE_TTL_SECONDS?: string;
  ALLOWED_ORIGINS?: string;
  PUBLIC_BASE_URL?: string;
  DEFAULT_TIMEZONE?: string;
  API_RATE_LIMIT_PER_MINUTE?: string;
  ANON_PUBLISH_DAILY_LIMIT?: string;
  ANON_PUBLISH_DAILY_LIMIT_PER_CLIENT?: string;

  /** Secret（`wrangler secret put`），用于计算客户端 IP 的 HMAC。 */
  CLIENT_HASH_SECRET?: string;
}
