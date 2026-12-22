import { canonical, family, identityOf, packQuantity, pharmacyNames, plain } from '../../docs/product.js';
import { classifyPlaywrightFailure } from '../utils/failure.js';
import { constraints } from './recommendations.js';

// Search a shelf once, then rank its SKUs independently for each requested line.
// The final size and style checks always use the title, never the query or URL.
function shelf(intent) {
  const name = canonical(intent.name);
  if (family(name) === 'lenços umedecidos') {
    const brand = intent.brand || identityOf(name).brand;
    return brand ? 'lencos umedecidos ' + plain(brand) : name;
  }
  const size = constraints(intent).size;
  const terms = name.replace(/\b(?:tamanho|tam|pants|roupinha|g|gg|xg|xxg|p|m|rn)\b/g, ' ').trim();
  return [terms === 'fralda' ? 'fralda infantil' : terms, size].filter(Boolean).join(' ');
}

function makePharmacyAdapter([id, store]) {
  const origin = 'https://www.' + id + '.com.br';
  function buildSearchUrl(query) {
    return origin + '/api/catalog_system/pub/products/search/' + encodeURIComponent(plain(query)) + '?_from=0&_to=24';
  }

  function extractSearchResults(products) {
    if (!Array.isArray(products)) return [];
    const offers = [];
    const seen = new Set();
    for (const product of products) {
      // A link to a multi-variant page cannot identify which pack will be selected.
      if (!Array.isArray(product?.items) || product.items.length !== 1) continue;
      const item = product.items[0];
      if (typeof item?.name !== 'string' || item.name.length > 300) continue;
      const count = packQuantity(item.name);
      if (!Number.isSafeInteger(count) || count <= 0 ||
          canonical(item.name) !== canonical(product.productName) ||
          !/^\d+$/.test(item.itemId) || item.measurementUnit !== 'un' || item.unitMultiplier !== 1) continue;
      if (typeof product.linkText !== 'string' || !/^[a-z0-9_-]+$/i.test(product.linkText) ||
          product.link !== origin + '/' + product.linkText + '/p' || seen.has(product.link)) continue;
      if (!Array.isArray(item.sellers)) continue;
      const seller = item.sellers.find(s => s?.sellerId === '1' && s.sellerDefault === true);
      // VTEX calls this field "commertialOffer". Ignore installment, list and third-party prices.
      const deal = seller?.commertialOffer;
      if (deal?.IsAvailable !== true || !Number.isInteger(deal.AvailableQuantity) || deal.AvailableQuantity <= 0 ||
          !Number.isFinite(deal.Price) || deal.Price <= 0) continue;
      seen.add(product.link);
      offers.push({
        store_id: id, store, offer_id: id + ':' + item.itemId, source: 'vtex-catalog',
        title: item.name.trim(), url: product.link, price: deal.Price, position: offers.length + 1,
      });
    }
    return offers;
  }

  function classifySearchFailure(body, status) {
    if (status === 429) return { error_code: 'rate_limited', error_detail: 'HTTP 429' };
    if (status === 403 || (typeof body === 'string' && /captcha|access denied|challenge-platform|robot check/i.test(body))) {
      return { error_code: 'captcha_or_block', error_detail: 'Acesso ao catálogo bloqueado' };
    }
    if (![200, 206].includes(status)) return { error_code: 'store_http_error', error_detail: 'HTTP ' + status };
    if (!Array.isArray(body)) return { error_code: 'extraction_failed', error_detail: 'Catálogo inválido' };
    return { error_code: 'no_search_results', error_detail: 'Nenhuma oferta direta com estoque confirmado' };
  }

  async function searchCatalog({ intent, request, timeout, engineName, catalogCache, sleepFn }) {
    const url = buildSearchUrl(shelf(intent));
    if (catalogCache.has(url)) return { ...catalogCache.get(url), searches: 0 };
    const metadata = { store_id: id, search_url: url };
    let response;
    try {
      await sleepFn(900);
      response = await request.get(url, { timeout, maxRedirects: 0, headers: { accept: 'application/json' } });
      const status = response.status();
      const text = await response.text();
      let body = text;
      if ([200, 206].includes(status)) {
        try { body = JSON.parse(text); } catch { /* Classify non-JSON responses below. */ }
      }
      const fetchedAt = new Date().toISOString();
      const offers = extractSearchResults(body).map(o => ({ ...o, engine_used: engineName, fetched_at: fetchedAt }));
      const failure = offers.length ? null : { ...classifySearchFailure(body, status), ...metadata, http_status: status };
      const result = { offers, failure, searches: 1 };
      if (Array.isArray(body)) catalogCache.set(url, result);
      return result;
    } catch (error) {
      return { offers: [], searches: 1, failure: classifyPlaywrightFailure(error, { stage: 'navigation', metadata }) };
    } finally {
      await response?.dispose();
    }
  }
  return { id, buildSearchUrl, extractSearchResults, classifySearchFailure, searchCatalog };
}

export const pharmacyAdapters = Object.entries(pharmacyNames).map(makePharmacyAdapter);
