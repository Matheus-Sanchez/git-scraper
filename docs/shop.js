import { family, plain, productLink } from './product.js?v=20261222a';
import { buildOpportunities, median, positiveNumber } from './dashboard-model.js?v=20261222a';

const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const money = price => positiveNumber(price) === null ? '—' : Number(price).toLocaleString('pt-BR', {
  style: 'currency', currency: 'BRL', maximumFractionDigits: Number(price) < 0.1 ? 4 : 2,
});
const unit = product => product.unit_rule ? ' / ' + escape(({ unit: 'un.', gb: 'GB' })[product.unit_rule.basis] || product.unit_rule.basis) : '';
const usable = point => point.status === 'fresh_success' && !point.suspicious && !point.unverified;
const metric = (product, item) => positiveNumber(product.unit_rule ? item?.unit_price : item?.price);
const glyphs = { 'placa mãe': 'placa', 'memória RAM': 'memoria', monitor: 'monitor', teclado: 'teclado',
  notebook: 'notebook', echo: 'echo', headset: 'headset', fralda: 'pack', 'lenços umedecidos': 'pack' };

function sparkline(values) {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const points = values.map((v,i) => [
    (i * 106 / (values.length - 1)).toFixed(1), min === max ? 18 : (31 - 26 * (v - min) / (max - min)).toFixed(1),
  ]);
  return `<svg class="spark" viewBox="-2 0 114 37" role="img" aria-label="Variação entre ${money(min)} e ${money(max)}">
    <polyline points="${points.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
    <circle cx="106" cy="${points.at(-1)[1]}" r="3" fill="currentColor"/></svg>`;
}

function linkTo(url, label) {
  if (!/^https:\/\//i.test(url || '')) return '';
  return `<a class="outlink" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${label} <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 13 13 3M3 3h10v10"/></svg></a>`;
}

function recommendationList(row) {
  const list = row.failure?.similar || row.item?.similar || [];
  if (!list.length || row.product.allow_similar === false) return '';
  return `<details class="similar"><summary>${list.length} ${list.length === 1 ? 'alternativa compatível' : 'alternativas compatíveis'}</summary>
    ${list.slice(0, 3).map(o => `<div>${linkTo(o.url, escape(o.title))}<br>
      ${escape(o.store)} · ${money(metric(row.product, o))}${unit(row.product)}
      ${o.savings > 0 && row.status === 'fresh_success' && !row.item.suspicious && !row.item.unverified
        ? ` · Economize ${money(o.savings)}${unit(row.product)}` : ''}
      <small>Diferenças em relação ao pedido: ${escape(o.differences.join(', '))}</small></div>`).join('')}</details>`;
}

function card(row) {
  const { product, item, values, current, hit, change } = row;
  const kind = glyphs[family(product.name)] || 'package';
  const verified = current !== null;
  const status = row.status === 'pending' ? 'Aguardando primeira coleta'
    : item?.suspicious || item?.unverified ? 'Oferta a conferir'
      : row.status === 'carried_forward' ? 'Preço anterior' : 'Sem oferta atual';
  const delta = !Number.isFinite(change) ? '' : Math.abs(change).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  const badge = hit ? 'Meta atingida' : !verified ? status : !Number.isFinite(change) ? 'Coleta nova'
    : change === 0 ? 'Estável' : (change < 0 ? '↓ ' : '↑ ') + delta;
  const tone = !verified ? 'muted' : hit || change < 0 ? 'down' : change > 0 ? 'up' : '';
  return `<article class="deal ${tone}" data-kind="${kind}">
    <div class="deal-head"><span>${escape(row.category)}</span><span class="change">${badge}</span></div>
    <div class="deal-identity">
      <div><h2>${escape(product.name)}</h2><p>${escape(product.characteristics)}</p></div>
      <svg class="product-art" viewBox="0 0 160 116" aria-hidden="true"><use href="./illustrations.svg#${kind}"/></svg>
    </div>
    <div class="deal-price">
      <div><strong>${verified ? money(current) + unit(product) : '—'}</strong>
        <small>${verified ? escape(row.site) + (product.unit_rule ? ' · Total ' + money(item.price) : '')
          : row.status === 'carried_forward' && !item?.suspicious && !item?.unverified
            ? 'Último preço ' + money(metric(product,item)) + unit(product) + ' · ' + escape(item.carried_forward_from?.run_date || '')
            : 'Sem preço confirmado'}</small>
      </div>${sparkline(values)}
    </div>
    <div class="deal-meta">${product.target_price ? 'Meta ' + money(product.target_price) + unit(product) + ' · ' : ''}${row.baseline
      ? 'Mediana ' + money(row.baseline) + unit(product)
      : values.length ? 'Menor preço ' + money(Math.min(...values)) + unit(product) : 'Histórico insuficiente'}</div>
    <div class="deal-actions">
      <button type="button" data-focus="${escape(product.id)}" aria-label="Detalhes de ${escape(product.name)}">Ver detalhes <span>→</span></button>
      ${verified ? linkTo(item.url, 'Ver oferta') : ''}
    </div>
    ${recommendationList(row)}
  </article>`;
}

export function createShelf({ focus, categoryLabel }) {
  const grid = document.getElementById('offers-grid');
  const filters = document.getElementById('shelves');
  const category = document.getElementById('shelf-category');
  const search = document.getElementById('global-dashboard-search');
  let active = 0;
  let rows = [];
  const groups = [
    ['Todos', () => true],
    ['Com preço', r => r.current !== null],
    ['Em queda', r => r.change < 0],
    ['Meta atingida', r => r.hit],
  ];
  function render() {
    const list = rows.filter(r => (!category.value || category.value === r.category)
      && plain([r.product.name, r.product.characteristics, r.category, r.site, r.item?.title].join(' ')).includes(plain(search.value)));
    filters.innerHTML = groups.map(([label, match], index) => `<button type="button" aria-pressed="${index === active}" data-shelf="${index}">${label} <span>${list.filter(match).length}</span></button>`).join('');
    grid.innerHTML = list.filter(groups[active][1]).map(card).join('') || '<p class="empty-state">Nenhum produto para estes filtros.</p>';
  }
  grid.onclick = e => {
    const button = e.target.closest('[data-focus]');
    if (button) focus(button.dataset.focus);
  };
  filters.onclick = e => {
    const button = e.target.closest('[data-shelf]');
    if (!button) return;
    active = Number(button.dataset.shelf);
    render();
    filters.children[active].focus({ preventScroll: true });
  };
  category.onchange = search.oninput = render;
  return (model, currentRows) => {
    const trends = buildOpportunities(model, { limit: Infinity });
    rows = currentRows.map(row => {
      const product = row.product;
      const points = model.histories.get(product.id).points;
      const values = points.filter(p => Date.parse(points.at(-1).date) - Date.parse(p.date) < 30 * 86400000).filter(usable).map(p => metric(product, p.raw)).filter(Boolean);
      const current = usable({ ...row.item, status: row.status }) ? metric(product, row.item) : null;
      const hit = Boolean(current && product.target_price && current <= product.target_price);
      const trend = trends.find(t => t.product_id === product.id);
      return { ...row, values, category: categoryLabel(product.category), current, hit,
        change: trend?.change_pct, baseline: trend?.baseline };
    }).sort((a,b) => b.hit - a.hit || Boolean(b.current) - Boolean(a.current)
      || (a.change ?? Infinity) - (b.change ?? Infinity) || b.values.length - a.values.length);
    const previous = category.value;
    const names = [...new Set(rows.map(r => r.category))].sort();
    category.innerHTML = '<option value="">Todas as categorias</option>' + names.map(c => `<option>${escape(c)}</option>`).join('');
    category.value = names.includes(previous) ? previous : '';
    render();
  };
}

export function detailPanel(row, points) {
  if (!row) return '';
  const { product, offers } = row;
  const currency = p => money(p) + unit(product);
  const prices = points.filter(usable).map(p => metric(product, p.raw)).filter(Boolean);
  const link = productLink(product.original_url);
  const original = offers.find(o => o.original);
  const exact = offers.filter(o => !o.rejected && !o.suspicious && !o.unverified && metric(product,o))
    .sort((a,b) => metric(product,a) - metric(product,b));
  const byStore = exact.filter((o,i) => exact.findIndex(t => (t.store_id || t.store) === (o.store_id || o.store)) === i);
  return `<h3>${escape(product.name)} <small>${escape(product.characteristics)}</small></h3>
    <div class="price-stats">${prices.length ? `<span>Mínimo <b>${currency(Math.min(...prices))}</b></span>
    <span>Mediana <b>${currency(median(prices))}</b></span><span>Máximo <b>${currency(Math.max(...prices))}</b></span>` : '<span>Sem preços confirmados neste período</span>'}
    ${product.target_price ? `<span>Meta <b>${currency(product.target_price)}</b></span>` : ''}</div>
    <div class="compared">${link ? linkTo(link.url, 'Anúncio original · ' + (original && !original.rejected && !original.suspicious && !original.unverified ? currency(metric(product, original)) : 'sem confirmação')) : ''}
    ${byStore.map(o => linkTo(o.url, escape(o.store) + ' · ' + currency(metric(product, o)))).join('')}</div>
    ${recommendationList(row)}`;
}
