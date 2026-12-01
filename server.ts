import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ApiHandler, ApiRequest, ApiResponse } from './types/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_DIST = path.basename(__dirname) === 'dist';
const ROOT_DIR = IS_DIST ? path.resolve(__dirname, '..') : __dirname;
const CLIENT_DIR = path.join(ROOT_DIR, 'dist', 'client');
const API_DIR = path.join(__dirname, 'api');
const API_EXT = __filename.endsWith('.ts') ? '.ts' : '.js';

function loadEnvFile(): void {
  const candidates = [
    path.join(ROOT_DIR, '.env.local'),
    path.join(ROOT_DIR, '.env'),
    path.resolve('.env.local'),
    path.resolve('.env')
  ];
  const seen = new Set<string>();
  for (const envPath of candidates) {
    if (seen.has(envPath) || !fs.existsSync(envPath)) continue;
    seen.add(envPath);
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const key = m[1]?.trim();
      const val = m[2]?.trim().replace(/^["']|["']$/g, '');
      if (key && val !== undefined && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

loadEnvFile();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

const LEGACY_HTML_ROUTES = new Set([
  '/index.html',
  '/admin.html',
  '/portal.html',
  '/tatib.html',
  '/register.html'
]);

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()'
};

function parseCorsOrigins(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of String(raw ?? '').split(',')) {
    const trimmed = part.trim().replace(/\/+$/, '');
    if (!trimmed || trimmed === '*') continue;
    try {
      const u = new URL(trimmed);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        out.add(u.origin);
      }
    } catch {
      // Abaikan origin tidak valid
    }
  }
  return out;
}

const ALLOWED_CORS_ORIGINS = parseCorsOrigins(process.env.CORS_ORIGINS);

function applyCorsHeaders(req: IncomingMessage, res: ServerResponse): boolean {
  const originHeader = req.headers.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (!origin) return false;
  res.setHeader('Vary', 'Origin');
  if (!ALLOWED_CORS_ORIGINS.has(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, x-auth-token, x-confirm-password, x-device-key'
  );
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}

const PORT = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = Math.floor(Number(process.env.MAX_BODY_MB || 4.5) * 1024 * 1024);
const handlerCache = new Map<string, ApiHandler | null>();

interface PayloadError extends Error {
  code: 'PAYLOAD_TOO_LARGE';
}

function sendJson(res: ServerResponse, status: number, obj: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_BODY_BYTES) {
      const err = new Error('too large') as PayloadError;
      err.code = 'PAYLOAD_TOO_LARGE';
      req.resume();
      reject(err);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (c: Buffer) => {
      if (failed) return;
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        failed = true;
        chunks.length = 0;
        const err = new Error('too large') as PayloadError;
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!failed) {
        failed = true;
        reject(err);
      }
    });
  });
}

async function resolveApiHandler(modName: string): Promise<ApiHandler | null> {
  if (handlerCache.has(modName)) return handlerCache.get(modName) ?? null;
  const filePath = path.join(API_DIR, `${modName}${API_EXT}`);
  if (!fs.existsSync(filePath)) {
    handlerCache.set(modName, null);
    return null;
  }
  const mod = (await import(pathToFileURL(filePath).href)) as { default?: ApiHandler };
  const fn = typeof mod.default === 'function' ? mod.default : null;
  handlerCache.set(modName, fn);
  return fn;
}

function createApiResponseAdapter(res: ServerResponse): ApiResponse {
  const adapter: ApiResponse = {
    get statusCode(): number {
      return res.statusCode;
    },
    set statusCode(code: number) {
      res.statusCode = code;
    },
    get headersSent(): boolean {
      return res.headersSent;
    },
    status(code: number): ApiResponse {
      res.statusCode = code;
      return adapter;
    },
    json(obj: unknown): void {
      if (!res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(obj));
    },
    send(txt: string | Buffer): void {
      res.end(txt);
    },
    setHeader(name: string, value: string | number | readonly string[]): void {
      res.setHeader(name, value);
    },
    getHeader(name: string): string | number | string[] | undefined {
      return res.getHeader(name);
    }
  };
  return adapter;
}

const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);

  let parsed: URL;
  try {
    parsed = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    sendJson(res, 400, { ok: false, code: 'BAD_REQUEST', error: 'URL tidak valid' });
    return;
  }
  const pathname = parsed.pathname;

  // 1. Routing API (/api/*)
  if (pathname.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
    const corsAllowed = applyCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.statusCode = corsAllowed ? 204 : 403;
      res.end();
      return;
    }
    const modName = pathname.replace('/api/', '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!modName || modName.startsWith('_')) {
      sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: 'Endpoint not found' });
      return;
    }

    let handlerFn: ApiHandler | null;
    try {
      handlerFn = await resolveApiHandler(modName);
    } catch (err: unknown) {
      console.error('[HANDLER LOAD ERROR]', err);
      sendJson(res, 500, { ok: false, code: 'INTERNAL_ERROR', error: 'Handler tidak dapat dimuat.' });
      return;
    }
    if (!handlerFn) {
      sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: 'Endpoint not found' });
      return;
    }

    let bodyData: unknown = undefined;
    let rawBodyLength: number | undefined = undefined;
    if (req.method && ['POST', 'PUT', 'PATCH'].includes(req.method)) {
      let raw: Buffer;
      try {
        raw = await readBody(req);
      } catch (err: unknown) {
        const code = err instanceof Error && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'PAYLOAD_TOO_LARGE') {
          res.setHeader('Connection', 'close');
          sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Ukuran payload melebihi batas.' });
          return;
        }
        sendJson(res, 400, { ok: false, code: 'BAD_REQUEST', error: 'Gagal membaca body.' });
        return;
      }
      rawBodyLength = raw.length;
      const text = raw.toString('utf8');
      try {
        bodyData = text ? (JSON.parse(text) as unknown) : {};
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_JSON', error: 'Body JSON tidak valid.' });
        return;
      }
    }

    const apiReq: ApiRequest = {
      method: req.method,
      url: req.url,
      headers: req.headers,
      query: Object.fromEntries(parsed.searchParams.entries()),
      body: bodyData,
      rawBodyLength,
      socket: { remoteAddress: req.socket?.remoteAddress }
    };
    const apiRes = createApiResponseAdapter(res);

    try {
      await handlerFn(apiReq, apiRes);
      return;
    } catch (err: unknown) {
      console.error('[SERVER ERROR]', err);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, code: 'INTERNAL_ERROR', error: 'Terjadi kesalahan internal pada server.' });
        return;
      }
      res.end();
      return;
    }
  }

  // 2. Routing File Statis (dist/client SPA) — anti path traversal
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (
    decodedPath.includes('\0') ||
    decodedPath.includes('\\') ||
    decodedPath.split('/').some(seg => seg === '..')
  ) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const rel = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const staticPath = path.resolve(CLIENT_DIR, rel);

  const serveStaticFile = (fileToServe: string, cacheControl?: string): void => {
    const ext = path.extname(fileToServe).toLowerCase();
    const headers: Record<string, string> = {
      'Content-Type': MIME[ext] || 'application/octet-stream'
    };
    if (cacheControl) headers['Cache-Control'] = cacheControl;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(fileToServe);
    stream.on('error', (err) => {
      console.error('[STATIC STREAM ERROR]', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  };

  if (
    rel &&
    staticPath.startsWith(CLIENT_DIR + path.sep) &&
    fs.existsSync(staticPath) &&
    fs.statSync(staticPath).isFile()
  ) {
    const isHashedAsset = rel.startsWith('assets/');
    const cacheHeader = isHashedAsset
      ? 'public, max-age=31536000, immutable'
      : rel === 'index.html' || rel === 'sw.js'
        ? 'no-cache'
        : undefined;
    serveStaticFile(staticPath, cacheHeader);
    return;
  }

  const hasExtension = path.extname(decodedPath) !== '';
  if (!hasExtension || LEGACY_HTML_ROUTES.has(decodedPath)) {
    const spaIndex = path.join(CLIENT_DIR, 'index.html');
    if (fs.existsSync(spaIndex)) {
      serveStaticFile(spaIndex, 'no-cache');
      return;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

// Timeout proteksi koneksi & slowloris
server.headersTimeout = 15_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;

server.listen(PORT, () => {
  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : PORT;
  console.log(`Server Kesiswaan aktif di http://localhost:${actualPort}`);
});

const shutdown = (): void => {
  server.close(async () => {
    try {
      const dbMod = await import(pathToFileURL(path.join(API_DIR, `_db${API_EXT}`)).href) as {
        closeDataStore?: () => Promise<void>;
      };
      await dbMod.closeDataStore?.();
    } catch {
      // Abaikan jika db belum diinisialisasi
    }
    try {
      const cachePath = path.join(API_DIR, '_cache', `index${API_EXT}`);
      if (fs.existsSync(cachePath)) {
        const cacheMod = await import(pathToFileURL(cachePath).href) as {
          closeCacheStore?: () => Promise<void>;
        };
        await cacheMod.closeCacheStore?.();
      }
    } catch {
      // Abaikan
    }
    process.exit(0);
  });
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
