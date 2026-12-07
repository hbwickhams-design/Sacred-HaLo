/**
 * Minimal Netlify Blobs client (no npm dependency).
 *
 * Netlify Functions receive a base64-encoded BLOBS context
 * (NETLIFY_BLOBS_CONTEXT, or event.blobs on older runtimes) holding the site
 * id and an access token. This module talks to the same endpoints the official
 * @netlify/blobs SDK uses, so the site can keep its zero-dependency deploy.
 *
 * Set BLOBS_LOCAL_DIR to store blobs on disk instead — used by the local
 * test server, never in production.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_API = 'https://api.netlify.com';

function context(event) {
  const raw = process.env.NETLIFY_BLOBS_CONTEXT || (event && event.blobs);
  if (!raw) return null;
  try {
    return JSON.parse(Buffer.from(String(raw), 'base64').toString('utf8'));
  } catch (error) {
    return null;
  }
}

function metadataHeader(metadata) {
  if (!metadata) return {};
  return {
    'netlify-blobs-metadata': 'b64;' + Buffer.from(JSON.stringify(metadata)).toString('base64')
  };
}

/* ---------------------------------------------------------------- local disk */
function localPath(storeName, key) {
  const base = process.env.BLOBS_LOCAL_DIR;
  return path.join(base, storeName, encodeURIComponent(key));
}

function createLocalStore(storeName) {
  return {
    async get(key) {
      const file = localPath(storeName, key);
      try {
        const body = await fs.promises.readFile(file);
        const metaFile = file + '.meta';
        let metadata = {};
        try {
          metadata = JSON.parse(await fs.promises.readFile(metaFile, 'utf8'));
        } catch (error) {
          metadata = {};
        }
        return { body, metadata };
      } catch (error) {
        return null;
      }
    },
    async set(key, value, metadata) {
      const file = localPath(storeName, key);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, value);
      if (metadata) await fs.promises.writeFile(file + '.meta', JSON.stringify(metadata));
    },
    async remove(key) {
      const file = localPath(storeName, key);
      await fs.promises.rm(file, { force: true });
      await fs.promises.rm(file + '.meta', { force: true });
    }
  };
}

/* ------------------------------------------------------------- netlify cloud */
function siteId(ctx) {
  return ctx.siteID || process.env.SITE_ID || process.env.NETLIFY_SITE_ID || '';
}

function buildUrl(ctx, storeName, key) {
  const site = siteId(ctx);
  const suffix = '/' + storeName + (key ? '/' + encodeURIComponent(key) : '');
  if (ctx.url) return new URL(String(ctx.url).replace(/\/+$/, '') + '/' + site + suffix);
  const edge = ctx.edgeURL || ctx.uncachedEdgeURL;
  if (edge) return new URL(String(edge).replace(/\/+$/, '') + '/' + site + suffix);
  return new URL('/api/v1/blobs/' + site + suffix, ctx.apiURL || DEFAULT_API);
}

async function cloudRequest(ctx, method, storeName, key, { body, metadata } = {}) {
  if (!ctx || !ctx.token) throw new Error('blobs_unavailable');
  if (!siteId(ctx)) throw new Error('blobs_site_missing');
  const auth = { authorization: 'Bearer ' + ctx.token };
  const url = buildUrl(ctx, storeName, key);

  // The legacy API needs a signed URL for reads and writes; the runtime's own
  // URL (ctx.url) and the edge endpoint take the request directly.
  const direct = Boolean(ctx.url || ctx.edgeURL || ctx.uncachedEdgeURL);
  if (direct || method === 'DELETE' || !key) {
    return fetch(url, { method, headers: { ...auth, ...metadataHeader(metadata) }, body });
  }

  const signed = await fetch(url, {
    method,
    headers: { ...auth, accept: 'application/json;type=signed-url' }
  });
  if (!signed.ok) return signed;
  const { url: signedUrl } = await signed.json();
  const headers = {};
  if (metadata) {
    const value = metadataHeader(metadata)['netlify-blobs-metadata'];
    headers['x-amz-meta-user'] = value;
    headers['netlify-blobs-metadata'] = value;
  }
  return fetch(signedUrl, { method, headers, body });
}

function createCloudStore(ctx, storeName) {
  return {
    async get(key) {
      const response = await cloudRequest(ctx, 'GET', storeName, key);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('blob_get_failed_' + response.status);
      const body = Buffer.from(await response.arrayBuffer());
      let metadata = {};
      const raw = response.headers.get('netlify-blobs-metadata');
      if (raw && raw.startsWith('b64;')) {
        try {
          metadata = JSON.parse(Buffer.from(raw.slice(4), 'base64').toString('utf8'));
        } catch (error) {
          metadata = {};
        }
      }
      return { body, metadata };
    },
    async set(key, value, metadata) {
      const response = await cloudRequest(ctx, 'PUT', storeName, key, { body: value, metadata });
      if (!response.ok) throw new Error('blob_set_failed_' + response.status);
    },
    async remove(key) {
      const response = await cloudRequest(ctx, 'DELETE', storeName, key);
      if (!response.ok && response.status !== 404) throw new Error('blob_delete_failed_' + response.status);
    }
  };
}

function getStore(event, storeName) {
  if (process.env.BLOBS_LOCAL_DIR) return createLocalStore(storeName);
  const ctx = context(event);
  if (!ctx) throw new Error('blobs_unavailable');
  return createCloudStore(ctx, storeName);
}

async function getJSON(event, storeName, key) {
  const entry = await getStore(event, storeName).get(key);
  if (!entry) return null;
  try {
    return JSON.parse(entry.body.toString('utf8'));
  } catch (error) {
    return null;
  }
}

module.exports = { getStore, getJSON, context };
