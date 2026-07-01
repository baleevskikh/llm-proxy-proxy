import http from 'node:http';
import { loadConfig } from './config.js';
import { createHandler } from './proxy.js';

const config = loadConfig();
const handler = createHandler(config);

const server = http.createServer((req, res) => {
  handler(req, res).catch((err) => {
    console.error(`Unhandled error: ${err.stack || err.message}`);
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'text/plain' });
    }
    res.end('Internal Server Error');
  });
});

server.listen(config.port, () => {
  console.log(`llm-proxy-proxy listening on http://localhost:${config.port}`);
  console.log(`Forwarding to ${config.baseUrl}`);
  console.log(`Retries on 429: ${config.maxRetries} (delay ${config.retryDelayMs}ms)`);
});
