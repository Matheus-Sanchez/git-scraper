import { coverageReport } from './coverage.js';
import { createShelf, detailPanel } from './shop.js?v=20261222a';
import { mountEditor } from './editor.js?v=20261222a';
import {
  ALL,
  buildCategoryCounts,
  buildEngineHealth,
  buildFailureBreakdown,
  buildHistoryModel,
  buildHistorySeries,
  buildOpportunities,
  buildRiskRows,
  buildStoreHealth,
  normalizeCategory,
  normalizeText,
  positiveNumber,
  resolveOperationalState,
  selectLatestManifestRun,
  selectRecentRunFiles,
} from './dashboard-model.js?v=20261222a';

const HISTORY_LIMIT = 30;
const period = document.getElementById('period');
const renderShelf = createShelf({ focus: focusProduct, categoryLabel: formatCategoryLabel });
const CATEGORY_LABELS = Object.freeze({
  armazenamento: 'Armazenamento',
  audio: 'Áudio',
  'casa-inteligente': 'Casa inteligente',
  hardware: 'Hardware',
  higiene: 'Higiene',
  mercado: 'Mercado',
  perifericos: 'Periféricos',
});
let resolvedDataRoot = null;

const els = {
  generatedAt: document.getElementById('generated-at'),
  overviewStatus: document.getElementById('overview-status'),
  overallNarrative: document.getElementById('overall-narrative'),
  runHealthStrip: document.getElementById('run-health-strip'),
  storeHealthList: document.getElementById('store-health-list'),
  storeHealthCanvas: document.getElementById('store-health-chart'),
  engineHealthCanvas: document.getElementById('engine-health-chart'),
  failureBreakdownCanvas: document.getElementById('failure-breakdown-chart'),
  pieCanvas: document.getElementById('category-pie-chart'),
  historyCanvas: document.getElementById('history-chart'),
  priceOpportunities: document.getElementById('price-opportunities'),
  riskList: document.getElementById('risk-list'),
  heroMetrics: document.getElementById('hero-metrics'),
  summaryGrid: document.getElementById('summary-grid'),
  focusMetrics: document.getElementById('focus-metrics'),
  tbody: document.getElementById('products-tbody'),
  dashboardSearch: document.getElementById('dashboard-search'),
  globalDashboardSearch: document.getElementById('global-dashboard-search'),
  siteFilter: document.getElementById('site-filter'),
  statusFilter: document.getElementById('status-filter'),
  historyCategoryFilter: document.getElementById('history-category-filter'),
  chartScope: document.getElementById('chart-scope'),
  productSelect: document.getElementById('product-select'),
  productFilterCard: document.getElementById('product-filter-card'),
  hideLegacySeries: document.getElementById('hide-legacy-series'),
  includeSuspiciousSeries: document.getElementById('include-suspicious-series'),
  dashboardResetFilters: document.getElementById('dashboard-reset-filters'),
  activeFilterPills: document.getElementById('active-filter-pills'),
  toolbarInsights: document.getElementById('toolbar-insights'),
  toolbarFooter: document.querySelector('.history-toolbar-footer'),
  detail: document.getElementById('history-detail'),
  runDrilldown: document.getElementById('history-run-drilldown'),
  categoryLegend: document.getElementById('category-legend'),
  historyHoverTooltip: document.getElementById('history-hover-tooltip'),
  tableFilterSummary: document.getElementById('table-filter-summary'),
  zoomIn: document.getElementById('zoom-in'),
  zoomOut: document.getElementById('zoom-out'),
  zoomReset: document.getElementById('zoom-reset'),
  latestJsonLink: document.getElementById('latest-json-link'),
  openModal: document.getElementById('open-add-modal'),
  closeModal: document.getElementById('close-add-modal'),
  modal: document.getElementById('add-modal'),
  addForm: document.getElementById('add-product-form'),
};

const state = {
  latest: null,
  latestSnapshot: null,
  latestRun: null,
  operational: null,
  manifest: null,
  runs: [],
  model: null,
  products: [],
  productsById: new Map(),
  charts: new Map(),
  viewportSize: HISTORY_LIMIT,
  historyCache: new Map(),
  selectedRunDate: '',
  runLoadFailures: [],
  lastFocusedElement: null,
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeSearchText(value) {
  return normalizeText(value);
}

function formatCategoryLabel(value) {
  const category = normalizeCategory(value);
  return CATEGORY_LABELS[category] || category
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatMoney(value) {
  const numeric = positiveNumber(value);
  if (numeric === null) return '-';
  return numeric.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: numeric < 0.1 ? 4 : 2 });
}

function formatDateTime(iso) {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function safeHttpUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
  } catch {
    return '';
  }
}

function addUniquePath(list, value) {
  if (value && !list.includes(value)) list.push(value);
}

function dataRootCandidates() {
  const candidates = [];
  addUniquePath(candidates, './data');
  addUniquePath(candidates, '../data');
  const pathParts = window.location.pathname.split('/').filter(Boolean);
  if (pathParts.length > 0) addUniquePath(candidates, `/${pathParts[0]}/data`);
  addUniquePath(candidates, '/data');
  return candidates;
}

async function detectDataRoot() {
  if (resolvedDataRoot) return resolvedDataRoot;
  for (const candidate of dataRootCandidates()) {
    try {
      const response = await fetch(`${candidate}/products.json`, { cache: 'no-store' });
      if (response.ok) {
        resolvedDataRoot = candidate;
        if (els.latestJsonLink) els.latestJsonLink.href = `${candidate}/latest.json`;
        return candidate;
      }
    } catch {
      // Try next candidate.
    }
  }
  throw new Error('Não foi possível localizar os arquivos de dados.');
}

async function fetchDataJson(path, fallback = null) {
  const dataRoot = await detectDataRoot();
  try {
    const response = await fetch(`${dataRoot}/${path}`, { cache: 'no-store' });
    if (!response.ok) {
      if (fallback !== null) return fallback;
      throw new Error(`${path}: HTTP ${response.status}`);
    }
    return response.json();
  } catch (error) {
    if (fallback !== null) return fallback;
    throw error;
  }
}

function themeValue(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function chartTheme() {
  return {
    text: themeValue('--chart-text', '#f0f6fc'),
    axis: themeValue('--chart-axis', '#8b949e'),
    grid: themeValue('--chart-grid', 'rgba(139, 148, 158, .24)'),
    surface: themeValue('--chart-bg', '#060f16'),
    border: themeValue('--chart-border', '#30363d'),
    tooltip: themeValue('--chart-tooltip', '#21262d'),
    badgeBackground: themeValue('--chart-badge-bg', '#0d1117'),
    canvasBackground: themeValue('--chart-bg', '#060f16'),
    centerText: themeValue('--chart-center', '#c0c7d4'),
    chartAreaBackground: themeValue('--chart-area-bg', '#0b141c'),
    chartAreaBorder: themeValue('--chart-border', '#30363d'),
    emptyText: themeValue('--chart-empty', '#8b949e'),
    hoverLine: themeValue('--chart-hover', '#8b949e'),
    legendText: themeValue('--chart-legend', '#c0c7d4'),
    pointFill: themeValue('--chart-point', '#060f16'),
    accent: themeValue('--accent', '#58a6ff'),
    ok: themeValue('--ok', '#238636'),
    warn: themeValue('--warn', '#9e6a03'),
    danger: themeValue('--danger', '#da3633'),
  };
}

function palette() {
  return Array.from({ length: 9 }, (_, index) => (
    themeValue(`--category-${index + 1}`, ['#58a6ff', '#9e6a03', '#238636', '#afc6ff', '#da3633'][index % 5])
  ));
}

function colorFor(value) {
  const colors = palette();
  let hash = 0;
  for (const character of String(value || '')) hash = ((hash * 31) + character.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length];
}

function chartAvailable() {
  return typeof window.Chart === 'function';
}

function setCanvasState(canvas, kind, message = '') {
  if (!canvas) return;
  const shell = canvas.closest('.chart-shell') || canvas.parentElement;
  let status = shell?.querySelector(':scope > .chart-runtime-state');
  if (!status && shell) {
    status = document.createElement('div');
    status.className = 'chart-runtime-state';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    shell.appendChild(status);
  }
  canvas.hidden = kind !== 'ready';
  canvas.setAttribute('aria-hidden', String(kind !== 'ready'));
  canvas.dataset.chartState = kind;
  if (kind !== 'ready') delete canvas.dataset.dashboardRendered;
  if (status) {
    status.hidden = kind === 'ready';
    status.dataset.state = kind;
    status.textContent = message;
  }
}

function markCharts(kind, message) {
  [els.storeHealthCanvas, els.engineHealthCanvas, els.failureBreakdownCanvas, els.pieCanvas, els.historyCanvas]
    .forEach((canvas) => setCanvasState(canvas, kind, message));
}

function destroyChart(key) {
  const chart = state.charts.get(key);
  if (chart) {
    if (chart.canvas) delete chart.canvas.__dashboardChart;
    chart.destroy();
  }
  state.charts.delete(key);
}

function createChart(key, canvas, config, emptyMessage = 'Sem dados para este gráfico.') {
  destroyChart(key);
  if (!chartAvailable()) {
    setCanvasState(canvas, 'unavailable', 'O runtime de gráficos não foi carregado. Recarregue a página; se persistir, libere os assets do GitHub Pages no bloqueador de conteúdo.');
    return null;
  }
  const hasData = config.data?.datasets?.some((dataset) => dataset.data?.some((value) => {
    const candidate = typeof value === 'object' ? value?.y : value;
    return candidate !== null && candidate !== undefined && Number.isFinite(Number(candidate));
  }));
  if (!hasData) {
    setCanvasState(canvas, 'empty', emptyMessage);
    return null;
  }
  setCanvasState(canvas, 'ready');
  const chart = new window.Chart(canvas, config);
  state.charts.set(key, chart);
  canvas.__dashboardChart = chart;
  canvas.dataset.dashboardRendered = 'true';
  return chart;
}

function selectedSite() {
  return els.siteFilter?.value || ALL;
}

function selectedStatus() {
  return els.statusFilter?.value || ALL;
}

function selectedCategory() {
  return els.historyCategoryFilter?.value || ALL;
}

function selectedProductId() {
  return els.productSelect?.value || '';
}

function currentScope() {
  return els.chartScope?.value || 'all-products';
}

function currentQuery() {
  return normalizeSearchText(els.dashboardSearch?.value || '');
}

function historyOptions() {
  return {
    scope: currentScope(),
    productId: selectedProductId(),
    query: currentQuery(),
    site: selectedSite(),
    status: selectedStatus(),
    category: selectedCategory(),
    hideLegacy: els.hideLegacySeries?.checked !== false,
    includeSuspicious: Boolean(els.includeSuspiciousSeries?.checked),
  };
}

function currentRows() {
  const results = state.latestRun?.results || [];
  const failures = state.latestRun?.failures || [];
  const offers = state.latestRun?.offers || [];
  return state.products.filter((product) => product.is_active !== false).map((product) => {
    const item = results.find((entry) => entry.product_id === product.id) || null;
    const failure = failures.find((entry) => entry.product_id === product.id) || null;
    const status = item?.observation_status || (failure || state.operational?.is_fatal ? 'hard_failure' : 'pending');
    return {
      product,
      item,
      failure,
      status,
      site: item?.store_label || failure?.store_label || 'Sem loja',
      offers: offers.filter((offer) => offer.product_id === product.id),
    };
  });
}

function rowMatchesFilters(row) {
  const query = currentQuery();
  const haystack = normalizeSearchText([
    row.product.name,
    row.product.characteristics,
    row.product.category,
    row.item?.title,
    row.site,
    row.product.required_terms?.join(' '),
  ].join(' '));
  if (query && !haystack.includes(query)) return false;
  if (selectedSite() !== ALL && row.site !== selectedSite()) return false;
  if (selectedStatus() !== ALL && row.status !== selectedStatus()) return false;
  if (selectedCategory() !== ALL && normalizeCategory(row.product.category) !== selectedCategory()) return false;
  if (currentScope() === 'single-product' || currentScope() === 'comparison-group') {
    if (selectedProductId() && row.product.id !== selectedProductId()) return false;
  }
  return true;
}

function renderFilterOptions() {
  const previousSite = selectedSite();
  const sites = [...new Set(state.runs.flatMap((run) => [
    ...run.results.map((result) => result.store_label),
    ...run.offers.map((offer) => offer.store_label),
  ]).filter(Boolean))].sort();
  if (els.siteFilter) {
    els.siteFilter.innerHTML = [`<option value="${ALL}">Todas</option>`, ...sites.map((site) => (
      `<option value="${escapeHtml(site)}">${escapeHtml(site)}</option>`
    ))].join('');
    els.siteFilter.value = sites.includes(previousSite) ? previousSite : ALL;
  }

  const previousCategory = selectedCategory();
  const categories = [...new Set(state.products.map((product) => normalizeCategory(product.category)))].sort();
  if (els.historyCategoryFilter) {
    els.historyCategoryFilter.innerHTML = [`<option value="${ALL}">Todas</option>`, ...categories.map((category) => (
      `<option value="${escapeHtml(category)}">${escapeHtml(formatCategoryLabel(category))}</option>`
    ))].join('');
    els.historyCategoryFilter.value = categories.includes(previousCategory) ? previousCategory : ALL;
  }

}

function productCandidates() {
  const query = currentQuery();
  return [...state.model.histories.values()].filter((entry) => {
    if (els.hideLegacySeries?.checked !== false && entry.legacy) return false;
    if (selectedCategory() !== ALL && entry.category !== selectedCategory()) return false;
    return !query || normalizeSearchText(`${entry.name} ${entry.category}`).includes(query);
  }).sort((left, right) => left.name.localeCompare(right.name));
}

function renderProductSelect() {
  if (!els.productSelect) return;
  const previous = selectedProductId();
  const candidates = productCandidates();
  els.productSelect.innerHTML = candidates.length
    ? candidates.map((entry) => `<option value="${escapeHtml(entry.product_id)}">${escapeHtml(entry.name)}</option>`).join('')
    : '<option value="">Sem produto no recorte</option>';
  els.productSelect.value = candidates.some((entry) => entry.product_id === previous)
    ? previous
    : (candidates[0]?.product_id || '');
  const usesProduct = ['single-product', 'comparison-group'].includes(currentScope());
  if (els.productFilterCard) els.productFilterCard.hidden = !usesProduct;
  els.productSelect.disabled = !usesProduct || candidates.length === 0;
}

function renderSummary() {
  document.getElementById('daily-coverage').textContent = coverageReport(state.model).label;
  const summary = state.latest?.summary || {};
  const health = buildStoreHealth(state.latestRun, state.products);
  const totals = health.reduce((acc, row) => ({
    fresh: acc.fresh + row.fresh_success,
    carried: acc.carried + row.carried_forward,
    failed: acc.failed + row.hard_failure,
  }), { fresh: 0, carried: 0, failed: 0 });
  const total = totals.fresh + totals.carried + totals.failed;
  const rows = currentRows();
  const excluded = rows.filter((row) => row.item?.suspicious || row.item?.unverified).length;
  const trusted = rows.filter((row) => row.item && !row.item.suspicious && !row.item.unverified).length;
  const rawCoverage = total ? Math.round(((totals.fresh + totals.carried) / total) * 100) : 0;
  const trustedCoverage = rows.length ? Math.round((trusted / rows.length) * 100) : 0;
  const fatal = state.operational?.is_fatal;
  const dataError = state.operational?.status === 'data_error';
  const operationalDetail = state.operational?.operational_error?.error_detail
    || state.operational?.operational_error?.message
    || state.operational?.operational_error?.error_code
    || '';
  if (els.generatedAt) els.generatedAt.textContent = state.latest?.generated_at ? `Execução: ${formatDateTime(state.latest.generated_at)}` : 'Sem execução';
  if (els.overviewStatus) {
    els.overviewStatus.textContent = fatal ? 'Falha fatal' : dataError ? 'Erro de dados' : totals.failed || excluded ? 'Atenção' : totals.carried ? 'Monitorado' : 'Saudável';
    els.overviewStatus.dataset.state = fatal || dataError || totals.failed || excluded ? 'danger' : totals.carried ? 'warn' : 'ok';
  }
  if (els.overallNarrative) {
    const prefix = fatal
      ? `A execução mais recente terminou com falha fatal${operationalDetail ? `: ${operationalDetail}` : '.'} O snapshot anterior permanece somente como histórico; não é apresentado como estado atual. `
      : dataError
        ? 'O manifesto aponta uma execução mais recente, mas seu payload não pôde ser carregado. O histórico disponível foi preservado sem promover um snapshot antigo a estado atual. '
        : '';
    els.overallNarrative.textContent = `${prefix}${totals.fresh} coleta(s) nova(s), ${totals.carried} preço(s) reaproveitado(s), ${totals.failed} falha(s) definitiva(s) e ${excluded} observação(ões) excluída(s) por qualidade. Valores reaproveitados ou não verificados não entram em oportunidades.`;
  }
  const metrics = [
    ['Intenções', fatal || dataError ? total : (summary.total_products ?? total)],
    ['Coletas novas', totals.fresh],
    ['Reaproveitados', totals.carried],
    ['Falhas', totals.failed],
    ['Excluídos da análise', excluded],
    ['Ofertas auditadas', state.latestRun?.offers.length || 0],
    ['Runs carregados', state.runs.length],
  ];
  const html = metrics.map(([label, value]) => `<div class="summary-item"><span class="k">${escapeHtml(label)}</span><span class="v">${escapeHtml(value)}</span></div>`).join('');
  if (els.summaryGrid) els.summaryGrid.innerHTML = html;
  if (els.heroMetrics) {
    els.heroMetrics.innerHTML = [
      ['Estado operacional', fatal ? 'Fatal' : dataError ? 'Erro de dados' : 'Disponível', state.operational?.latest_is_stale ? 'latest.json é anterior ao manifesto' : 'alinhado ao manifesto'],
      ['Cobertura confiável', `${trustedCoverage}%`, `${trusted}/${rows.length} produtos verificados, incluindo histórico`],
      ['Coleta real', totals.fresh, `${totals.carried} reaproveitado(s)`],
      ['Janela', state.model.dates.length, `${state.model.dates[0] || '-'} até ${state.model.dates.at(-1) || '-'}`],
      ['Cobertura bruta', `${rawCoverage}%`, state.runLoadFailures.length ? `${state.runLoadFailures.length} run(s) indisponível(is)` : 'manifesto carregado'],
    ].map(([label, value, note]) => `<article class="hero-metric-card"><span class="metric-label">${escapeHtml(label)}</span><strong class="metric-value">${escapeHtml(value)}</strong><small class="metric-note">${escapeHtml(note)}</small></article>`).join('');
  }
  if (els.runHealthStrip) {
    els.runHealthStrip.innerHTML = [
      ...(fatal || dataError ? [[fatal ? 'Falha fatal' : 'Erro de dados', totals.failed, 'danger']] : []),
      ['Coleta nova', totals.fresh, 'ok'],
      ['Reaproveitado', totals.carried, 'warn'],
      ['Falha definitiva', totals.failed, 'danger'],
      ['Cobertura confiável', `${trustedCoverage}%`, totals.failed || excluded ? 'warn' : 'ok'],
    ].map(([label, value, status]) => `<article class="health-tile" data-state="${status}"><span class="metric-label">${escapeHtml(label)}</span><strong class="metric-value">${escapeHtml(value)}</strong></article>`).join('');
  }
}

function compactChartOptions({ stacked = false, indexAxis = 'x' } = {}) {
  const theme = chartTheme();
  return {
    theme,
    responsive: true,
    maintainAspectRatio: false,
    indexAxis,
    animation: { duration: 220 },
    plugins: {
      legend: { position: 'bottom', labels: { color: theme.axis, boxWidth: 10, boxHeight: 10 } },
      tooltip: { backgroundColor: theme.tooltip, titleColor: theme.text, bodyColor: theme.text },
    },
    scales: {
      x: { stacked, grid: { color: theme.grid }, ticks: { color: theme.axis }, border: { color: theme.border } },
      y: { stacked, grid: { color: theme.grid }, ticks: { color: theme.axis, precision: 0 }, border: { color: theme.border } },
    },
  };
}

function renderDiagnosticCharts() {
  const theme = chartTheme();
  const stores = buildStoreHealth(state.latest, state.products);
  if (els.storeHealthList) {
    els.storeHealthList.innerHTML = stores.map((row) => `<article class="store-health-row"><div class="store-health-topline"><strong>${escapeHtml(row.store)}</strong><span>${row.total} intenção(ões)</span></div><div class="store-health-meta"><span>${row.fresh_success} nova(s)</span><span>${row.carried_forward} reaproveitada(s)</span><span>${row.hard_failure} falha(s)</span></div>
      ${row.paused ? `<small>Fila pausada após bloqueio ou limite da loja. ${row.paused} produtos ficaram sem consulta.</small>` : ''}
      </article>`).join('') || '<div class="empty-state">Sem dados por loja.</div>';
  }
  createChart('store', els.storeHealthCanvas, {
    type: 'bar',
    data: {
      labels: stores.map((row) => row.store),
      datasets: [
        { label: 'Coleta nova', data: stores.map((row) => row.fresh_success), backgroundColor: theme.ok, borderRadius: 5 },
        { label: 'Reaproveitado', data: stores.map((row) => row.carried_forward), backgroundColor: theme.warn, borderRadius: 5 },
        { label: 'Falha definitiva', data: stores.map((row) => row.hard_failure), backgroundColor: theme.danger, borderRadius: 5 },
      ],
    },
    options: compactChartOptions({ stacked: true, indexAxis: 'y' }),
  }, 'Nenhum resultado de loja na última execução.');

  const engines = buildEngineHealth(state.latest);
  createChart('engine', els.engineHealthCanvas, {
    type: 'bar',
    data: {
      labels: engines.map((row) => row.name.replace(/_/g, ' ')),
      datasets: [
        { label: 'Tentativas', data: engines.map((row) => row.attempted), backgroundColor: theme.accent, borderRadius: 5 },
        { label: 'Sucessos', data: engines.map((row) => row.success), backgroundColor: theme.ok, borderRadius: 5 },
        { label: 'Falhas', data: engines.map((row) => row.failed), backgroundColor: theme.danger, borderRadius: 5 },
      ],
    },
    options: compactChartOptions(),
  }, 'A execução não informou métricas por engine.');

  const failures = buildFailureBreakdown(state.latest);
  createChart('failure', els.failureBreakdownCanvas, {
    type: 'doughnut',
    data: {
      labels: failures.map((row) => row.code.replace(/_/g, ' ')),
      datasets: [{ data: failures.map((row) => row.count), backgroundColor: failures.map((row) => colorFor(row.code)), borderColor: theme.surface, borderWidth: 2 }],
    },
    options: { theme, responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { color: theme.axis } } } },
  }, 'Nenhuma falha classificada na última execução.');

  const categories = buildCategoryCounts(state.products);
  createChart('category', els.pieCanvas, {
    type: 'doughnut',
    data: {
      labels: categories.map((row) => formatCategoryLabel(row.category)),
      datasets: [{ data: categories.map((row) => row.count), backgroundColor: categories.map((row) => colorFor(row.category)), borderColor: theme.surface, borderWidth: 2 }],
    },
    options: { theme, responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'right', labels: { color: theme.axis } } } },
  }, 'Nenhum produto ativo no catálogo.');
}

function visibleDates() {
  return state.model.dates.slice(-Math.min(state.viewportSize, state.model.dates.length));
}

function historyDatasets(series, dates) {
  const dateSet = new Set(dates);
  return series.map((entry) => {
    const points = entry.points.filter((point) => dateSet.has(point.date));
    const color = series.length === 1 ? chartTheme().accent : colorFor(entry.id);
    return {
      label: entry.label,
      data: points.map((point) => point.value),
      borderColor: color,
      backgroundColor: color,
      borderWidth: series.length === 1 ? 3 : 2,
      fillOpacity: series.length === 1 ? 0.16 : 0,
      tension: 0,
      spanGaps: false,
      pointRadius(context) {
        const point = points[context.dataIndex];
        if (point?.suspicious || point?.unverified) return 5;
        if (points.length > 60 && point?.status !== 'carried_forward') return 0;
        return point?.status === 'carried_forward' ? 4 : (series.length === 1 ? 3 : 1);
      },
      pointStyle(context) {
        const point = points[context.dataIndex];
        if (point?.suspicious) return 'triangle';
        if (point?.unverified) return 'rectRounded';
        return point?.status === 'carried_forward' ? 'rectRot' : 'circle';
      },
      pointBackgroundColor(context) {
        const point = points[context.dataIndex];
        if (point?.suspicious) return chartTheme().danger;
        if (point?.unverified) return chartTheme().surface;
        return ['carried_forward', 'mixed'].includes(point?.status) ? chartTheme().warn : color;
      },
      pointBorderColor(context) {
        const point = points[context.dataIndex];
        return point?.unverified ? chartTheme().warn : color;
      },
      segment: {
        borderDash(context) {
          const current = points[context.p1DataIndex];
          const previous = points[context.p0DataIndex];
          return ['carried_forward', 'mixed'].includes(current?.status)
            || ['carried_forward', 'mixed'].includes(previous?.status) ? [7, 5] : undefined;
        },
      },
      _series: entry,
      _points: points,
    };
  });
}

function renderHistoryChart() {
  const series = buildHistorySeries(state.model, historyOptions());
  const dates = visibleDates();
  const product = state.productsById.get(selectedProductId());
  const single = currentScope() === 'single-product';
  const focused = single || currentScope() === 'comparison-group';
  const row = focused && currentRows().find(entry => entry.product.id === selectedProductId());
  const details = document.getElementById('product-details');
  const history = state.model.histories.get(selectedProductId());
  details.innerHTML = detailPanel(row, history?.points.filter(p => dates.includes(p.date)));
  if (single && product?.unit_rule) {
    for (const line of series) {
      line.unit = 'BRL/' + product.unit_rule.basis;
      line.points = line.points.map(p => ({ ...p, value: p.value === null ? null : positiveNumber(p.raw?.unit_price) }));
    }
  }
  const datasets = historyDatasets(series, dates);
  const theme = chartTheme();
  const indexed = ['all-products', 'by-category'].includes(currentScope());
  if (focused && product?.target_price && datasets.some(d => d.data.some(v => v !== null))) {
    datasets.push({
      label: 'Meta ' + formatMoney(product.target_price),
      data: dates.map(() => product.target_price), _points: dates.map(date => ({ date, status: 'target' })),
      borderColor: theme.warn, borderWidth: 2, highlightLastPoint: false, segment: { borderDash: () => [5, 5] }, pointRadius: 0,
    });
  }
  createChart('history', els.historyCanvas, {
    type: 'line',
    data: { labels: dates, datasets },
    options: {
      theme,
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
      animation: { duration: 220 },
      plugins: {
        legend: { display: series.length <= 12, position: 'bottom', labels: { color: theme.axis, boxWidth: 10, boxHeight: 10 } },
        tooltip: {
          backgroundColor: theme.tooltip,
          titleColor: theme.text,
          bodyColor: theme.text,
          callbacks: {
            label(context) {
              const point = context.dataset._points?.[context.dataIndex];
              const value = indexed ? `índice ${Number(context.parsed.y).toLocaleString('pt-BR')}` : formatMoney(context.parsed.y);
              if (point?.status === 'target') return context.dataset.label;
              const stale = point?.suspicious
                ? ' · suspeito (auditoria)'
                : point?.unverified
                  ? ' · não verificado (auditoria)'
                  : (point?.status === 'carried_forward' ? ' · reaproveitado' : point?.status === 'mixed' ? ' · inclui reaproveitados' : ' · coleta nova');
              const store = point?.store ? ` · ${point.store}` : '';
              return `${context.dataset.label}: ${value}${store}${stale}`;
            },
            afterLabel(context) {
              const point = context.dataset._points?.[context.dataIndex];
              if (point?.suspicious || point?.unverified) {
                return `Qualidade: ${[
                  ...(point.quality_reasons || []),
                  ...(point.quality_unknown_reasons || []),
                ].join(', ')}`;
              }
              if (indexed && positiveNumber(point?.original_value)) return `Preço: ${formatMoney(point.original_value)}`;
              return point?.source ? `Fonte: ${point.source}` : '';
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: theme.axis, maxTicksLimit: 8 }, border: { color: theme.border } },
        y: {
          beginAtZero: false,
          grid: { color: theme.grid },
          ticks: { color: theme.axis, callback: (value) => indexed ? Number(value).toLocaleString('pt-BR') : formatMoney(value) },
          title: { display: true, color: theme.axis, text: indexed ? 'Índice (base 100)' : (series[0]?.unit || 'BRL') },
          border: { color: theme.border },
        },
      },
      onClick(_event, elements) {
        const hit = elements?.[0];
        if (!hit) return;
        state.selectedRunDate = dates[hit.index] || state.selectedRunDate;
        const selectedSeries = series[hit.datasetIndex];
        if (selectedSeries?.product_id && currentScope() === 'all-products') focusProduct(selectedSeries.product_id);
        else renderRunDrilldown();
      },
    },
  }, 'Sem observações confiáveis para este recorte. Ajuste os filtros ou aguarde uma nova coleta.');
  if (els.historyCanvas) {
    els.historyCanvas.setAttribute('aria-label', `Histórico de preços: ${els.chartScope?.selectedOptions[0]?.textContent || 'recorte atual'}`);
    els.historyCanvas.dataset.visiblePointCount = String(datasets.reduce((count, dataset) => (
      count + dataset.data.filter((value) => value !== null).length
    ), 0));
  }
  renderHistoryDetails(series, dates);
  renderFocusMetrics(series);
  updateZoomButtons();
  return series;
}

function hideHistoryHover() {
  if (els.historyHoverTooltip) els.historyHoverTooltip.hidden = true;
  state.charts.get('history')?.setActiveHover?.(null);
}

function renderHistoryHover(event) {
  const chart = state.charts.get('history');
  if (!chart || !els.historyCanvas || !els.historyHoverTooltip) return;
  const rect = els.historyCanvas.getBoundingClientRect();
  const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  let nearest = null;
  (chart.config?.data?.datasets || []).forEach((dataset, datasetIndex) => {
    const meta = chart.getDatasetMeta?.(datasetIndex);
    (meta?.data || []).forEach((element, dataIndex) => {
      if (!element) return;
      const distance = Math.hypot(element.x - pointer.x, element.y - pointer.y);
      if (!nearest || distance < nearest.distance) {
        nearest = { dataset, datasetIndex, dataIndex, element, distance };
      }
    });
  });
  if (!nearest || nearest.distance > 28) {
    hideHistoryHover();
    return;
  }

  const point = nearest.dataset._points?.[nearest.dataIndex];
  const indexed = ['all-products', 'by-category'].includes(currentScope());
  const displayedValue = nearest.dataset.data[nearest.dataIndex];
  const value = indexed ? `Índice ${Number(displayedValue).toLocaleString('pt-BR')}` : formatMoney(displayedValue);
  const qualityReasons = [
    ...(point?.quality_reasons || []),
    ...(point?.quality_unknown_reasons || []),
  ];
  const status = point?.status === 'target' ? 'Preço desejado' : point?.suspicious
    ? 'Suspeito — somente auditoria'
    : point?.unverified
      ? 'Não verificado — somente auditoria'
      : point?.status === 'carried_forward'
        ? 'Preço reaproveitado'
        : point?.status === 'mixed'
          ? 'Agregado com preços reaproveitados'
          : 'Coleta nova';
  els.historyHoverTooltip.innerHTML = `<strong>${escapeHtml(nearest.dataset.label)}</strong><span>${escapeHtml(point?.date || '')}${point?.store ? ` · ${escapeHtml(point.store)}` : ''}</span><span class="tooltip-price">${escapeHtml(value)}</span><small>${escapeHtml(status)}</small>${indexed && positiveNumber(point?.original_value) ? `<small>Preço original: ${formatMoney(point.original_value)}</small>` : ''}${point?.source ? `<small>Fonte: ${escapeHtml(point.source)}</small>` : ''}${qualityReasons.length ? `<small>Qualidade: ${escapeHtml(qualityReasons.join(', '))}</small>` : ''}`;
  const containerRect = els.historyCanvas.closest('#history-main')?.getBoundingClientRect() || rect;
  els.historyHoverTooltip.style.left = `${event.clientX - containerRect.left}px`;
  els.historyHoverTooltip.style.top = `${event.clientY - containerRect.top}px`;
  els.historyHoverTooltip.hidden = false;
  chart.setActiveHover?.({
    datasetIndex: nearest.datasetIndex,
    x: nearest.element.x,
    y: nearest.element.y,
  });
}

function renderHistoryDetails(series, dates) {
  if (els.detail) {
    const pointCount = series.reduce((count, entry) => count + entry.points.filter((point) => dates.includes(point.date) && point.value !== null).length, 0);
    const unit = ['all-products', 'by-category'].includes(currentScope()) ? 'Índice base 100' : (series[0]?.unit || 'BRL');
    els.detail.innerHTML = `<div class="detail-list"><div class="detail-item"><span>Modo</span><strong>${escapeHtml(els.chartScope?.selectedOptions[0]?.textContent || '')}</strong></div><div class="detail-item"><span>Séries</span><strong>${series.length}</strong></div><div class="detail-item"><span>Pontos válidos</span><strong>${pointCount}</strong></div><div class="detail-item"><span>Escala</span><strong>${escapeHtml(unit)}</strong></div><div class="detail-item"><span>Janela</span><strong>${escapeHtml(dates.length ? `${dates[0]} até ${dates.at(-1)}` : 'sem dados')}</strong></div></div>`;
  }
  if (els.categoryLegend) {
    els.categoryLegend.innerHTML = series.map((entry) => `<span class="category-chip"><span class="category-chip-dot" style="background:${colorFor(entry.id)}"></span>${escapeHtml(entry.label)}</span>`).join('') || '<span class="category-chip">Sem séries</span>';
  }
  if (!state.selectedRunDate || !dates.includes(state.selectedRunDate)) state.selectedRunDate = dates.at(-1) || '';
  renderRunDrilldown();
}

function renderRunDrilldown() {
  if (!els.runDrilldown) return;
  const runs = state.runs.filter((run) => run.run_date === state.selectedRunDate);
  if (!runs.length) {
    els.runDrilldown.innerHTML = '<div class="empty-state">Nenhum run carregado para esta data.</div>';
    return;
  }
  els.runDrilldown.innerHTML = `<div class="run-drilldown-header"><strong>Runs de ${escapeHtml(state.selectedRunDate)}</strong><small>${runs.length} execução(ões)</small></div><div class="run-drilldown-list">${runs.map((run) => {
    const summary = run.summary || {};
    const status = run.manifest_status === 'fatal'
      ? 'fatal'
      : (Number(summary.failure_count || run.failures.length) > 0 ? 'partial' : 'success');
    return `<article class="run-drilldown-item is-${status}"><div class="run-drilldown-topline"><strong>${escapeHtml(formatDateTime(run.generated_at))}</strong><span class="run-status-chip status-${status}">${status}</span></div><div class="run-drilldown-meta"><span>${summary.success_count ?? run.results.length} ok / ${summary.failure_count ?? run.failures.length} falhas</span><span>${escapeHtml(run.run_id)}</span></div></article>`;
  }).join('')}</div>`;
}

function renderInsights() {
  const opportunities = buildOpportunities(state.model).filter(row => row.change_pct < 0);
  if (els.priceOpportunities) {
    els.priceOpportunities.innerHTML = opportunities.map((row) => {
      const unitSuffix = row.metric === 'unit_price' ? ` / ${escapeHtml(row.unit || 'unidade')}` : '';
      const totalNote = row.metric === 'unit_price' ? ` · pacote ${formatMoney(row.total_price)}` : '';
      return `<article class="opportunity-row ${row.change_pct <= 0 ? 'is-good' : 'is-neutral'}"><div><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.store || 'Sem loja')} · referência mediana ${formatMoney(row.baseline)}${unitSuffix} · observação ${escapeHtml(row.date)}</small></div><div class="opportunity-value"><strong>${formatMoney(row.price)}${unitSuffix}</strong><small>${row.change_pct > 0 ? '+' : ''}${row.change_pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% vs histórico${totalNote}</small></div></article>`;
    }).join('') || '<div class="empty-state">Nenhuma queda confirmada em relação à mediana dos 30 dias anteriores.</div>';
  }
  const risks = buildRiskRows(state.model, state.latestRun);
  if (els.riskList) {
    const labels = {
      hard_failure: 'Falha',
      carried_forward: 'Reaproveitado',
      suspicious: 'Suspeito',
      unverified: 'Não verificado',
    };
    els.riskList.innerHTML = risks.map((row) => `<article class="opportunity-row ${['hard_failure', 'suspicious'].includes(row.status) ? 'is-risk' : 'is-warn'}"><div><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.detail)}</small></div><div class="opportunity-value"><strong>${escapeHtml(labels[row.status] || 'Revisar')}</strong></div></article>`).join('') || '<div class="empty-state">Nenhuma falha, reaproveitamento ou risco de qualidade exige revisão.</div>';
  }
}

function renderOfferList(row) {
  if (!row.offers.length) return '';
  const accepted = row.offers.filter((offer) => !offer.rejected && !offer.suspicious && !offer.unverified);
  const rejected = row.offers.filter((offer) => offer.rejected || offer.suspicious || offer.unverified);
  const render = (offer, audit = false) => {
    const url = safeHttpUrl(offer.url);
    const qualityReasons = [
      ...(offer.rejected_reasons || []),
      ...(offer.quality_reasons || []),
      ...(offer.quality_unknown_reasons || []),
    ];
    return `<article class="opportunity-item ${audit ? 'is-audit-rejected' : ''}"><strong>${escapeHtml(offer.store_label)}: ${escapeHtml(offer.title)}</strong><span>${formatMoney(offer.price)}${offer.unit_price ? ` · ${formatMoney(offer.unit_price)} por ${escapeHtml(offer.unit_basis || 'unidade')}` : ''}</span><small>${audit ? `Não usada: ${escapeHtml(qualityReasons.join(', ') || 'falha de qualidade')}` : `score ${escapeHtml(offer.match_score ?? '-')}`}</small>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Abrir oferta</a>` : ''}</article>`;
  };
  return `<details class="offer-details"><summary>${accepted.length} aceita(s) · ${rejected.length} rejeitada(s)</summary><div class="opportunity-list">${accepted.map((offer) => render(offer)).join('')}${rejected.length ? `<details class="offer-audit"><summary>Ver rejeitadas para auditoria</summary>${rejected.map((offer) => render(offer, true)).join('')}</details>` : ''}</div></details>`;
}

function carriedForwardSource(item) {
  const source = item?.carried_forward_from || {};
  const sourceDate = String(source.run_date || source.run_id || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return sourceDate
    ? `última observação de ${sourceDate}`
    : 'observação anterior';
}

function failureReason(failure, fallback = 'Não houve oferta aceita nesta execução.') {
  return String(
    failure?.error_detail
    || failure?.last_error
    || failure?.error_code
    || fallback,
  );
}

function renderTableValue(row) {
  if (!row.item) {
    return '<div class="table-value-stack"><strong>—</strong><small>Sem valor atual publicável</small></div>';
  }
  const itemUrl = safeHttpUrl(row.item.url);
  const value = formatMoney(row.item.price);
  const link = itemUrl
    ? `<a href="${escapeHtml(itemUrl)}" target="_blank" rel="noopener noreferrer"><strong>${value}</strong></a>`
    : `<strong>${value}</strong>`;
  const note = row.status === 'carried_forward'
    ? `Valor histórico reaproveitado · ${carriedForwardSource(row.item)}`
    : 'Preço encontrado na coleta atual';
  return `<div class="table-value-stack">${link}<small>${escapeHtml(note)}</small></div>`;
}

function renderTableOrigin(row) {
  if (row.status === 'pending') return '—';
  if (!row.item) {
    return `<div class="table-value-stack"><strong>Falha de coleta</strong><small>${escapeHtml(failureReason(row.failure))}</small></div>`;
  }
  const sourceLabel = row.status === 'carried_forward'
    ? `Histórico · ${carriedForwardSource(row.item)}`
    : `Coleta atual · ${row.item.store_label || 'Sem loja'}`;
  return `<div class="table-value-stack"><strong>${escapeHtml(row.item.title || row.item.name || 'Oferta sem título')}</strong><small>${escapeHtml(sourceLabel)}</small></div>`;
}

function renderTableStatus(row) {
  if (row.status === 'pending') return 'Aguardando primeira coleta';
  const qualityReasons = [
    ...(row.item?.quality_reasons || []),
    ...(row.item?.quality_unknown_reasons || []),
  ];
  const qualityWarning = row.item?.suspicious || row.item?.unverified
    ? `<small class="quality-warning">Excluído das análises: ${escapeHtml(qualityReasons.join(', ') || 'observação não verificada')}</small>`
    : '';
  if (row.status === 'fresh_success') {
    const partialDetail = row.failure ? ` · ${failureReason(row.failure)}` : '';
    return `<div class="status-stack"><span class="status-pill status-ok">Coleta nova</span><small>${escapeHtml(`Valor da execução atual${partialDetail}`)}</small>${qualityWarning}</div>`;
  }
  if (row.status === 'carried_forward') {
    const carryReason = row.failure
      ? failureReason(row.failure)
      : String(row.item?.carried_forward_reason || '');
    const detail = carryReason
      ? `Tentativa atual falhou: ${carryReason}`
      : `Preço reaproveitado de ${carriedForwardSource(row.item)}`;
    const label = carryReason ? 'Reaproveitado após falha' : 'Valor reaproveitado';
    return `<div class="status-stack"><span class="status-pill status-fallback">${label}</span><small>${escapeHtml(detail)}</small>${qualityWarning}</div>`;
  }
  return `<div class="status-stack"><span class="status-pill status-failed">Falha definitiva</span><small>${escapeHtml(failureReason(row.failure))}</small></div>`;
}

function renderTable() {
  const rows = currentRows().filter(rowMatchesFilters);
  if (els.tableFilterSummary) {
    els.tableFilterSummary.textContent = `${rows.length} produto(s). Selecione uma linha para ver o histórico.`;
  }
  if (!els.tbody) return;
  if (!rows.length) {
    els.tbody.innerHTML = '<tr><td colspan="6">Nenhuma intenção encontrada para o filtro atual.</td></tr>';
    return;
  }
  els.tbody.innerHTML = rows.map((row) => {
    const stateClass = row.status === 'carried_forward'
      ? 'is-carried-forward'
      : (row.status === 'hard_failure' ? 'is-failed' : '');
    return `<tr class="table-product-row ${stateClass}" data-product-id="${escapeHtml(row.product.id)}" tabindex="0" aria-label="Analisar histórico de ${escapeHtml(row.product.name)}"><td class="product-name-cell"><strong>${escapeHtml(row.product.name)}</strong><span class="product-meta">${escapeHtml(row.product.characteristics || '')}</span>${renderOfferList(row)}</td><td>${escapeHtml(row.site)}</td><td>${renderTableValue(row)}</td><td>${renderTableOrigin(row)}</td><td>${row.item?.unit_price ? `<div class="table-value-stack"><strong>${formatMoney(row.item.unit_price)}</strong><small>por ${escapeHtml(row.item.unit_basis || 'unidade')}</small></div>` : '-'}</td><td>${renderTableStatus(row)}</td></tr>`;
  }).join('');
}

function renderFocusMetrics(series) {
  if (!els.focusMetrics) return;
  const rows = currentRows().filter(rowMatchesFilters);
  const fresh = rows.filter((row) => row.status === 'fresh_success').length;
  const carried = rows.filter((row) => row.status === 'carried_forward').length;
  const failed = rows.filter((row) => row.status === 'hard_failure').length;
  const suspicious = rows.filter((row) => row.item?.suspicious || row.item?.unverified).length;
  els.focusMetrics.innerHTML = [
    ['Séries visíveis', series.length, `${visibleDates().length}/${state.model.dates.length} dias`],
    ['Coleta nova', fresh, 'observações da execução atual'],
    ['Reaproveitados', carried, 'identificados por linha tracejada'],
    ['Excluídos', suspicious + failed, `${suspicious} suspeito(s)/não verificado(s), ${failed} falha(s)`],
  ].map(([label, value, note]) => `<article class="focus-card-item"><span class="metric-label">${escapeHtml(label)}</span><strong class="metric-value">${escapeHtml(value)}</strong><small class="metric-note">${escapeHtml(note)}</small></article>`).join('');
}

function renderActiveFilters(series) {
  if (!els.activeFilterPills) return;
  const pills = [];
  if (currentQuery()) pills.push(`Busca: ${els.dashboardSearch.value}`);
  if (selectedSite() !== ALL) pills.push(`Loja: ${selectedSite()}`);
  if (selectedStatus() !== ALL) pills.push(`Status: ${els.statusFilter.selectedOptions[0]?.textContent}`);
  if (selectedCategory() !== ALL) pills.push(`Categoria: ${formatCategoryLabel(selectedCategory())}`);
  if (currentScope() !== 'all-products') pills.push(`Modo: ${els.chartScope.selectedOptions[0]?.textContent}`);
  if (els.hideLegacySeries?.checked === false) pills.push('Legado visível');
  if (els.includeSuspiciousSeries?.checked) pills.push('Suspeitos/não verificados visíveis para auditoria');
  if (els.toolbarFooter) els.toolbarFooter.hidden = !pills.length && !series.length;
  els.activeFilterPills.innerHTML = pills.map((pill) => `<span class="filter-pill">${escapeHtml(pill)}</span>`).join('');
  if (els.toolbarInsights) els.toolbarInsights.innerHTML = `<span class="insight-chip"><strong>${series.length}</strong><small>séries</small></span><span class="insight-chip"><strong>${visibleDates().length}</strong><small>dias visíveis</small></span>`;
}

function windowLength() {
  const days = period.value === 'all' ? Infinity : Number(period.value);
  const dates = state.model?.dates || [];
  return dates.filter(d => (Date.parse(dates.at(-1)) - Date.parse(d)) / 86400000 < days).length;
}

function updateZoomButtons() {
  const total = windowLength();
  if (els.zoomIn) els.zoomIn.disabled = total <= 3 || state.viewportSize <= 3;
  if (els.zoomOut) els.zoomOut.disabled = state.viewportSize >= total;
  if (els.zoomReset) els.zoomReset.disabled = state.viewportSize >= total;
}

function zoomHistory(direction) {
  const total = windowLength();
  if (!total) return;
  state.viewportSize = direction === 'in'
    ? Math.max(3, Math.floor(state.viewportSize * 0.7))
    : Math.min(total, Math.ceil(state.viewportSize * 1.4));
  renderLinkedViews({ filters: false, diagnostics: false });
}

function focusProduct(productId) {
  if (!state.model.histories.has(productId)) return;
  els.dashboardSearch.value = '';
  els.siteFilter.value = ALL;
  els.statusFilter.value = ALL;
  els.chartScope.value = 'single-product';
  if (els.historyCategoryFilter) els.historyCategoryFilter.value = ALL;
  renderProductSelect();
  els.productSelect.value = productId;
  renderLinkedViews({ filters: false, diagnostics: false });
  if (location.hash !== '#history-section') location.hash = 'history-section';
  else window.scrollTo(0, 0);
}

function renderLinkedViews({ filters = false, diagnostics = true } = {}) {
  if (!state.model) return;
  if (filters) renderFilterOptions();
  renderProductSelect();
  renderSummary();
  if (diagnostics) renderDiagnosticCharts();
  const series = renderHistoryChart();
  renderActiveFilters(series);
  renderInsights();
  renderTable();
}

function modalIsOpen() {
  return els.modal?.getAttribute('aria-hidden') === 'false';
}

function modalFocusableElements() {
  if (!els.modal) return [];
  return [...els.modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0);
}

function setModalBackgroundInert(value) {
  const shell = document.querySelector('.app-shell');
  if (shell) shell.inert = value;
  document.body.classList.toggle('modal-open', value);
}

function openModal(event) {
  state.lastFocusedElement = event?.currentTarget instanceof HTMLElement
    ? event.currentTarget
    : document.activeElement;
  if (els.modal) els.modal.setAttribute('aria-hidden', 'false');
  setModalBackgroundInert(true);
  mountEditor(els.addForm, state.products, closeModal);
  requestAnimationFrame(() => els.closeModal?.focus());
}

function closeModal() {
  if (!modalIsOpen()) return;
  if (els.modal) els.modal.setAttribute('aria-hidden', 'true');
  setModalBackgroundInert(false);
  if (state.lastFocusedElement instanceof HTMLElement && state.lastFocusedElement.isConnected) {
    state.lastFocusedElement.focus();
  }
  state.lastFocusedElement = null;
}

function trapModalFocus(event) {
  if (event.key !== 'Tab' || !modalIsOpen()) return;
  const focusable = modalFocusableElements();
  if (!focusable.length) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && (document.activeElement === first || !els.modal.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !els.modal.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
}

function switchView() {
  const anchor = location.hash.slice(1);
  const view = ['inventory','history-section','overview'].includes(anchor) ? anchor : 'ofertas';
  let diagnostic = false;
  for (const section of document.querySelectorAll('main.page > section')) {
    if (section.id === 'overview') diagnostic = true;
    section.hidden = diagnostic ? view !== 'overview' : section.id !== view;
  }
  for (const link of document.querySelectorAll('.shop-nav a')) {
    if (link.hash === '#' + view) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (state.model) {
    if (view === 'inventory') {
      els.dashboardResetFilters.click();
      document.getElementById('inventory-search').value = '';
    }
    if (view === 'history-section') renderHistoryChart();
    if (view === 'overview') renderDiagnosticCharts();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}
document.querySelector('.shop-nav [href="#history-section"]').addEventListener('click', event => {
  if (!state.model || currentScope() !== 'all-products' || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const first = currentRows().find(r => r.status === 'fresh_success' && !r.item.suspicious && !r.item.unverified);
  if (first) {
    event.preventDefault();
    focusProduct(first.product.id);
  }
});
window.addEventListener('hashchange', switchView);
switchView();

async function init(limit = HISTORY_LIMIT) {
  markCharts('loading', 'Carregando dados históricos...');
  try {
    const [products, latest, manifest] = state.manifest
      ? [state.products, state.latestSnapshot, state.manifest] : await Promise.all([
      fetchDataJson('products.json'),
      fetchDataJson('latest.json'),
      fetchDataJson('runs/index.json'),
    ]);

    state.products = Array.isArray(products) ? products : [];
    state.productsById = new Map(state.products.map((product) => [product.id, product]));
    state.latestSnapshot = latest;
    state.manifest = manifest;
    state.runLoadFailures = [];
    const all = selectRecentRunFiles(manifest, Math.max(manifest.runs?.length || 0, manifest.files?.length || 0, HISTORY_LIMIT));
    const newest = Date.parse(all[0]?.slice(0,10));
    const files = all.filter((file, index) => {
      const age = (newest - Date.parse(file.slice(0,10))) / 86400000;
      return Number.isFinite(age) ? age < Math.max(31, limit) : index < Math.max(31, limit);
    });
    const latestManifestEntry = selectLatestManifestRun(manifest);
    const fatalErrors = new Map();
    const loaded = [];
    let cursor = 0;
    const workers = Array.from({ length: Math.min(8, Math.max(files.length, 1)) }, async () => {
      while (cursor < files.length) {
        const index = cursor;
        cursor += 1;
        const file = files[index];
        try {
          const payload = state.historyCache.get(file) || await fetchDataJson(`runs/${file}`);
          state.historyCache.set(file, payload);
          loaded.push({ file, payload });
        } catch (error) {
          state.runLoadFailures.push({ file, message: error instanceof Error ? error.message : String(error) });
        }
      }
    });
    await Promise.all(workers);
    if (latestManifestEntry?.status === 'fatal' && latestManifestEntry.error_file) {
      try {
        const fatalError = await fetchDataJson(`errors/${latestManifestEntry.error_file}`);
        fatalErrors.set(latestManifestEntry.run_id, fatalError);
      } catch (error) {
        state.runLoadFailures.push({
          file: `errors/${latestManifestEntry.error_file}`,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    loaded.push({ file: `${latest.run_id || 'latest'}.json`, payload: latest });
    state.model = buildHistoryModel({
      products: state.products,
      runs: loaded,
      limit: Math.max(31, limit),
      manifest,
      fatalErrors,
    });
    state.runs = state.model.runs;
    state.operational = resolveOperationalState({
      manifest,
      runs: state.model.runs,
      latest,
      products: state.products,
      fatalErrors,
    });
    state.latestRun = state.operational.run;
    state.latest = state.latestRun;
    if (els.latestJsonLink && state.operational.latest_is_stale) {
      els.latestJsonLink.title = 'latest.json contém o último snapshot publicável, anterior à execução operacional indicada pelo manifesto.';
      els.latestJsonLink.dataset.state = 'stale-snapshot';
    }
    state.viewportSize = windowLength();
    document.getElementById('last-check').textContent = (state.operational.is_fatal ? 'Falha na coleta' : 'Última coleta')
      + ' · ' + formatDateTime(state.latestRun?.generated_at) + (state.runLoadFailures.length ? ' · Histórico incompleto' : '');
    renderShelf(state.model, currentRows());
    state.selectedRunDate = state.operational.entry?.run_date || state.model.dates.at(-1) || '';
    renderLinkedViews({ filters: true });
    document.documentElement.dataset.dashboardReady = 'true';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    document.getElementById('last-check').textContent = 'Não foi possível carregar os dados. Confira os diagnósticos.';
    markCharts('error', `Falha ao carregar o dashboard: ${message}`);
    if (els.summaryGrid) els.summaryGrid.innerHTML = `<div class="summary-item"><span class="k">Erro</span><span class="v">${escapeHtml(message)}</span></div>`;
    if (els.tbody) els.tbody.innerHTML = '<tr><td colspan="6">Falha ao carregar dados.</td></tr>';
    document.documentElement.dataset.dashboardReady = 'error';
  }
}

function onSearchInput(event) {
  const value = event.currentTarget.value;
  if (els.dashboardSearch && event.currentTarget !== els.dashboardSearch) els.dashboardSearch.value = value;

  renderLinkedViews({ filters: false, diagnostics: false });
}

els.dashboardSearch.addEventListener('input', onSearchInput);
document.getElementById('inventory-search').addEventListener('input', onSearchInput);
period.onchange = async () => {
  period.disabled = true;
  try { await init(period.value === 'all' ? Number.MAX_SAFE_INTEGER : Number(period.value)); }
  finally { period.disabled = false; }
};
[els.siteFilter, els.statusFilter, els.historyCategoryFilter, els.hideLegacySeries, els.includeSuspiciousSeries]
  .forEach((input) => input?.addEventListener('change', () => renderLinkedViews({ filters: false, diagnostics: false })));
els.chartScope?.addEventListener('change', () => {
  renderProductSelect();
  renderLinkedViews({ filters: false, diagnostics: false });
});
els.productSelect?.addEventListener('change', () => renderLinkedViews({ filters: false, diagnostics: false }));
els.dashboardResetFilters?.addEventListener('click', () => {
  if (els.dashboardSearch) els.dashboardSearch.value = '';

  if (els.siteFilter) els.siteFilter.value = ALL;
  if (els.statusFilter) els.statusFilter.value = ALL;
  if (els.historyCategoryFilter) els.historyCategoryFilter.value = ALL;
  if (els.chartScope) els.chartScope.value = 'all-products';
  if (els.hideLegacySeries) els.hideLegacySeries.checked = true;
  if (els.includeSuspiciousSeries) els.includeSuspiciousSeries.checked = false;
  state.viewportSize = windowLength();
  renderLinkedViews({ filters: false, diagnostics: false });
});
els.zoomIn?.addEventListener('click', () => zoomHistory('in'));
els.zoomOut?.addEventListener('click', () => zoomHistory('out'));
els.zoomReset?.addEventListener('click', () => {
  state.viewportSize = windowLength();
  renderLinkedViews({ filters: false, diagnostics: false });
});
document.getElementById('history-scroll')?.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return;
  event.preventDefault();
  zoomHistory(event.deltaY > 0 ? 'out' : 'in');
}, { passive: false });
els.historyCanvas?.addEventListener('mousemove', renderHistoryHover);
els.historyCanvas?.addEventListener('mouseleave', hideHistoryHover);
els.tbody?.addEventListener('click', (event) => {
  if (event.target.closest('a, button, summary, details')) return;
  const row = event.target.closest('tr[data-product-id]');
  if (row?.dataset.productId) focusProduct(row.dataset.productId);
});
els.tbody?.addEventListener('keydown', (event) => {
  if (!['Enter', ' '].includes(event.key)) return;
  const row = event.target.closest('tr[data-product-id]');
  if (!row || event.target !== row) return;
  event.preventDefault();
  focusProduct(row.dataset.productId);
});
window.addEventListener('git-scraper-theme-change', () => {
  if (state.model) renderLinkedViews({ filters: false, diagnostics: true });
});
els.openModal?.addEventListener('click', openModal);
document.querySelectorAll('[data-open-add-modal]').forEach((button) => button.addEventListener('click', openModal));
els.closeModal?.addEventListener('click', closeModal);
els.modal?.addEventListener('click', (event) => {
  if (event.target.dataset.closeModal === 'true') closeModal();
});
document.addEventListener('keydown', (event) => {
  trapModalFocus(event);
  if (event.key === 'Escape' && modalIsOpen()) closeModal();
});

init();
