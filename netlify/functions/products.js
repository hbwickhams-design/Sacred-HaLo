/** GET /api/products — the public catalogue the shop reads. */

const { readCatalogue } = require('./_catalogue');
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
    return json(200, { products: [], updatedAt: null, storage: 'unavailable' }, { 'Cache-Control': 'no-store' });
  }
};
