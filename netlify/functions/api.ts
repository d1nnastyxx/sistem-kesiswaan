import type { ApiHandler, ApiRequest, ApiResponse } from '../../types/index.js';
import authHandler from '../../api/auth.js';
import usersHandler from '../../api/users.js';
import attendanceHandler from '../../api/attendance.js';
import violationsHandler from '../../api/violations.js';
import reportsHandler from '../../api/reports.js';
import deviceHandler from '../../api/device.js';
import backupHandler from '../../api/backup.js';
import healthHandler from '../../api/health.js';

const ROUTES: Readonly<Record<string, ApiHandler>> = {
  auth: authHandler,
  users: usersHandler,
  attendance: attendanceHandler,
  violations: violationsHandler,
  reports: reportsHandler,
  device: deviceHandler,
  backup: backupHandler,
  health: healthHandler
};

/**
 * Adapter Netlify Functions v2 (Web Request/Response API) ke 8 API handler existing.
 * Tidak mengubah kontrak endpoint maupun konfigurasi Vercel Serverless.
 */
export default async function netlifyApiAdapter(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const endpoint = url.pathname
    .replace(/^\/\.netlify\/functions\/api\/?/, '')
    .replace(/^\/api\/?/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '');

  const handler = ROUTES[endpoint];
  if (!handler) {
    return new Response(
      JSON.stringify({ ok: false, code: 'NOT_FOUND', error: 'Endpoint not found' }),
      {
        status: 404,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const headersObj: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headersObj[key.toLowerCase()] = value;
  });

  let body: unknown = undefined;
  let rawBodyLength: number | undefined = undefined;
  if (['POST', 'PUT', 'PATCH'].includes(request.method.toUpperCase())) {
    const rawText = await request.text();
    rawBodyLength = Buffer.byteLength(rawText, 'utf8');
    if (rawText) {
      try {
        body = JSON.parse(rawText) as unknown;
      } catch {
        return new Response(
          JSON.stringify({ ok: false, code: 'INVALID_JSON', error: 'Body JSON tidak valid.' }),
          { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
        );
      }
    } else {
      body = {};
    }
  }

  const query: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  const apiReq: ApiRequest = {
    method: request.method,
    url: url.pathname + url.search,
    headers: headersObj,
    query,
    body,
    rawBodyLength,
    socket: { remoteAddress: headersObj['x-nf-client-connection-ip'] || 'unknown' }
  };

  let statusCode = 200;
  let payload: string | Uint8Array = '';
  const responseHeaders = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  });

  const apiRes: ApiResponse = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(obj: unknown) {
      if (!responseHeaders.has('content-type')) {
        responseHeaders.set('content-type', 'application/json; charset=utf-8');
      }
      payload = JSON.stringify(obj);
      return this;
    },
    send(txt: string | Buffer) {
      payload = typeof txt === 'string' ? txt : new Uint8Array(txt);
      return this;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      responseHeaders.set(name, Array.isArray(value) ? value.join(', ') : String(value));
      return this;
    },
    getHeader(name: string) {
      return responseHeaders.get(name) ?? undefined;
    }
  };

  await handler(apiReq, apiRes);
  return new Response(payload, { status: statusCode, headers: responseHeaders });
}
