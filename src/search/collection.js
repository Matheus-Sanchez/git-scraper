import { family, productLink } from '../../docs/product.js';
import { decorateOfferForIntent, rankOffersForIntent } from './ranking.js';
import { alternatives } from './recommendations.js';

// A KaBuM SKU can appear in several searches at a different price from its
// product page. Resolve that difference before ranking, regardless of pool order.
function kabumId(offer) {
  if (offer.store_id !== 'kabum') return null;
  const link = productLink(offer.url);
  return link?.store === 'kabum' ? link.id : null;
}

export function rankCollection(batches, options) {
  const pages = new Map();
  for (const { rawOffers = [] } of batches) {
    for (const offer of rawOffers) {
      if (offer.source !== 'product-page' || !(offer.price > 0)) continue;
      const id = kabumId(offer);
      if (id && (!pages.has(id) || pages.get(id).fetched_at < offer.fetched_at)) pages.set(id, offer);
    }
  }

  const results = batches.map(batch => {
    if (batch.unhandled) return batch;
    const rawOffers = batch.rawOffers.map(offer => {
      const page = pages.get(kabumId(offer));
      if (!page) return offer;
      return { ...page, original: offer.original, position: offer.position };
    });
    return { ...batch, rawOffers, ranking: rankOffersForIntent(batch.intent, rawOffers, options) };
  });

  // A failed search can still use an exact result from another product in
  // this run as a suggestion. Never import an old price or promote it to a hit.
  const matches = results.map(r => r.ranking?.best).filter(Boolean);
  for (const { intent, ranking, enabledStores } of results) {
    if (!ranking || ranking.best || ranking.similar.length >= 3 || intent.allow_similar === false) continue;
    const kind = family(intent.name);
    const other = matches
      .filter(o => enabledStores.includes(o.store_id) && family(o.title) === kind)
      .map(o => decorateOfferForIntent(intent, { ...o, original: false }));
    ranking.similar = alternatives(intent, [...ranking.similar, ...other], null);
  }
  return results;
}
