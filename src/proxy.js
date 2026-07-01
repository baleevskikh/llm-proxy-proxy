const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads a Node IncomingMessage body into a Buffer.
 * Returns undefined for methods that never carry a body.
 */
function readRequestBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : undefined));
    req.on('error', reject);
  });
}

function buildForwardHeaders(incomingHeaders) {
  const headers = {};
  for (const [key, value] of Object.entries(incomingHeaders)) {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers[key] = value;
    }
  }
  return headers;
}

/**
 * Performs a single upstream request and buffers the full response so it can be
 * safely inspected (for the 429 retry logic) and replayed.
 */
async function forwardOnce({ targetUrl, method, headers, body }) {
  const response = await fetch(targetUrl, {
    method,
    headers,
    body,
    redirect: 'manual',
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, body: buffer };
}

/**
 * Creates the request handler for the proxy server.
 *
 * Behaviour:
 *  - Forwards the full request (method, path, query, headers, body) to config.baseUrl.
 *  - If upstream replies 429, retries up to config.maxRetries additional times.
 *  - If every attempt returns 429, the response is returned to the client with the
 *    status rewritten to 500 (body/headers preserved).
 */
export function createHandler(config, logger = console) {
  return async function handler(req, res) {
    const targetUrl = config.baseUrl + req.url;

    let body;
    try {
      body = await readRequestBody(req);
    } catch (err) {
      logger.error(`Failed to read request body: ${err.message}`);
      res.writeHead(400, { 'content-type': 'text/plain' });
      res.end('Bad Request');
      return;
    }

    const headers = buildForwardHeaders(req.headers);
    const totalAttempts = config.maxRetries + 1;

    let result;
    try {
      for (let attempt = 1; attempt <= totalAttempts; attempt++) {
        result = await forwardOnce({ targetUrl, method: req.method, headers, body });

        if (result.status !== 429) {
          break;
        }

        logger.warn(
          `Upstream returned 429 for ${req.method} ${req.url} (attempt ${attempt}/${totalAttempts})`,
        );

        if (attempt < totalAttempts && config.retryDelayMs > 0) {
          await sleep(config.retryDelayMs);
        }
      }
    } catch (err) {
      logger.error(`Upstream request failed for ${req.method} ${req.url}: ${err.message}`);
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('Bad Gateway');
      return;
    }

    // Every attempt exhausted and still rate limited → rewrite to 500.
    let status = result.status;
    if (status === 429) {
      logger.error(
        `All ${totalAttempts} attempts returned 429 for ${req.method} ${req.url}; responding 500`,
      );
      status = 500;
    }

    const responseHeaders = {};
    result.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        responseHeaders[key] = value;
      }
    });

    res.writeHead(status, responseHeaders);
    res.end(result.body);
  };
}
