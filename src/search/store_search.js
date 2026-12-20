import { productLink } from '../../docs/product.js';
import { readDetail } from './details.js';
import { searchQueries } from './recommendations.js';
import { decorateOfferForIntent, rankOffersForIntent } from './ranking.js';

// One queue per store. Parallelism across stores is bounded by the product pool.
export function storeQueue() {
  const tails = new Map();
  const stopped = new Map();
  return async (id, task) => {
    const run = (tails.get(id) || Promise.resolve()).then(async () => {
      if (stopped.has(id)) return { offers: [], failure: stopped.get(id) };
      return task(failure => stopped.set(id, failure));
    });
    tails.set(id, run.then(() => undefined, () => undefined));
    return run;
  };
}

function shouldPause(failure) {
  return [403, 429, 503].includes(failure?.http_status) || failure?.error_code === 'captcha_or_block';
}

export async function collectStore({ intent, storeId, search, context, env, pause, engineName }) {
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
      previous.price ??= offer.price;
    } else if (!previous?.price) seen.set(key, offer);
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

  if (original?.store === storeId) {
    const { product, error } = await detail(original);
    originalStatus = error || (product.price ? 'found' : 'missing_price');
    if (product) add({ ...product, original: true, engine_used: engineName, fetched_at: new Date().toISOString() });
  }

  for (const query of searchQueries(intent)) {
    if (shouldPause(failure)) break;
    const result = await search(query);
    searches++;
    failure = result.failure;
    if (failure && failure.error_code !== 'no_search_results') break;
    for (const offer of result.offers) add(offer);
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
