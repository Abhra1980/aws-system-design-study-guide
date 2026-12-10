// Local HTTP server (node:http, no frameworks).
//   npm start            -> http://localhost:3000
//   PORT=8080 npm start  -> another port
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { createApp, MAX_BODY_BYTES } from './app.js';

/** Read the request body, but stop buffering once it exceeds `limit` bytes. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve({ body: size === 0 || tooLarge ? null : Buffer.concat(chunks).toString('utf8'), tooLarge }));
    req.on('error', reject);
  });
}

/** Translate a node:http request into the app's normalised request. */
export function toAppRequest(nodeReq, body, tooLarge) {
  const url = new URL(nodeReq.url || '/', 'http://local.invalid');
  const headers = {};
  for (const [k, v] of Object.entries(nodeReq.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
  return {
    method: nodeReq.method || 'GET',
    path: url.pathname,
    query: url.searchParams,
    headers,
    body,
    bodyTooLarge: tooLarge,
    ip: nodeReq.socket?.remoteAddress,
    baseUrl: headers.host ? `http://${headers.host}` : '',
  };
}

/**
 * Start the server.
 * @param {object} [overrides] config overrides (tests use { storage: 'memory', port: 0 })
 * @param {object} [env]
 */
export async function startServer(overrides = {}, env = process.env) {
  const config = loadConfig(env, overrides);
  const app = await createApp(config);
  const host = overrides.host || env.HOST || '127.0.0.1';

  const server = http.createServer(async (req, res) => {
    try {
      const { body, tooLarge } = await readBody(req, MAX_BODY_BYTES);
      const out = await app.handle(toAppRequest(req, body, tooLarge));
      res.writeHead(out.status, out.headers);
      res.end(req.method === 'HEAD' ? undefined : out.body);
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, host, resolve);
  });

  const { port } = server.address();
  // With PORT=0 (tests) the real port is only known now.
  if (overrides.baseUrl === undefined && env.BASE_URL === undefined) config.baseUrl = `http://localhost:${port}`;

  async function close() {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    await app.close();
  }

  return { server, app, config, port, url: `http://127.0.0.1:${port}`, close };
}

// Run directly: `node src/server.js`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { config, close } = await startServer();
  console.log(
    [
      '',
      '  LinkLite is running',
      `  - Web app:   ${config.baseUrl}/`,
      `  - API:       ${config.baseUrl}/v1/links`,
      `  - Health:    ${config.baseUrl}/healthz`,
      `  - Storage:   ${config.storage}${config.storage === 'file' ? ` (${config.dataDir})` : ''}`,
      '',
    ].join('\n'),
  );
  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n  ${signal} received - flushing click stats and shutting down...`);
    await close();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
