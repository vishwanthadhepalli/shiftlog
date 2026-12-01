// ShiftLog on Cloudflare Workers.
// Static files in public/ are served by Workers Static Assets (see wrangler.jsonc).
// Everything under /api/ and /healthz goes to one Durable Object, which holds the
// shift log and runs the same API as the Node server (lib/api.js).

import { DurableObject } from 'cloudflare:workers';
import api from './lib/api.js';
import storeCore from './lib/store-core.js';

const MAX_BODY = 12 * 1024 * 1024;

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function readBytes(request) {
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > MAX_BODY) throw new Error('too_large');
  return buf;
}

export class ShiftLogDB extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      let db = await ctx.storage.get('db');
      if (!db) {
        db = storeCore.freshDb();
        await ctx.storage.put('db', db);
      }
      this.store = storeCore.createStore(db, (d) => ctx.storage.put('db', d));
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      const { status, body } = await api.handle({
        method: request.method,
        pathname: url.pathname,
        searchParams: url.searchParams,
        contentType: request.headers.get('content-type'),
        json: async () => {
          const text = new TextDecoder().decode(await readBytes(request));
          return text ? JSON.parse(text) : {};
        },
        bytes: () => readBytes(request),
      }, this.store);
      return json(status, body);
    } catch (err) {
      const status = err.message === 'too_large' ? 413 : err instanceof SyntaxError ? 400 : 500;
      return json(status, { error: err.message });
    }
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/') || pathname === '/healthz') {
      return env.SHIFTLOG_DB.get(env.SHIFTLOG_DB.idFromName('main')).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
