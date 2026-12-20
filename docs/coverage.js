// The dashboard model supplies chronologically sorted, quality-checked runs.
export function coverageReport(model) {
  const daily = new Map();
  for (const run of model.runs) {
    if (run.summary?.collection_version === 2 && run.summary.scheduled === true) daily.set(run.run_date, run);
  }
  const window = [...daily.values()].slice(-14);
  let total = 0;
  let exact = 0;
  let covered = 0;
  for (const run of window) {
    const hits = new Set();
    const matches = new Set();
    for (const item of run.results) {
      if (item.status !== 'ok' || item.observation_status !== 'fresh_success' || item.suspicious ||
          item.unverified || item.rejected || !(item.price > 0) || (item.unit_basis && !(item.unit_price > 0))) continue;
      hits.add(item.product_id);
      matches.add(item.product_id);
    }
    for (const item of [...run.failures, ...run.results]) {
      if (item.similar?.some(o => o.classification === 'similar' && o.price > 0 && (!o.unit_basis || o.unit_price > 0))) {
        matches.add(item.product_id);
      }
    }
    total += run.summary.total_products;
    exact += hits.size;
    covered += matches.size;
  }
  const complete = window.length === 14 && window.every(r => r.summary.total_products > 0);
  const percent = n => total ? (100 * n / total).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
  const met = complete && exact >= total * 0.8 && covered >= total * 0.9;
  const status = complete ? (met ? 'Metas atingidas' : 'Abaixo das metas') : 'Medição em andamento';
  return {
    days: window.length, total, exact, covered, complete, met,
    label: `${status} · ${window.length}/14 coletas diárias · Exatos ${percent(exact)} (meta 80%) · Com similares ${percent(covered)} (meta 90%)`,
  };
}
