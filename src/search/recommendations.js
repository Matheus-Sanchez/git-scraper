import { canonical, family, identityOf, specifications } from '../../docs/product.js';
import { buildSearchQuery } from './text.js';

export function constraints(intent) {
  const inferred = specifications(buildSearchQuery(intent));
  // Preserve the distinction between mandatory and preferred attributes in the catalog.
  for (const key of Object.keys(intent.preferred_attributes || {})) delete inferred[key];
  return { ...inferred, ...intent.required_attributes };
}

const minimum = {
  fralda: ['size'],
  teclado: ['layout', 'keyboard_format', 'mechanical'],
  headset: ['platform', 'driver_mm'],
  'memória RAM': ['memory_type', 'capacity_total_gb'],
  pendrive: ['connector'],
  microSD: ['card_type'],
  monitor: ['screen_inches', 'refresh_hz', 'panel', 'resolution'],
  'placa mãe': ['chipset', 'memory_type'],
  notebook: ['cpu_tier', 'storage_gb'],
};

export function canRecommend(intent, offer) {
  const kind = family(buildSearchQuery(intent));
  const checks = minimum[kind];
  if (intent.allow_similar === false || !checks || family(offer.title) !== kind ||
      offer.attributes.is_accessory || (intent.unit_rule && !offer.unit_price)) return false;
  const required = constraints(intent);
  if (kind === 'memória RAM' && !required.capacity_total_gb) {
    required.capacity_total_gb = intent.preferred_attributes?.capacity_total_gb;
  }
  if (!checks.every(key => offer.attributes[key] && String(offer.attributes[key]).toLowerCase() === String(required[key]).toLowerCase())) return false;
  if (kind === 'memória RAM' && !constraints(intent).format && offer.attributes.format) return false;
  if (kind === 'fralda' && /\b(?:geriatrica|adulto|piscina|pet|cachorro)\b/.test(canonical(offer.title))) return false;
  return offer.rejected_reasons.length > 0 && offer.rejected_reasons.every(reason =>
    ['missing_required_terms', 'low_match_score', 'different_model'].includes(reason));
}

export function alternatives(intent, offers, best) {
  const selected = [];
  const seen = new Set();
  const cost = item => intent.unit_rule ? item?.unit_price : item?.price;
  const candidates = offers.filter(o => canRecommend(intent, o))
    .sort((a, b) => b.priority_score - a.priority_score || b.match_score - a.match_score || cost(a) - cost(b));
  for (const offer of candidates) {
    const key = canonical(offer.title);
    if (seen.has(key) || offer.url === best?.url) continue;
    seen.add(key);
    const differences = [...new Set([intent.brand, intent.model, ...intent.required_terms || []]
      .filter(term => term && !key.includes(canonical(term))))];
    selected.push({
      ...offer, classification: 'similar',
      differences: differences.length ? differences : ['Modelo alternativo'],
      ...(cost(best) && { savings: Number((cost(best) - cost(offer)).toFixed(4)) }),
    });
    if (selected.length === 3) break;
  }
  return selected;
}

export function searchQueries(intent) {
  const full = buildSearchQuery(intent);
  const kind = family(full);
  const rules = constraints(intent);
  const parsed = identityOf(full);
  const identity = [intent.brand || parsed.brand, intent.model || parsed.model].filter(Boolean);
  const short = [identity.length ? [kind, ...identity].filter(Boolean).join(' ') : intent.name,
    rules.size, rules.memory_type].filter(Boolean).join(' ');
  const generic = [kind, rules.size, rules.memory_type, rules.connector, rules.layout, rules.platform,
    rules.capacity_total_gb && rules.capacity_total_gb + 'GB', rules.keyboard_format, rules.chipset, rules.cpu_tier,
    rules.driver_mm && rules.driver_mm + 'mm', rules.screen_inches && rules.screen_inches + ' polegadas',
    rules.refresh_hz && rules.refresh_hz + 'Hz', rules.card_type].filter(Boolean).join(' ');
  const queries = [full, short];
  if (kind && minimum[kind] && intent.allow_similar !== false) queries.push(generic);
  return queries.filter((query, index) => query && queries.findIndex(q => canonical(q) === canonical(query)) === index);
}
