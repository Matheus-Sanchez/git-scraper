import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectDuplicate,
  mutateProducts,
  normalizeAction,
  parseIssuePayload,
  validateAndBuildProduct,
} from '../.github/scripts/ingest_issue.mjs';

test('parseIssuePayload parses JSON code blocks', () => {
  const body = [
    '## Manage Product',
    '```json',
    '{"action":"add","name":"Memoria RAM","characteristics":"DDR4 16GB","required_attributes":{"memory_type":"ddr4"}}',
    '```',
  ].join('\n');

  const parsed = parseIssuePayload(body);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.payload.action, 'add');
  assert.equal(parsed.payload.name, 'Memoria RAM');
});

test('parseIssuePayload parses issue form fields with priority attributes', () => {
  const body = [
    '### Acao',
    'add',
    '',
    '### Nome do produto',
    'Fralda',
    '',
    '### Caracteristicas',
    'tamanho G',
    '',
    '### Atributos obrigatorios',
    '{"size":"G"}',
    '',
    '### Unidade base',
    'unit',
  ].join('\n');

  const parsed = parseIssuePayload(body);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.payload.name, 'Fralda');
  assert.deepEqual(parsed.payload.required_attributes, { size: 'G' });
  assert.deepEqual(parsed.payload.unit_rule, { basis: 'unit' });
});

test('normalizeAction accepts aliases', () => {
  assert.equal(normalizeAction('adicionar'), 'add');
  assert.equal(normalizeAction('lote'), 'batch');
  assert.equal(normalizeAction('editar'), 'edit');
  assert.equal(normalizeAction('remove'), 'remove');
  assert.equal(normalizeAction('???'), 'invalid');
});

test('validateAndBuildProduct rejects URL payloads', () => {
  const result = validateAndBuildProduct({
    name: 'Produto Invalido',
    url: 'https://example.com/a',
  });
  assert.equal(result.ok, false);
});

test('validateAndBuildProduct requires a category for new intents', () => {
  const result = validateAndBuildProduct({
    name: 'Produto sem categoria',
    is_active: true,
  });

  assert.equal(result.ok, false);
  assert.match(result.error, /category.*required/i);
});

test('detectDuplicate identifies same search intent', () => {
  const existing = [
    {
      id: 'memoria-a',
      name: 'Memoria RAM',
      characteristics: 'DDR4',
      category: 'hardware',
      is_active: true,
    },
  ];

  const candidateResult = validateAndBuildProduct({
    name: 'Memória RAM',
    characteristics: 'DDR4',
    category: 'hardware',
    is_active: true,
  });

  assert.equal(candidateResult.ok, true);
  const duplicate = detectDuplicate(existing, candidateResult.product);
  assert.equal(duplicate?.id, 'memoria-a');
});

test('mutateProducts can add search intent', () => {
  const result = mutateProducts([], {
    action: 'add',
    name: 'Memoria RAM',
    characteristics: 'DDR4 16GB',
    category: 'hardware',
    required_attributes: { memory_type: 'ddr4' },
    preferred_attributes: { capacity_total_gb: 16 },
    is_active: true,
  });

  assert.equal(result.ok, true);
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0].name, 'Memoria RAM');
  assert.deepEqual(result.products[0].required_attributes, { memory_type: 'ddr4' });
});

test('mutateProducts can edit intent by id', () => {
  const products = [
    {
      id: 'produto-a',
      name: 'Produto A',
      characteristics: 'A',
      category: 'cat-a',
      is_active: true,
    },
  ];

  const result = mutateProducts(products, {
    action: 'edit',
    product_id: 'produto-a',
    characteristics: 'Atualizado',
    preferred_terms: ['novo'],
  });

  assert.equal(result.ok, true);
  assert.equal(result.products[0].characteristics, 'Atualizado');
  assert.deepEqual(result.products[0].preferred_terms, ['novo']);
});

test('mutateProducts can remove intent by id', () => {
  const products = [
    { id: 'produto-a', name: 'Produto A', is_active: true },
    { id: 'produto-b', name: 'Produto B', is_active: true },
  ];

  const result = mutateProducts(products, {
    action: 'remove',
    product_id: 'produto-a',
  });

  assert.equal(result.ok, true);
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0].id, 'produto-b');
});

test('mutateProducts can apply batch add operations atomically', () => {
  const result = mutateProducts([], {
    action: 'batch',
    operations: [
      {
        action: 'add',
        name: 'Produto A',
        characteristics: 'A',
        category: 'hardware',
      },
      {
        action: 'add',
        name: 'Produto B',
        characteristics: 'B',
        category: 'hardware',
      },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(result.products.length, 2);
  assert.match(result.message, /Lote aplicado com sucesso/);
});

test('mutateProducts aborts batch when one operation fails', () => {
  const result = mutateProducts([], {
    action: 'batch',
    operations: [
      {
        action: 'add',
        name: 'Produto A',
        category: 'hardware',
      },
      {
        action: 'add',
        name: 'Produto Invalido',
        url: 'https://example.com/a',
      },
    ],
  });

  assert.equal(result.ok, false);
  assert.equal(result.status, 'invalid');
  assert.match(result.message, /Operacao 2\/2 falhou/);
});

import { canApplyIssue } from '../.github/scripts/catalog_access.mjs';
import { ingestIssueEvent } from '../.github/scripts/ingest_issue.mjs';
import { makeTempDataRoot, withDataRoot, writeProducts, readJson } from '../test_support/data_root.js';

test('owner identity, revision, editor and initiator are required even on replay', async () => {
  const id = 105324664;
  const issue = { id: 4, state: 'open', user: { id }, title: '[ADD PRODUCT] Test', updated_at: 't1',
    body: ['```json', JSON.stringify({ name: 'Memória', category: 'hardware' }), '```'].join('\n') };
  const event = { issue, original: { ...issue }, action: 'opened', repositoryId: 1170454127, ownerId: id,
    actorId: id, triggeringId: id, senderId: id, editorId: id };
  for (const key of ['ownerId', 'actorId', 'triggeringId', 'senderId', 'editorId', 'repositoryId']) {
    assert.equal(canApplyIssue({ ...event, manual: true, [key]: 12 }), false);
  }
  assert.equal(canApplyIssue({ ...event, manual: true, original: undefined }), true);
  assert.equal(canApplyIssue({ ...event, issue: { ...issue, user: { id: 22 } } }), false);
  assert.equal(canApplyIssue({ ...event, issue: { ...issue, body: 'changed' } }), false);
  assert.equal(canApplyIssue({ ...event, issue: { ...issue, updated_at: 't2' } }), false);
  const root = await makeTempDataRoot();
  await withDataRoot(root, async () => {
    await writeProducts(root, []);
    assert.equal((await ingestIssueEvent({ ...event, actorId: 22 })).status, 'skipped');
    assert.deepEqual(await readJson(root, 'data/products.json'), []);
    assert.equal((await ingestIssueEvent(event)).status, 'success');
    assert.deepEqual(await readJson(root, 'data/products.json'), await readJson(root, 'docs/data/products.json'));
  });
});

test('alterações preservam ID, rejeitam link duplicado e permitem remover a meta', () => {
  const link = 'https://www.kabum.com.br/produto/1/teclado';
  const add = { action: 'add', name: 'Teclado K835', category: 'perifericos', target_price: 200, original_url: link, allow_similar: false };
  const { products } = mutateProducts([], add);
  assert.equal(products[0].allow_similar, false);
  assert.equal(products[0].target_price, 200);
  assert.equal(mutateProducts(products, { ...add, name: 'Outro', original_url: link + '?ref=foo' }).status, 'duplicate');
  const edit = mutateProducts(products, { action: 'edit', product_id: products[0].id, clear: ['target_price'] });
  assert.equal(edit.products[0].target_price, undefined);
  assert.equal(edit.products[0].original_url, link);
  assert.equal(edit.products[0].id, products[0].id);
});

test('a confirmação consulta autor, último editor e versão atual também no replay manual', async () => {
  const { checkedEvent } = await import('../.github/scripts/catalog_access.mjs');
  const user = { id: 105324664 };
  const issue = { user, state: 'open', title: 'Produto', body: 'Dados', updated_at: 'hoje' };
  const revision = { ...issue, lastEditedAt: 'hoje', editor: { databaseId: user.id } };
  const input = {
    context: { eventName: 'workflow_dispatch', repo: { owner: 'Matheus-Sanchez', repo: 'git-scraper' },
      payload: { sender: user, repository: { id: 1170454127, owner: user } } },
    github: {
      rest: { issues: { get: async () => ({ data: issue }) }, users: { getByUsername: async () => ({ data: user }) } },
      graphql: async () => ({ repository: { issue: revision } }),
    },
    triggeringActor: 'Matheus-Sanchez', actorId: String(user.id), number: 10,
  };
  assert.ok(await checkedEvent(input));
  revision.editor.databaseId = 88;
  assert.equal(await checkedEvent(input), null);
  revision.editor = null;
  assert.equal(await checkedEvent(input), null);
  revision.lastEditedAt = null;
  revision.body = 'outra versão';
  assert.equal(await checkedEvent(input), null);
});
