import { productLink } from '../../docs/product.js';
import { getSearchStoreAdapter } from './store_adapters.js';
import { readDetail } from './details.js';
import { searchQueries } from './recommendations.js';
import { decorateOfferForIntent, rankOffersForIntent } from './ranking.js';

// One queue per store. Parallelism across stores is bounded by the product pool.
export function storeQueue() {
  const tails = new Map();
  const stopped = new Map();
  return async (id, task) => {
    const run = (tails.get(id) || Promise.resolve()).then(async () => {
      if (stopped.has(id)) return { offers: [], failure: stopped.get(id), paused: true };
      return task(failure => stopped.set(id, failure));
    });
    tails.set(id, run.then(() => undefined, () => undefined));
    return run;
  };
}

function shouldPause(failure) {
  return [403, 429, 503].includes(failure?.http_status) || failure?.error_code === 'captcha_or_block';
}

export async function collectStore({ intent, storeId, search, context, env, pause, engineName, catalogCache, sleepFn }) {
  const adapter = getSearchStoreAdapter(storeId);
  if (adapter.searchCatalog) {
    const result = await adapter.searchCatalog({
      intent, request: context.request, timeout: env.HTTP_TIMEOUT_MS, engineName, catalogCache, sleepFn,
    });
    if (shouldPause(result.failure)) pause(result.failure);
    return result;
  }
  const seen = new Map();
  let failure;
  let originalStatus;
  let detailCount = 0;
  let searches = 0;
  const original = productLink(intent.original_url);
  const add = offer => {
    const link = productLink(offer.url);
    const key = link ? link.store + ':' + link.id : offer.url;
    const previous = seen.get(key);
    if (previous?.original) {
      if (!previous.price && offer.price) {
        seen.set(key, { ...offer, original: true });
      }
    } else if (!previous?.price) {
      const fromOriginal = original && link?.store === original.store && link.id === original.id;
      seen.set(key, fromOriginal ? { ...offer, original: true } : offer);
    }
  };
  async function detail(link) {
    try {
      const result = await readDetail(context.request, link, Math.min(env.HTTP_TIMEOUT_MS, 8000));
      if (result.error) {
        const error = { store_id: storeId, http_status: result.status, error_code: result.error, error_detail: 'Anúncio indisponível' };
        if (shouldPause(error)) failure = error;
        return result;
      }
      return result;
    } catch { return { error: 'detail_unavailable' }; }
  }

  async function checkOriginal() {
    const key = original.store + ':' + original.id;
    const listing = seen.get(key);
    if (listing && !decorateOfferForIntent(intent, listing).rejected) {
      seen.set(key, { ...listing, original: true });
      originalStatus = 'found';
      return;
    }
    const { product, error } = await detail(original);
    originalStatus = error || (product.price ? 'found' : 'missing_price');
    if (product) {
      seen.set(key, { ...product, original: true, engine_used: engineName, fetched_at: new Date().toISOString() });
    }
  }

  // An accepted Amazon result for the exact ASIN avoids a redundant request.
  // Keep KaBuM's direct page price ahead of its search listing.
  const searchFirst = original?.store === 'amazon' && storeId === 'amazon';
  if (original?.store === storeId && !searchFirst) await checkOriginal();

  for (const query of searchQueries(intent)) {
    if (shouldPause(failure)) break;
    const result = await search(query);
    searches++;
    failure = result.failure;
    if (shouldPause(failure)) break;
    for (const offer of result.offers) add(offer);
    if (searchFirst && searches === 1) await checkOriginal();
    if (failure && failure.error_code !== 'no_search_results') break;
    const candidates = [...seen.values()];
    const ranked = rankOffersForIntent(intent, candidates);
    if (ranked.best) break;
    for (const offer of candidates) {
      if (detailCount >= 2 || !context?.request || shouldPause(failure)) break;
      const link = productLink(offer.url);
      if (!link || link.store !== storeId || offer.original || offer.checked) continue;
      const reasons = decorateOfferForIntent(intent, offer).rejected_reasons;
      if (!reasons.length || !reasons.every(r => r.startsWith('missing_required_attributes') || r === 'missing_price')) continue;
      offer.checked = true;
      detailCount++;
      const { product } = await detail(link);
      if (product) {
        offer.specification = product.title + ' ' + product.specification;
        offer.price ??= product.price;
      }
    }
    if (rankOffersForIntent(intent, candidates).best) break;
  }
  if (shouldPause(failure)) pause(failure);
  return { offers: [...seen.values()], failure: seen.size && failure?.error_code === 'no_search_results' ? null : failure, searches, originalStatus };
}
