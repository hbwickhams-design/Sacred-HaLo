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
async function cloudRequest(ctx, method, storeName, key, { body, metadata } = {}) {
  if (!ctx || !ctx.siteID || !ctx.token) throw new Error('blobs_unavailable');

  const suffix = `/${ctx.siteID}/${storeName}${key ? '/' + encodeURIComponent(key) : ''}`;
  const edge = ctx.edgeURL || ctx.uncachedEdgeURL;

  if (edge) {
    const url = new URL(`/${ctx.siteID}/${storeName}${key ? '/' + encodeURIComponent(key) : ''}`, edge);
    return fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${ctx.token}`,
        ...metadataHeader(metadata)
      },
      body
    });
  }

  const apiURL = new URL(`/api/v1/blobs${suffix}`, ctx.apiURL || DEFAULT_API);
  const auth = { authorization: `Bearer ${ctx.token}` };

  // Deletes and store-level calls go straight to the API.
  if (method === 'DELETE' || !key) {
    return fetch(apiURL, { method, headers: auth });
  }

  // Reads and writes hand back a signed URL to use.
  const signed = await fetch(apiURL, {
    method,
    headers: { ...auth, accept: 'application/json;type=signed-url' }
  });
  if (!signed.ok) return signed;
  const { url } = await signed.json();
  return fetch(url, { method, headers: metadataHeader(metadata), body });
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
