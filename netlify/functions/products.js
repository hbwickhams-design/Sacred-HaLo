/** GET /api/products — the public catalogue the shop reads. */

const { readCatalogue } = require('./_catalogue');
const { context } = require('./_blobs');
const { json } = require('./_auth');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'method_not_allowed' });

  try {
    const { products, updatedAt } = await readCatalogue(event);
    return json(
      200,
      { products, updatedAt },
      { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=120' }
    );
  } catch (error) {
    // No Blobs configured (or a blip): the shop falls back to its built-in data.
    const ctx = context(event) || {};
    return json(200, {
      products: [],
      updatedAt: null,
      storage: 'unavailable',
      detail: String(error.message || error),
      diag: {
        context: Boolean(context(event)),
        siteID: Boolean(ctx.siteID),
        token: Boolean(ctx.token),
        edge: ctx.edgeURL ? String(ctx.edgeURL).slice(0, 60) : null,
        url: ctx.url ? String(ctx.url).slice(0, 90) : null,
        api: ctx.apiURL ? String(ctx.apiURL).slice(0, 60) : null,
        keys: Object.keys(ctx)
      }
    }, { 'Cache-Control': 'no-store' });
  }
};
