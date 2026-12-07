import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { handleSync, type SyncRequestBody } from './sync.ts';
import { searchOpac } from './opac.ts';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(text);
}

async function readBody(req: IncomingMessage, maxBytes = 25 * 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new Error('Request body too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf-8');
}

export interface ServerOptions {
  db: DatabaseSync;
  syncKey?: string; // shared secret; if unset, sync endpoint is open (fine for a trusted LAN)
}

export function createNoolagamServer(options: ServerOptions) {
  const { db, syncKey } = options;

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Noolagam-Key',
        });
        res.end();
        return;
      }

      if (url.pathname === '/health') {
        sendJson(res, 200, { ok: true, time: Date.now() });
        return;
      }

      if (url.pathname === '/api/opac/search' && req.method === 'GET') {
        const q = url.searchParams.get('q') ?? '';
        sendJson(res, 200, { results: searchOpac(db, q) });
        return;
      }

      if (url.pathname === '/api/sync' && req.method === 'POST') {
        if (syncKey && req.headers['x-noolagam-key'] !== syncKey) {
          sendJson(res, 401, { error: 'Invalid or missing sync key.' });
          return;
        }
        const raw = await readBody(req);
        const body = JSON.parse(raw) as SyncRequestBody;
        if (!body.deviceId || typeof body.since !== 'number') {
          sendJson(res, 400, { error: 'Request must include deviceId and since.' });
          return;
        }
        const result = handleSync(db, body);
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: 'Not found.' });
    } catch (err) {
      sendJson(res, 500, { error: (err as Error).message ?? 'Internal error' });
    }
  });
}
