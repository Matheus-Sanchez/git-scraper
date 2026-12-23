import { load } from 'cheerio';
import { productLink, storeNames } from '../../docs/product.js';
import { parseBRLValue } from '../utils/price_parse.js';

function structured($) {
  for (const node of $('script[type="application/ld+json"]').toArray()) {
    try {
      const parsed = JSON.parse($(node).text());
      const product = [parsed].flat().flatMap(v => v['@graph'] || v).find(v => v['@type'] === 'Product');
      if (product) return product;
    } catch { /* Some stores include unrelated malformed markup. */ }
  }
  return {};
}

export function parseDetail(html, link) {
  const $ = load(html);
  const product = structured($);
  if (link.store === 'kabum' && product.sku && String(product.sku) !== link.id) return null;
  const offer = [product.offers || {}].flat().find(o =>
    (!o.priceCurrency || o.priceCurrency === 'BRL') && (!o.availability || /InStock$/i.test(o.availability)));
  if (product.offers && !offer) return null;
  const title = String(product.name || $('#productTitle').first().text() || $('h1').first().text() || $('meta[property="og:title"]').attr('content') || '').trim();
  if (!title || /captcha|robot check|acesso negado/i.test(title)) return null;
  const specification = $('#productDetails_techSpec_section_1, #productOverview, #feature-bullets, [data-testid="product-specification"], .ui-vpp-striped-specs')
    .map((_, el) => $(el).text()).get().join(' ').replace(/\s+/g, ' ').slice(0, 1800);
  const price = parseBRLValue(offer?.price || $('meta[property="product:price:amount"],meta[itemprop="price"]').first().attr('content')
    || $('#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen, [data-testid="price-value"], .ui-pdp-price__second-line .andes-money-amount').first().text());
  return {
    title: title.slice(0, 300), price, specification, store_id: link.store, store: storeNames[link.store],
    url: link.url, offer_id: link.store + ':' + link.id, source: 'product-page',
  };
}

// No scripts, subresources or automatic redirects for user-supplied links.
export async function readDetail(request, link, timeout) {
  let current = link;
  for (let hop = 0; hop <= 2; hop++) {
    const response = await request.get(current.url, { maxRedirects: 0, timeout });
    try {
      const status = response.status();
      if (status >= 300 && status < 400) {
        const next = productLink(new URL(response.headers().location, current.url).href);
        if (!next || next.store !== link.store || next.id !== link.id) return { error: 'unsafe_redirect' };
        current = next;
        continue;
      }
      if (status !== 200) return { error: 'detail_http_' + status, status };
      const html = await response.text();
      if (/robot check|validateCaptcha|challenge-platform/i.test(html)) return { error: 'captcha_or_block' };
      const product = parseDetail(html, current);
      return product ? { product } : { error: 'detail_unavailable' };
    } finally {
      await response.dispose();
    }
  }
  return { error: 'redirect_limit' };
}
