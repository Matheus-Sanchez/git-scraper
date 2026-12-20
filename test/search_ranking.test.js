import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeUnitPrice,
  extractOfferAttributes,
  quantityForUnitRule,
} from '../src/search/unit.js';
import { rankOffersForIntent } from '../src/search/ranking.js';

test('extractOfferAttributes reads RAM capacity, kit size, speed and memory type', () => {
  const attrs = extractOfferAttributes('Memória Kingston Fury Beast 16GB (2x8GB) DDR4 3200MHz');

  assert.equal(attrs.memory_type, 'ddr4');
  assert.equal(attrs.capacity_total_gb, 16);
  assert.equal(attrs.module_count, 2);
  assert.equal(attrs.module_gb, 8);
  assert.equal(attrs.speed_mhz, 3200);
});

test('extractOfferAttributes reads diaper size and package count', () => {
  const attrs = extractOfferAttributes('Fralda Pampers Confort Sec tamanho G pacote com 80 unidades');

  assert.equal(attrs.size, 'G');
  assert.equal(attrs.package_count, 80);
});

test('extractOfferAttributes reads weight, volume and generic package counts', () => {
  const weightAttrs = extractOfferAttributes('Ração Golden Adultos Frango 10kg');
  const volumeAttrs = extractOfferAttributes('Sabão líquido concentrado 1,5L');
  const countAttrs = extractOfferAttributes('Café em cápsulas intenso 30 unidades');

  assert.equal(weightAttrs.weight_kg, 10);
  assert.equal(weightAttrs.weight_g, 10000);
  assert.equal(volumeAttrs.volume_l, 1.5);
  assert.equal(volumeAttrs.volume_ml, 1500);
  assert.equal(countAttrs.package_count, 30);
});

test('ranking uses required attributes as hard filters and preferred attributes as priority', () => {
  const intent = {
    id: 'memoria-ddr4',
    name: 'Memoria RAM',
    characteristics: 'DDR4',
    required_attributes: { memory_type: 'ddr4' },
    preferred_attributes: { capacity_total_gb: 16 },
    required_terms: [],
    preferred_terms: [],
    excluded_terms: [],
  };

  const ranked = rankOffersForIntent(intent, [
    {
      store_id: 'kabum',
      store: 'KaBuM',
      title: 'Memoria Kingston DDR5 16GB 5600MHz',
      url: 'https://www.kabum.com.br/produto/1',
      price: 100,
    },
    {
      store_id: 'kabum',
      store: 'KaBuM',
      title: 'Memoria Kingston DDR4 8GB 3200MHz',
      url: 'https://www.kabum.com.br/produto/2',
      price: 120,
    },
    {
      store_id: 'kabum',
      store: 'KaBuM',
      title: 'Memoria Kingston DDR4 16GB 2666MHz',
      url: 'https://www.kabum.com.br/produto/3',
      price: 180,
    },
  ]);

  assert.equal(ranked.best.title, 'Memoria Kingston DDR4 16GB 2666MHz');
  assert.equal(ranked.best.priority_score, 1);
  assert.equal(ranked.accepted.length, 2);
  assert.equal(ranked.offers.some((offer) => offer.title.includes('DDR5') && offer.rejected), true);
});

test('ranking compares diapers by unit price when size is mandatory', () => {
  const intent = {
    id: 'fralda-g',
    name: 'Fralda',
    characteristics: 'tamanho G',
    required_terms: ['fralda'],
    required_attributes: { size: 'G' },
    excluded_terms: [],
    unit_rule: { basis: 'unit', label: 'fralda' },
  };

  const ranked = rankOffersForIntent(intent, [
    {
      store_id: 'magalu',
      store: 'Magalu',
      title: 'Fralda Baby tamanho G 40 unidades',
      url: 'https://www.magazineluiza.com.br/produto/p/a',
      price: 50,
    },
    {
      store_id: 'magalu',
      store: 'Magalu',
      title: 'Fralda Baby tamanho G 80 unidades',
      url: 'https://www.magazineluiza.com.br/produto/p/b',
      price: 80,
    },
    {
      store_id: 'magalu',
      store: 'Magalu',
      title: 'Fralda Baby tamanho M 90 unidades',
      url: 'https://www.magazineluiza.com.br/produto/p/c',
      price: 70,
    },
  ]);

  assert.equal(ranked.best.title, 'Fralda Baby tamanho G 80 unidades');
  assert.equal(ranked.best.unit_price, 1);
  assert.equal(ranked.accepted.length, 2);
});

test('ranking compares pet food by price per kg when weight is the comparison unit', () => {
  const intent = {
    id: 'racao-golden',
    name: 'Racao Golden',
    characteristics: 'adultos frango',
    required_terms: ['racao', 'golden'],
    required_attributes: {},
    excluded_terms: ['filhotes'],
    unit_rule: { basis: 'kg', label: 'kg' },
  };

  const ranked = rankOffersForIntent(intent, [
    {
      store_id: 'petz',
      store: 'Petz',
      title: 'Racao Golden Adultos Frango 10kg',
      url: 'https://www.petz.com.br/produto/a',
      price: 154.9,
    },
    {
      store_id: 'petz',
      store: 'Petz',
      title: 'Racao Golden Adultos Frango 3kg',
      url: 'https://www.petz.com.br/produto/b',
      price: 69.9,
    },
    {
      store_id: 'petz',
      store: 'Petz',
      title: 'Racao Golden Filhotes Frango 10kg',
      url: 'https://www.petz.com.br/produto/c',
      price: 119.9,
    },
  ]);

  assert.equal(ranked.best.title, 'Racao Golden Adultos Frango 10kg');
  assert.equal(ranked.best.unit_price, 15.49);
  assert.equal(ranked.accepted.length, 2);
  assert.equal(ranked.offers.some((offer) => offer.rejected_reasons.includes('excluded_term')), true);
});

test('ranking compares liquids by price per ml and accepts liter notation', () => {
  const intent = {
    id: 'sabao-liquido',
    name: 'Sabao liquido',
    characteristics: 'concentrado',
    required_terms: ['sabao', 'liquido'],
    excluded_terms: [],
    unit_rule: { basis: 'ml', label: 'ml' },
  };

  const ranked = rankOffersForIntent(intent, [
    {
      store_id: 'magalu',
      store: 'Magalu',
      title: 'Sabao liquido concentrado 500ml',
      url: 'https://www.magazineluiza.com.br/produto/p/a',
      price: 12,
    },
    {
      store_id: 'magalu',
      store: 'Magalu',
      title: 'Sabao liquido concentrado 1L',
      url: 'https://www.magazineluiza.com.br/produto/p/b',
      price: 20,
    },
  ]);

  assert.equal(ranked.best.title, 'Sabao liquido concentrado 1L');
  assert.equal(ranked.best.normalized_quantity, 1000);
  assert.equal(ranked.best.unit_price, 0.02);
});

test('ranking rejects offers without title, price or discovered URL', () => {
  const intent = {
    id: 'mouse-g203',
    name: 'Mouse Logitech G203',
    required_terms: ['mouse', 'g203'],
    excluded_terms: [],
  };

  const ranked = rankOffersForIntent(intent, [
    {
      store_id: 'mercadolivre',
      store: 'Mercado Livre',
      title: '',
      url: 'https://lista.mercadolivre.com.br/MLB-1',
      price: 129.9,
    },
    {
      store_id: 'mercadolivre',
      store: 'Mercado Livre',
      title: 'Mouse Logitech G203',
      url: '',
      price: 129.9,
    },
    {
      store_id: 'mercadolivre',
      store: 'Mercado Livre',
      title: 'Mouse Logitech G203',
      url: 'https://lista.mercadolivre.com.br/MLB-3',
      price: null,
    },
  ]);

  assert.equal(ranked.best, null);
  assert.equal(ranked.rejected_count, 3);
  assert.equal(ranked.offers.some((offer) => offer.rejected_reasons.includes('missing_title')), true);
  assert.equal(ranked.offers.some((offer) => offer.rejected_reasons.includes('missing_url')), true);
  assert.equal(ranked.offers.some((offer) => offer.rejected_reasons.includes('missing_price')), true);
});

test('unit calculations keep null and missing quantities as null instead of coercing them to zero', () => {
  assert.equal(quantityForUnitRule({ package_count: null }, { basis: 'unit' }), null);
  assert.equal(quantityForUnitRule({ package_count: '' }, { basis: 'unit' }), null);
  assert.equal(computeUnitPrice(null, { package_count: 10 }, { basis: 'unit' }), null);
  assert.equal(computeUnitPrice(99.9, { package_count: null }, { basis: 'unit' }), null);

  const ranked = rankOffersForIntent({
    id: 'fralda-g',
    name: 'Fralda',
    required_terms: ['fralda'],
    required_attributes: { size: 'G' },
    excluded_terms: [],
    unit_rule: { basis: 'unit' },
  }, [
    {
      store_id: 'amazon',
      store: 'Amazon',
      title: 'Fralda tamanho G sem quantidade informada',
      url: 'https://www.amazon.com.br/dp/A',
      price: 20,
    },
    {
      store_id: 'amazon',
      store: 'Amazon',
      title: 'Fralda tamanho G 80 unidades',
      url: 'https://www.amazon.com.br/dp/B',
      price: 80,
    },
  ]);

  assert.equal(ranked.best.url, 'https://www.amazon.com.br/dp/B');
  assert.equal(ranked.accepted.find((offer) => offer.url.endsWith('/A')).unit_price, null);
});

test('ranking chooses the stronger identity match before a much cheaper partial match', () => {
  const intent = {
    id: 'echo-pop',
    name: 'Echo Pop',
    characteristics: 'alto falante inteligente Alexa',
    required_terms: ['echo', 'pop'],
    required_attributes: { is_accessory: false },
    excluded_terms: [],
  };
  const ranked = rankOffersForIntent(intent, [
    {
      store_id: 'amazon',
      store: 'Amazon',
      title: 'Echo Pop dispositivo',
      url: 'https://www.amazon.com.br/dp/CHEAP',
      price: 49.9,
    },
    {
      store_id: 'amazon',
      store: 'Amazon',
      title: 'Echo Pop alto falante inteligente com Alexa',
      url: 'https://www.amazon.com.br/dp/CORRECT',
      price: 299.9,
    },
  ]);

  assert.equal(ranked.best.url, 'https://www.amazon.com.br/dp/CORRECT');
  assert.ok(ranked.best.match_score > ranked.accepted[1].match_score);
});

test('ranking rejects accessories and keeps accepted offers ahead of rejected ones in store audit output', () => {
  const ranked = rankOffersForIntent({
    id: 'echo-pop',
    name: 'Echo Pop',
    characteristics: 'Alexa',
    required_terms: ['echo', 'pop'],
    required_attributes: { is_accessory: false },
    excluded_terms: [],
  }, [
    {
      store_id: 'amazon',
      store: 'Amazon',
      title: 'Suporte de mesa para Echo Pop',
      url: 'https://www.amazon.com.br/dp/STAND',
      price: 29.99,
    },
    {
      store_id: 'amazon',
      store: 'Amazon',
      title: 'Echo Pop com Alexa',
      url: 'https://www.amazon.com.br/dp/ECHO',
      price: 299.99,
    },
  ], { topPerStore: 1 });

  assert.equal(ranked.best.url, 'https://www.amazon.com.br/dp/ECHO');
  assert.equal(ranked.offers.length, 1);
  assert.equal(ranked.offers[0].rejected, false);
  assert.equal(ranked.rejected_count, 1);
});

test('accessory words do not reject a main product unless the intent explicitly requires a non-accessory', () => {
  const ranked = rankOffersForIntent({
    id: 'sandisk-ultra-128',
    name: 'SanDisk Ultra 128GB',
    required_terms: ['sandisk', '128gb'],
    excluded_terms: [],
    unit_rule: { basis: 'gb' },
  }, [{
    store_id: 'amazon',
    store: 'Amazon',
    title: 'SanDisk Ultra 128GB com adaptador SD',
    url: 'https://www.amazon.com.br/dp/SANDISK',
    price: 89.9,
  }]);

  assert.equal(ranked.best?.url, 'https://www.amazon.com.br/dp/SANDISK');
  assert.equal(ranked.best?.rejected, false);
});

test('variant extraction distinguishes notebook, headset and motherboard requirements', () => {
  assert.deepEqual(
    extractOfferAttributes('Notebook Acer Aspire Go Intel Core i7 8GB RAM DDR5 SSD 512GB'),
    {
      capacity_total_gb: 8,
      module_count: 1,
      module_gb: 8,
      memory_type: 'ddr5',
      cpu_tier: 'i7',
      storage_gb: 512,
      ram_gb: 8,
      is_accessory: false,
    },
  );

  const headset = extractOfferAttributes('Headset HyperX Cloud Stinger 2 preto multiplataforma');
  assert.equal(headset.color, 'preto');
  assert.equal(headset.platform, 'multiplataforma');
  assert.equal(
    extractOfferAttributes('Headset HyperX Cloud Stinger 2 para PC, PS4, PS5 e Xbox').platform,
    'multiplataforma',
  );
  assert.equal(
    extractOfferAttributes('Headset HyperX CloudX Stinger 2 para Xbox').platform,
    'xbox',
  );

  const motherboard = extractOfferAttributes('Placa Mae ASUS TUF Gaming B760 DDR5');
  assert.equal(motherboard.chipset, 'b760');
  assert.equal(motherboard.memory_type, 'ddr5');

  const motherboardModelSuffix = extractOfferAttributes(
    'Placa Mãe ASUS TUF GAMING B760M-PLUS II, Chipset B760, Intel LGA 1700, mATX, DDR5',
  );
  assert.equal(motherboardModelSuffix.chipset, 'b760');
  assert.equal(motherboardModelSuffix.memory_type, 'ddr5');
});

test('ranking accepts a B760M motherboard when the required chipset is B760', () => {
  const ranked = rankOffersForIntent({
    id: 'asus-tuf-b760',
    name: 'Placa Mae Asus TUF Gaming B760',
    characteristics: 'DDR5',
    required_terms: ['asus', 'tuf', 'b760'],
    required_attributes: { chipset: 'b760', memory_type: 'ddr5' },
    excluded_terms: ['ddr4'],
  }, [{
    store_id: 'kabum',
    store: 'KaBuM',
    title: 'Placa Mãe ASUS TUF GAMING B760M-PLUS II, Intel LGA 1700, mATX, DDR5',
    url: 'https://www.kabum.com.br/produto/123/asus-tuf-b760m-plus-ddr5',
    price: 1399.99,
  }]);

  assert.equal(ranked.best?.attributes.chipset, 'b760');
  assert.equal(ranked.best?.rejected, false);
});

import { parseRequest, productLink } from '../docs/product.js';
import { readDetail } from '../src/search/details.js';
import { collectStore } from '../src/search/store_search.js';
import { searchQueries } from '../src/search/recommendations.js';

function candidate(title, index = 1, price = 50) {
  return { title, price, store_id: 'kabum', store: 'KaBuM', url: 'https://www.kabum.com.br/produto/' + index };
}

test('cadastro por frase e link, preço por unidade, loja e domínio', () => {
  const draft = parseRequest('Fralda Pampers G até R$ 1,20 por unidade');
  assert.equal(draft.target_price, 1.2);
  assert.equal(draft.unit_rule.basis, 'unit');
  assert.equal(draft.category, 'higiene');
  assert.equal(draft.required_attributes.size, 'G');
  assert.equal(parseRequest('Teclado Logitech K835 até R$ 1.100,99').model, 'k835');
  assert.equal(parseRequest('https://www.kabum.com.br/produto/105/logitech-k835?ref=test').name, 'logitech k835');
  assert.equal(productLink('https://amazon.com.br/test/dp/B000000001?tag=foo').id, 'B000000001');
  assert.equal(productLink('https://produto.mercadolivre.com.br/MLB-123-produto_JM').id, 'MLB-123');
  assert.equal(productLink('https://www.magazineluiza.com.br/teclado/p/abc/in/teclado/').store, 'magalu');
  for (const url of ['https://kabum.com.br.evil.test/produto/1','http://kabum.com.br/produto/1',
    'https://user@kabum.com.br/produto/1','https://kabum.com.br/busca/test','https://localhost/produto/1']) {
    assert.throws(() => parseRequest(url));
  }
});

test('alternativas de fralda nunca trocam tamanho ou entram no preço exato', () => {
  for (const brand of ['Babysec Galinha Pintadinha Ultrasec', 'Pom Pom Protek Proteção de Mãe', 'Turma da Mônica Baby']) {
    const product = parseRequest('Fralda ' + brand + ' GG');
    product.required_terms = ['fralda', brand];
    const ranked = rankOffersForIntent(product, [
      candidate('Fralda ' + brand + ' G 60 unidades'),
      candidate('Fralda Pampers GG 50 unidades', 2),
      candidate('Fralda Pampers XXG 50 unidades', 3),
    ]);
    assert.equal(ranked.best, null);
    assert.equal(ranked.similar.length, 1);
    assert.equal(ranked.similar[0].unit_price, 1);
    assert.ok(ranked.similar[0].rejected);
    assert.equal(rankOffersForIntent({ ...product, allow_similar: false }, ranked.offers).similar.length, 0);
  }
});

test('similares exigem conector, geração, capacidade e layout confirmados', () => {
  const cases = [
    ['Pendrive SanDisk Ultra Luxe USB-C', 'Pendrive Novo Tipo A', 'Pendrive Novo Tipo C'],
    ['Memória RAM Kingston DDR4 16GB', 'Memória RAM DDR5 16GB', 'Memória RAM Crucial DDR4 16GB'],
    ['Teclado Logitech K835 TKL mecânico ABNT2', 'Teclado mecânico TKL ANSI', 'Teclado mecânico TKL ABNT2'],
    ['Headset HyperX Cloud Stinger 2 50mm multiplataforma', 'Headset Gamer 50mm Xbox', 'Headset Genius 50mm multiplataforma'],
  ];
  for (const [query, bad, good] of cases) {
    const intent = { ...parseRequest(query), required_terms: [query] };
    const ranked = rankOffersForIntent(intent, [candidate(bad),candidate(good,2)]);
    assert.equal(ranked.best, null);
    assert.deepEqual(ranked.similar.map(o => o.title), [good], query);
    assert.ok(searchQueries(intent).length <= 3);
  }
});

test('anúncio original usa preço do produto, bloqueia redirecionamento e complementa plataforma', async () => {
  const link = productLink('https://www.kabum.com.br/produto/1');
  const request = { get: async (url, options) => {
    assert.equal(url, link.url);
    assert.equal(options.maxRedirects, 0);
    return { status: () => 302, headers: () => ({ location: 'https://example.org/x' }), dispose() {} };
  } };
  assert.equal((await readDetail(request, link, 100)).error, 'unsafe_redirect');
  request.get = async () => ({ status: () => 200, dispose() {}, text: async () =>
    '<script type="application/ld+json">{"@type":"Product","name":"Headset HyperX Cloud Stinger 2","offers":{"priceCurrency":"BRL","price":"120.90"}}</script><div id="feature-bullets">PC, PS5 e Xbox</div>' });
  const intent = { name: 'Headset HyperX Cloud Stinger 2', required_terms: ['hyperx','stinger 2'],
    required_attributes: { platform: 'multiplataforma' }, original_url: link.url };
  const params = { intent, context: { request }, storeId: link.store, env: { HTTP_TIMEOUT_MS: 1000 },
    search: async () => ({ offers: [candidate(intent.name)] }) };
  const result = await collectStore(params);
  assert.equal(result.offers.length, 1);
  const ranked = rankOffersForIntent(intent, result.offers);
  assert.equal(ranked.best.price, 120.90);
  assert.ok(ranked.best.original);
  const enriched = await collectStore({ ...params, intent: { ...intent, original_url: undefined } });
  assert.equal(rankOffersForIntent(intent, enriched.offers).best.price, 50);
});

test('variantes de monitores e cartões respeitam o tamanho, painel, capacidade e padrão', () => {
  for (const [query, good, bad] of [
    ['Monitor Acer 25 polegadas 144Hz IPS FHD', 'Monitor Dell 25" IPS 144Hz Full HD', 'Monitor Dell 24" IPS 144Hz Full HD'],
    ['Cartão microSDXC SanDisk 128GB', 'Cartão microSDXC Samsung 128 GB', 'Cartão microSDXC Samsung 64GB'],
  ]) {
    const result = rankOffersForIntent(parseRequest(query), [candidate(good), candidate(bad, 2)]);
    assert.equal(result.best, null);
    assert.deepEqual(result.similar.map(o => o.title), [good]);
  }
});

test('no máximo três alternativas distintas, nenhuma altera a cotação do pendrive USB-C', () => {
  const intent = { name: 'SanDisk Flash Drive USB Tipo C Ultra Luxe',
    required_terms: ['usb 3 2'], unit_rule: { basis: 'unit' } };
  const raw = ['Sandisk Ultra Luxe', 'Sandisk Ultra Eco', 'Sandisk Ultra Eco', 'Kingston', 'X', 'Y', 'Z']
    .map((model,i) => candidate('Pendrive USB 3.2 USB-C ' + model, i, 100 - i));
  const result = rankOffersForIntent(intent, [...raw, candidate('Pendrive USB 3.2 USB-A Sandisk Ultra Luxe', 12)]);
  assert.equal(result.best.price, 100);
  assert.equal(result.best.unit_price, 100);
  assert.equal(result.similar.length, 3);
  assert.equal(new Set(result.similar.map(o => o.title)).size, 3);
  assert.ok(result.similar.every(o => o.attributes.connector === 'usbc'));
});

test('preço por lenço usa o total do pacote sem multiplicar alegações de rendimento', () => {
  for (const [title, quantity] of [
    ['Lenços Umedecidos Huggies Rosto e Corpo Limpeza 4 x 48 Un', 192],
    ['Lenços Umedecidos Pampers Higiene Completa - 48 lenços', 48],
    ['Huggies Lenços Umedecidos Higiene Diária Rendem 2x Mais 88 Un', 88],
    ['Lenços Umedecidos Huggies Puro e Natural 3×48 toalhas', 144],
    ['Kit 2 Lenços Umedecidos Bebê Total 192 Un Aloe Vera', 192],
    ['Kit 12 Lenços Umedecidos Pampers Higiene Completa c/ 48 Unidades cada', 576],
    ['Kit Lenços Huggies Hidratação e Nutrição 4 Pacotes de 48 Unidades Cada', 192],
    ['Lenços Umedecidos Huggies 4 pacotes de 48 unidades', 192],
    ['Fraldas Joonya Pull-Up Pants Tamanho GG - Pacote com 6x23 unidades', 138],
    ['Fralda infantil com 42 unids', 42],
  ]) {
    const attrs = extractOfferAttributes(title);
    assert.equal(attrs.package_count, quantity, title);
    assert.equal(computeUnitPrice(quantity * 0.2, attrs, { basis: 'unit' }), 0.2);
  }
});

test('lenço no singular corresponde ao produto sem misturar linhas da mesma marca', () => {
  const product = { name: 'Lenços Umedecidos Huggies Hidratação e Nutrição',
    required_terms: ['lencos', 'umedecidos', 'huggies', 'hidratacao', 'nutricao'], unit_rule: { basis: 'unit' } };
  const ranked = rankOffersForIntent(product, [
    candidate('Lenço Umedecido Huggies Hidratação e Nutrição 192 Unidades'),
    candidate('Lenços Umedecidos Huggies Higiene Diária 88 Un', 2),
  ]);
  assert.equal(ranked.accepted.length, 1);
  assert.equal(ranked.best.normalized_quantity, 192);
});

test('a busca infantil GG exclui roupas, produtos adultos, tamanhos mistos e kits sem total claro', () => {
  const product = { name: 'Fralda infantil', characteristics: 'Tamanho GG', required_terms: ['fralda'],
    required_attributes: { child: true, size: 'GG' }, unit_rule: { basis: 'unit' } };
  const offers = [
    'Body Bebê Infantil Troco sua opinião por fraldas - TAMANHO GG 2 unidades',
    'Fralda para adulto GG 50 unidades',
    'Fralda calça geriátrica infantil GG 50 unidades',
    'Fralda infantil XG 60 unidades',
    'Fralda infantil X-GG 60 unidades',
    'Fralda infantil XX-GG 50 unidades',
    'Fralda bebê G/GG 36 unidades',
    'Kit 3 Fraldas infantis GG 48 unidades',
    'Fraldas Joonya Pull-Up Pants Tamanho GG - Pacote com 6x23 unidades',
  ].map((title, i) => candidate(title, i));
  const ranked = rankOffersForIntent(product, offers);
  assert.deepEqual(ranked.accepted.map(o => o.title), [offers.at(-1).title]);
  assert.equal(ranked.best.normalized_quantity, 138);
  assert.deepEqual(ranked.similar, []);
});

test('fralda de vestir G mantém o estilo e o tamanho nas alternativas', () => {
  const product = { name: 'Fralda Huggies Pants Supreme Care', characteristics: 'Tamanho G',
    required_terms: ['fralda','huggies','supreme care'], unit_rule: { basis: 'unit' },
    required_attributes: { child: true, size: 'G', diaper_style: 'pants' } };
  const ranked = rankOffersForIntent(product, [
    candidate('Fralda Huggies Supreme Care G 80 unidades'),
    candidate('Fralda Huggies Supreme Care Pants GG 70 unidades',2),
    candidate('Fralda Pampers Roupinha G 60 unidades',3),
  ]);
  assert.equal(ranked.best, null);
  assert.deepEqual(ranked.similar.map(o => o.title), ['Fralda Pampers Roupinha G 60 unidades']);
  const packs = rankOffersForIntent(product, [
    candidate('Fralda Huggies Pants Supreme Care Tamanho G com 60 unidades', 1, 184.35),
    candidate('Kit Fralda Huggies Roupinha Supreme Care G 240 unidades', 2, 405.16),
    candidate('Fralda Huggies Supreme Care Pants GG 70 unidades', 3, 50),
  ]);
  assert.equal(packs.best.normalized_quantity, 240);
  assert.equal(packs.best.unit_price, 1.69);
});
