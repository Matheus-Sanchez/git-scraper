// Only scheduled runs from the default branch count. Missing evidence is not a pass.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getStoreSupportById } from '../src/config/support_matrix.js';
import { smokeCases } from '../src/smoke/cases.js';

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', timeout: 30000 });
}

try {
  const runs = JSON.parse(gh('run', 'list', '--workflow', 'smoke_real.yml', '--event', 'schedule',
    '--branch', 'main', '--limit', '3', '--json', 'databaseId,status'));
  if (runs.length !== 3 || runs.some(r => r.status !== 'completed')) throw Error('Faltam coletas agendadas.');
  const reports = runs.map(run => {
    const dir = mkdtempSync(join(tmpdir(), 'store-check-'));
    gh('run', 'download', String(run.databaseId), '-n', 'store-check-' + run.databaseId, '-D', dir);
    return JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
  });
  const passed = ['mercadolivre', 'magalu'].filter(id => reports.every(report => {
    const name = getStoreSupportById(id).store;
    const expected = smokeCases.find(c => c.store_id === id);
    return report.selected_products.some(item => item.case_id === expected.id && item.original_id === expected.product_id)
      && report.store_results.some(result => result.store === name && result.status === 'pass'
        && result.direct_success_count === 1 && result.accepted_offer_count === 1 && !result.identity_failure_count);
  }));
  console.log('VALIDATED_STORES=' + passed.join(','));
} catch (error) {
  console.error('Lojas em validação seguem desativadas.', error.message.split('\n')[0]);
  console.log('VALIDATED_STORES=');
}
