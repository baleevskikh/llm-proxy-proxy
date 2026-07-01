function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function intFromEnv(name, defaultValue) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return defaultValue;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Environment variable ${name} must be a non-negative integer, got: ${raw}`);
  }
  return parsed;
}

export function loadConfig() {
  // Base URL of the upstream server this proxy forwards every request to.
  const baseUrl = requireEnv('LLM_PROXY_BASE_URL').replace(/\/+$/, '');

  return {
    baseUrl,
    port: intFromEnv('PORT', 8080),
    // How many additional attempts to make after the first one returns 429.
    maxRetries: intFromEnv('LLM_PROXY_MAX_RETRIES', 3),
    // Delay between retries in milliseconds.
    retryDelayMs: intFromEnv('LLM_PROXY_RETRY_DELAY_MS', 0),
  };
}
