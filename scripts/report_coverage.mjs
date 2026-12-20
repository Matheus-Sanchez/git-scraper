import { readFileSync } from 'node:fs';
import { buildHistoryModel, selectRecentRunFiles } from '../docs/dashboard-model.js';
import { coverageReport } from '../docs/coverage.js';

const read = file => JSON.parse(readFileSync(new URL('../data/' + file, import.meta.url), 'utf8'));
const manifest = read('runs/index.json');
const products = read('products.json');
const runs = selectRecentRunFiles(manifest, Number.MAX_SAFE_INTEGER).map(file => read('runs/' + file));
const model = buildHistoryModel({ products, runs, manifest });
const report = coverageReport(model);
console.log(report.label);
console.log(`${report.total} buscas de produto, ${report.exact} com oferta exata e ${report.covered - report.exact} apenas com similares.`);
