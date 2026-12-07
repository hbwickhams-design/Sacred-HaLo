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

/**
 * Bases to try, most-consistent first.
 *
 * The plain edge endpoint serves cached copies, so a read straight after a
 * write can come back stale — which silently loses edits when the admin does
 * read-modify-write on the whole catalogue. The uncached endpoint is asked
 * first, then the runtime URL, then the cacheable edge, then the REST API.
 * A base that answers 404 is tried again on the next one, so an unavailable
 * endpoint can never look like "no catalogue yet".
 */
function uncachedBase(ctx) {
  return ctx.uncachedEdgeURL || ctx.url_uncached || ctx.uncachedEdgeUrl || ctx.edgeURL_uncached || '';
}

function bases(ctx) {
  const list = [];
  const fresh = uncachedBase(ctx);
  if (fresh) list.push(String(fresh));
  if (ctx.url && String(ctx.url) !== String(fresh)) list.push(String(ctx.url));
  if (ctx.edgeURL && String(ctx.edgeURL) !== String(fresh)) list.push(String(ctx.edgeURL));
  list.push(String(ctx.apiURL || DEFAULT_API).replace(/\/+$/, '') + '/api/v1/blobs');
  return list;
}

function buildUrl(base, site, storeName, key) {
  const suffix = '/' + storeName + (key ? '/' + encodeURIComponent(key) : '');
  return new URL(String(base).replace(/\/+$/, '') + '/' + site + suffix);
}

const RETRYABLE = new Set([404, 401, 403, 405, 408, 429, 500, 502, 503, 504]);

async function cloudRequest(ctx, method, storeName, key, { body, metadata } = {}) {
  if (!ctx || !ctx.token) throw new Error('blobs_unavailable');
  const site = siteId(ctx);
  if (!site) throw new Error('blobs_site_missing');
  const auth = { authorization: 'Bearer ' + ctx.token };
  const lists = bases(ctx);

  let last = null;
  for (const base of lists) {
    const url = buildUrl(base, site, storeName, key);
    let response;
    try {
      if (method === 'DELETE' || !key) {
        response = await fetch(url, { method, headers: { ...auth, ...metadataHeader(metadata) }, body });
      } else {
        response = await fetch(url, {
          method,
          headers: { ...auth, 'cache-control': 'no-cache', ...metadataHeader(metadata) },
          body
        });
        // The REST API hands back a signed URL instead of taking the request.
        if (response.status === 200) {
          const type = response.headers.get('content-type') || '';
          if (type.includes('signed-url')) {
            const { url: signedUrl } = await response.json();
            const headers = {};
            if (metadata) {
              const value = metadataHeader(metadata)['netlify-blobs-metadata'];
              headers['x-amz-meta-user'] = value;
              headers['netlify-blobs-metadata'] = value;
            }
            response = await fetch(signedUrl, { method, headers, body });
          }
        }
      }
    } catch (error) {
      last = error;
      continue;
    }
    if (response.ok) return response;
    last = response;
    if (!RETRYABLE.has(response.status)) return response;
  }
  if (last instanceof Error) throw last;
  return last;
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
