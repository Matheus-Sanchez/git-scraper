import { canonical, family, identityOf, specifications } from '../../docs/product.js';
import { alternatives, constraints } from './recommendations.js';
import { roundTo2 } from '../utils/price_parse.js';
import { extractOfferAttributes, computeUnitPrice, quantityForUnitRule } from './unit.js';
import {
  includesNormalized,
  normalizeSearchText,
  tokenizeSearchText,
} from './text.js';

const MATCH_THRESHOLD = 0.8;

function positiveFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function requiredTerms(intent) {
  if (Array.isArray(intent?.required_terms)) {
    return intent.required_terms;
  }
  return tokenizeSearchText(intent?.name || '');
}

function excludedTerms(intent) {
  return Array.isArray(intent?.excluded_terms) ? intent.excluded_terms : [];
}

function preferredTerms(intent) {
  return Array.isArray(intent?.preferred_terms) ? intent.preferred_terms : [];
}

function hasAllRequiredTerms(title, terms) {
  return terms.every(term => {
    const needle = canonical(term);
    const text = canonical(title);
    return (' ' + text + ' ').includes(' ' + needle + ' ')
      || (needle === 'b760' && /\bb760[mi]\b/.test(text));
  });
}

function hasExcludedTerms(title, terms) {
  return terms.some((term) => includesNormalized(title, term));
}

function scoreOffer(intent, offer, required) {
  const title = canonical(offer.title);
  const queryTokens = tokenizeSearchText(canonical(`${intent.name || ''} ${intent.characteristics || ''}`));
  if (queryTokens.length === 0 && required.length === 0) return 1;

  const queryHits = queryTokens.filter((token) => title.includes(token)).length;
  const requiredHits = required.filter((term) => hasAllRequiredTerms(title, [term])).length;
  const queryRatio = queryTokens.length > 0 ? queryHits / queryTokens.length : 1;
  const requiredRatio = required.length > 0 ? requiredHits / required.length : 1;

  return roundTo2((requiredRatio * 0.75) + (queryRatio * 0.25));
}

function attributeMatches(actual, expected) {
  if (expected === undefined || expected === null || expected === '') return true;
  if (actual === undefined || actual === null || actual === '') return false;

  if (typeof expected === 'number') {
    const actualNumber = Number(actual);
    return Number.isFinite(actualNumber) && actualNumber === expected;
  }

  if (typeof expected === 'boolean') {
    return Boolean(actual) === expected;
  }

  return normalizeSearchText(actual) === normalizeSearchText(expected);
}

function missingRequiredAttributes(attributes, rules = {}) {
  return Object.entries(rules || {})
    .filter(([key, expected]) => !attributeMatches(attributes?.[key], expected))
    .map(([key]) => key);
}

function preferredAttributeScore(attributes, rules = {}) {
  const entries = Object.entries(rules || {});
  if (entries.length === 0) return 0;
  const matches = entries.filter(([key, expected]) => attributeMatches(attributes?.[key], expected)).length;
  return matches / entries.length;
}

function preferredTermScore(title, terms) {
  if (!terms || terms.length === 0) return 0;
  const hits = terms.filter((term) => hasAllRequiredTerms(title, [term])).length;
  return hits / terms.length;
}

function priorityScore(intent, rawOffer, attributes) {
  const termScore = preferredTermScore(rawOffer?.title, preferredTerms(intent));
  const attrScore = preferredAttributeScore(attributes, intent?.preferred_attributes);
  const hasTerms = preferredTerms(intent).length > 0;
  const hasAttrs = Object.keys(intent?.preferred_attributes || {}).length > 0;

  if (!hasTerms && !hasAttrs) return 0;
  if (hasTerms && hasAttrs) return roundTo2((termScore * 0.5) + (attrScore * 0.5));
  return roundTo2(hasTerms ? termScore : attrScore);
}

export function decorateOfferForIntent(intent, rawOffer, { rank = 0 } = {}) {
  const price = positiveFiniteNumber(rawOffer?.price);
  const title = rawOffer?.title || '';
  const attributes = { ...extractOfferAttributes(title), ...specifications(title) };
  if (rawOffer?.specification) {
    const details = extractOfferAttributes(rawOffer.specification);
    const more = specifications(title + ' ' + rawOffer.specification);
    for (const key of Object.keys(constraints(intent))) {
      if (attributes[key] === undefined && key !== 'is_accessory') {
        attributes[key] = more[key] ?? details[key];
      }
    }
  }
  const kind = family(intent.name);
  if (kind === 'pendrive' && family(title) === kind && !/\b(?:kit|pack|combo)\b/i.test(title)) {
    attributes.package_count ??= 1;
  }
  const unitPrice = computeUnitPrice(price, attributes, intent?.unit_rule);
  const normalizedQuantity = quantityForUnitRule(attributes, intent?.unit_rule);
  const required = requiredTerms(intent);
  const excluded = excludedTerms(intent);
  const matchScore = scoreOffer(intent, rawOffer, required);
  const requiredAttributesMissing = missingRequiredAttributes(attributes, constraints(intent));
  const offerPriorityScore = priorityScore(intent, rawOffer, attributes);
  const rejectedReasons = [];

  if (!rawOffer?.title) rejectedReasons.push('missing_title');
  if (!rawOffer?.url) rejectedReasons.push('missing_url');
  if (['pendrive', 'fralda', 'lenços umedecidos', 'monitor', 'teclado', 'headset', 'microSD'].includes(kind) &&
      (family(title) !== kind || /^(?:capa|suporte|case|adaptador|almofadas?|cabo|pelicula)\b/.test(canonical(title)))) {
    rejectedReasons.push('wrong_type');
  }
  const childDiaper = kind === 'fralda' && !/\b(?:adult[ao]s?|geriatric[ao]s?|senior|pet|cachorro|piscina)\b/
    .test(canonical([intent.name, intent.characteristics].join(' ')));
  const text = canonical(title);
  if (childDiaper && /\b(?:adult[ao]s?|geriatric[ao]s?|senior|pets?|dogs?|caes|cao|cachorr[oa]s?|gatos?|piscina|body|bodies|porta fralda|bolsa|trocador|pano|reutilizavel|ecologica)\b/.test(text)) {
    rejectedReasons.push('wrong_type');
  }
  // Never divide the price of a mixed bundle by the count of just one component.
  if ((childDiaper || kind === 'lenços umedecidos') &&
      (/\bfralda\b/.test(text) && /\b(?:lencos|toalhas)\b/.test(text) ||
       /\+\s*(?:[0-9]+\s+)?(?:creme|pomada|sabonete|shampoo|[óo]leo|lo[cç][aã]o|brinde)\b/i.test(title))) {
    rejectedReasons.push('mixed_bundle');
  }
  if (intent.unit_rule?.basis === 'unit' && (intent.required_attributes?.child || kind === 'lenços umedecidos') && unitPrice === null) {
    rejectedReasons.push('missing_package_count');
  }
  if (kind === 'pendrive' && required.some(term => /^usb [23] \d$/.test(canonical(term)) && !hasAllRequiredTerms(title, [term]))) {
    rejectedReasons.push('usb_version_mismatch');
  }
  const identity = identityOf(intent.name);
  const brand = intent.brand || identity.brand;
  const model = intent.model || identity.model;
  if ((brand && !hasAllRequiredTerms(title, [brand])) ||
      (model && !hasAllRequiredTerms(title, [model])) ||
      (/stinger 2(?! core)/.test(canonical(intent.name)) && /stinger 2 core/.test(canonical(title)))) {
    rejectedReasons.push('different_model');
  }
  if (price === null) rejectedReasons.push('missing_price');
  if (!hasAllRequiredTerms(rawOffer?.title, required)) rejectedReasons.push('missing_required_terms');
  if (requiredAttributesMissing.length > 0) rejectedReasons.push(`missing_required_attributes:${requiredAttributesMissing.join(',')}`);
  if (hasExcludedTerms(rawOffer?.title, excluded)) rejectedReasons.push('excluded_term');
  if (attributes.is_accessory && intent?.required_attributes?.is_accessory === false) {
    rejectedReasons.push('product_type_mismatch:accessory');
  }
  if (matchScore < MATCH_THRESHOLD) rejectedReasons.push('low_match_score');

  return {
    offer_id: rawOffer.offer_id || `${rawOffer.store_id}:${rank || rawOffer.position || 0}`,
    intent_id: intent.id,
    product_id: intent.id,
    store_id: rawOffer.store_id,
    store: rawOffer.store,
    title: rawOffer.title,
    url: rawOffer.url,
    price,
    currency: 'BRL',
    unit_price: unitPrice,
    unit_basis: intent?.unit_rule?.basis || null,
    normalized_quantity: positiveFiniteNumber(normalizedQuantity),
    attributes,
    match_score: matchScore,
    priority_score: offerPriorityScore,
    rank,
    position: rawOffer.position || rank,
    source: rawOffer.source || 'search-result',
    engine_used: rawOffer.engine_used,
    fetched_at: rawOffer.fetched_at,
    classification: rejectedReasons.length ? 'rejected' : 'exact',
    ...(rawOffer.original && { original: true }),
    rejected: rejectedReasons.length > 0,
    rejected_reasons: rejectedReasons,
  };
}

function compareOffers(intent) {
  const hygiene = intent.unit_rule?.basis === 'unit' && ['fralda', 'lenços umedecidos'].includes(family(intent.name));
  // A validated original listing is already identified, even if its title
  // omits descriptive words found on another listing of the same model.
  const identityScore = offer => offer.original && !offer.rejected
    ? 1 : offer.match_score;
  const unitCost = offer => offer.normalized_quantity ? offer.price / offer.normalized_quantity : Infinity;
  return (left, right) => {
    if (left.rejected !== right.rejected) return left.rejected ? 1 : -1;

    if (right.priority_score !== left.priority_score) {
      return right.priority_score - left.priority_score;
    }

    // For compatible packs, "roupinha" instead of "pants" should not outweigh the unit price.
    if (hygiene && !left.rejected && unitCost(left) !== unitCost(right)) {
      return unitCost(left) - unitCost(right);
    }
    if (identityScore(right) !== identityScore(left)) return identityScore(right) - identityScore(left);

    const useUnitPrice = Boolean(intent?.unit_rule);
    if (useUnitPrice) {
      const leftHasUnit = positiveFiniteNumber(left.unit_price) !== null;
      const rightHasUnit = positiveFiniteNumber(right.unit_price) !== null;
      if (leftHasUnit !== rightHasUnit) return leftHasUnit ? -1 : 1;
      if (leftHasUnit && rightHasUnit && left.unit_price !== right.unit_price) {
        return left.unit_price - right.unit_price;
      }
    }

    const leftPrice = positiveFiniteNumber(left.price);
    const rightPrice = positiveFiniteNumber(right.price);
    if (leftPrice !== null && rightPrice !== null && leftPrice !== rightPrice) return leftPrice - rightPrice;
    if (leftPrice !== rightPrice) return leftPrice === null ? 1 : -1;
    return String(left.title || '').localeCompare(String(right.title || ''));
  };
}

export function rankOffersForIntent(intent, rawOffers, { topPerStore = 5 } = {}) {
  const decorated = (rawOffers || [])
    .map((offer, index) => decorateOfferForIntent(intent, offer, { rank: index + 1 }));

  const accepted = decorated
    .filter((offer) => !offer.rejected)
    .sort(compareOffers(intent));

  const similar = alternatives(intent, decorated, accepted[0]);
  const topOffers = [];
  const byStore = new Map();
  for (const offer of decorated.sort(compareOffers(intent))) {
    const bucket = byStore.get(offer.store_id) || [];
    if (bucket.length >= topPerStore) continue;
    bucket.push(offer);
    byStore.set(offer.store_id, bucket);
  }

  for (const bucket of byStore.values()) {
    topOffers.push(...bucket);
  }

  return {
    best: accepted[0] || null,
    similar,
    accepted,
    offers: [...topOffers, ...decorated.filter(o => o.original && !topOffers.includes(o))].sort((left, right) => {
      if (left.store_id !== right.store_id) return String(left.store_id).localeCompare(String(right.store_id));
      return compareOffers(intent)(left, right);
    }),
    rejected_count: decorated.filter((offer) => offer.rejected).length,
    checked_count: decorated.length,
  };
}
