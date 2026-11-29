import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ApiHandler, ApiRequest, ApiResponse } from './types/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Mendukung eksekusi baik dari `node dist/server.js` (produksi/VPS/Termux)
// maupun `tsx server.ts` (development), dari working directory mana pun.
const IS_DIST = path.basename(__dirname) === 'dist';
const ROOT_DIR = IS_DIST ? path.resolve(__dirname, '..') : __dirname;
const CLIENT_DIR = path.join(ROOT_DIR, 'dist', 'client');
const API_DIR = path.join(__dirname, 'api');
const API_EXT = __filename.endsWith('.ts') ? '.ts' : '.js';

// Muat .env.local dan .env jika ada (untuk VPS / lokal / Termux tanpa Vercel CLI).
// Variabel yang sudah disetel di environment sistem (Docker/systemd/CI) tidak akan ditimpa.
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

// Header keamanan standar (disamakan dengan vercel.json)
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()'
};

const PORT = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = Math.floor(Number(process.env.MAX_BODY_MB || 4.5) * 1024 * 1024);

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
      reject(err);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('too large') as PayloadError;
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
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
    const modName = pathname.replace('/api/', '').replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(API_DIR, `${modName}${API_EXT}`);
    if (!modName || modName.startsWith('_') || !fs.existsSync(filePath)) {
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
      const mod = (await import(pathToFileURL(filePath).href)) as { default?: ApiHandler };
      if (typeof mod.default !== 'function') {
        sendJson(res, 500, { ok: false, code: 'INTERNAL_ERROR', error: 'Handler tidak valid.' });
        return;
      }
      await mod.default(apiReq, apiRes);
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

  // Tolak segala upaya path traversal secara eksplisit (tidak pernah jatuh ke SPA fallback)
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
    fs.createReadStream(fileToServe).pipe(res);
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

  // SPA fallback hanya untuk route tanpa ekstensi atau route legacy *.html yang dikenal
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

server.listen(PORT, () => {
  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : PORT;
  console.log(`Server Kesiswaan aktif di http://localhost:${actualPort}`);
});

const shutdown = (): void => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
