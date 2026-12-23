import { canonical, parseRequest, plain, pharmacyNames, productLink, storeNames, supportsPharmacySearch } from './product.js?v=20261222a';

const escape = text => String(text ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const split = text => text.split(/[,\n]/).map(t => t.trim()).filter(Boolean);
const units = { '': 'Preço total', unit: 'Por unidade', gb: 'Por GB', kg: 'Por kg', g: 'Por g', l: 'Por litro', ml: 'Por ml' };
const labels = {
  screen_inches: 'Polegadas', refresh_hz: 'Frequência (Hz)', panel: 'Painel', resolution: 'Resolução',
  wifi: 'Wi-Fi', hdmi: 'HDMI', displayport: 'DisplayPort', card_type: 'Tipo de cartão',
  child: 'Infantil', diaper_style: 'Tipo de fralda', size: 'Tamanho', platform: 'Plataforma', connector: 'Conector', format: 'Formato', memory_type: 'Memória',
  capacity_total_gb: 'Capacidade (GB)', layout: 'Layout', keyboard_format: 'Formato', mechanical: 'Mecânico',
  switch: 'Switch', driver_mm: 'Driver (mm)', chipset: 'Chipset', color: 'Cor', ram_gb: 'RAM (GB)',
  cpu_tier: 'Processador', storage_gb: 'Disco (GB)', is_accessory: 'Acessório',
};
const key = item => plain([item.name, item.characteristics, item.category].join(' '));
const field = (id, label, type = 'text', extra = '') => `<label>${label}<input type="${type}" data-field="${id}" ${extra}></label>`;

export function issueUrl(payload) {
  const title = `[MANAGE PRODUCT] ${payload.action.toUpperCase()} ${payload.name || payload.operations?.length || ''}`;
  // Encode backticks in values so a name can never end the fenced block.
  const json = JSON.stringify(payload).replaceAll('\x60', '\\u0060');
  const body = ['Confirme os dados antes de enviar. A coleta ocorre diariamente.', '', '\x60\x60\x60json', json, '\x60\x60\x60'].join('\n');
  return 'https://github.com/Matheus-Sanchez/git-scraper/issues/new?' + new URLSearchParams({ title, body, labels: 'manage-product' });
}

function draft(product, products, remove) {
  const box = document.createElement('section');
  box.className = 'product-editor';
  box.innerHTML = `
    <div class="editor-heading"><strong>${product ? 'Dados do produto' : 'O que você quer acompanhar?'}</strong>
      <button type="button" class="remove-item">Remover</button></div>
    ${field('name', 'Nome, descrição ou link de produto', 'text', 'required maxlength="2048" placeholder="Ex. Fralda Pampers G até R$ 1,20 por unidade"')}
    <div class="editor-summary" aria-live="polite"></div>
    <div class="editor-grid">
      ${field('category', 'Categoria', 'text', 'required list="product-categories"')}
      ${field('target_price', 'Preço desejado (R$)', 'text', 'inputmode="decimal" placeholder="Opcional"')}
      <label>Comparar por<select data-field="unit">${Object.entries(units).map(([v,l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label>Situação<select data-field="active"><option value="true">Ativo</option><option value="false">Pausado</option></select></label>
    </div>
    <label class="editor-check"><input type="checkbox" data-field="similar"> Recomendar similares compatíveis</label>
    <details class="editor-extra">
      <summary>Ajustar busca e lojas</summary>
      ${field('original_url', 'Link do anúncio', 'url', 'placeholder="https://…"')}
      ${field('characteristics', 'Características')}
      <div class="editor-grid">${field('brand', 'Marca')}${field('model', 'Modelo')}</div>
      <fieldset><legend>Lojas de interesse</legend>
      ${Object.entries(storeNames).map(([id, name]) => `<label class="editor-check"><input type="checkbox" data-store="${id}">${name}</label>`).join('')}
      <small>Mercado Livre, Magalu e as farmácias dependem da validação diária. As farmácias pesquisam fraldas e lenços umedecidos.</small></fieldset>
      ${field('required_terms', 'Termos obrigatórios, separados por vírgula')}
      ${field('preferred_terms', 'Preferências, separadas por vírgula')}
      ${field('excluded_terms', 'Evitar estes termos')}
      <div class="attributes"></div>
      ${field('notes', 'Notas públicas')}
    </details>`;
  const input = id => box.querySelector(`[data-field="${id}"]`);
  const value = id => input(id).value.trim();
  const summary = box.querySelector('.editor-summary');
  box.querySelector('.remove-item').onclick = () => remove(box);
  const stores = [...box.querySelectorAll('[data-store]')];
  for (const el of stores) el.checked = !product?.stores?.length || product.stores.includes(el.dataset.store);
  for (const id of ['name','category','original_url','characteristics','brand','model','notes']) input(id).value = product?.[id] || '';
  for (const id of ['required_terms','preferred_terms','excluded_terms']) input(id).value = product?.[id]?.join(', ') || '';
  input('similar').checked = product?.allow_similar !== false;
  input('target_price').value = String(product?.target_price || '').replace('.', ',');
  input('unit').value = product?.unit_rule?.basis || '';
  input('active').value = String(product?.is_active !== false);

  function attributes(attrs) {
    box.querySelector('.attributes').innerHTML = Object.entries(attrs || {}).map(([k,v]) =>
      `<label>${escape(labels[k] || k)}<input data-attr="${escape(k)}" data-type="${typeof v}" value="${escape(v === true ? 'sim' : v === false ? 'não' : v)}"></label>`).join('');
  }
  attributes(product?.required_attributes);
  function describe() {
    const link = productLink(value('original_url'));
    const showPharmacies = supportsPharmacySearch(value('name'));
    for (const el of stores) {
      if (!Object.hasOwn(pharmacyNames, el.dataset.store)) continue;
      el.disabled = !showPharmacies;
      el.parentElement.hidden = !showPharmacies;
    }
    const parts = [link && `Anúncio da ${storeNames[link.store]}`, value('brand'), value('model'),
      ...[...box.querySelectorAll('[data-attr]')].filter(el => el.value).map(el =>
        (labels[el.dataset.attr] || el.dataset.attr) + ' ' + el.value)];
    summary.textContent = parts.filter(Boolean).join(' · ');
  }
  const touched = new Set();
  box.addEventListener('input', event => {
    const id = event.target.dataset.field;
    if (id !== 'name') {
      touched.add(id);
      describe();
      return;
    }
    const text = value('name');
    const set = (key, data) => { if (!touched.has(key)) input(key).value = data || ''; };
    input('name').setCustomValidity('');
    try {
      const parsed = parseRequest(text);
      if (parsed.original_url) {
        input('name').value = parsed.name;
        input('original_url').value = parsed.original_url;
        if (!parsed.name) input('name').placeholder = 'Informe o nome para pesquisar em outras lojas';
      }
      if (!product || parsed.original_url) {
        set('category', parsed.category);
        set('brand', parsed.brand);
        set('model', parsed.model);
        set('unit', parsed.unit_rule?.basis);
        attributes(parsed.required_attributes);
      }
      if (parsed.target_price) set('target_price', String(parsed.target_price).replace('.', ','));
      else if (!product) set('target_price', '');
      describe();
    } catch (error) {
      input('name').setCustomValidity(error.message);
      summary.textContent = error.message;
    }
  });
  input('name').onchange = () => {
    if (input('name').validity.valid) input('name').value = parseRequest(value('name')).name;
  };
  describe();

  function operation() {
    const name = parseRequest(value('name')).name;
    const category = plain(value('category')).replaceAll(' ', '-');
    if (!name || !category) throw Error('Confira nome e categoria.');
    const op = { action: product ? 'edit' : 'add', name, category, is_active: value('active') === 'true',
      allow_similar: input('similar').checked, characteristics: value('characteristics') };
    if (product) op.product_id = product.id;
    const link = productLink(value('original_url'));
    if (value('original_url') && !link) throw Error('Link inválido. Use o endereço completo do produto em uma loja suportada.');
    if (link) op.original_url = link.url;
    if (value('target_price')) {
      const price = value('target_price');
      op.target_price = Number((price.includes(',') ? price.replaceAll('.', '') : price).replace(',', '.'));
      if (!(op.target_price > 0 && Number.isFinite(op.target_price))) throw Error('Informe uma meta válida, como 89,90.');
    }
    if (value('unit')) op.unit_rule = product?.unit_rule?.basis === value('unit') ? product.unit_rule : { basis: value('unit') };
    op.stores = stores.filter(el => !el.disabled && el.checked).map(el => el.dataset.store);
    if (!op.stores.length) throw Error('Selecione pelo menos uma loja.');
    if (link && !op.stores.includes(link.store)) throw Error('Selecione também a loja do anúncio original.');
    op.stores.push(...(product?.stores || []).filter(id => !Object.hasOwn(storeNames, id)));
    for (const id of ['brand','model','notes']) if (value(id)) op[id] = value(id);
    for (const id of ['required_terms','preferred_terms','excluded_terms']) if (value(id)) op[id] = split(value(id));
    const attrs = [...box.querySelectorAll('[data-attr]')].filter(el => el.value.trim());
    if (attrs.length) op.required_attributes = Object.fromEntries(attrs.map(el => {
      const v = el.value.trim();
      const type = el.dataset.type;
      if (type === 'number' && !Number.isFinite(Number(v))) throw Error('Confira os atributos numéricos.');
      if (type === 'boolean' && !['sim','nao'].includes(plain(v))) throw Error('Responda sim ou não.');
      return [el.dataset.attr, type === 'number' ? Number(v) : type === 'boolean' ? plain(v) === 'sim' : v];
    }));
    if (!op.required_terms && !product) {
      const terms = canonical(name).split(' ').filter(t => t.length > 1 && !['de','do','da','com','para','tamanho','tam','unidades','un'].includes(t));
      if (terms.length) op.required_terms = [...new Set(terms)].slice(0,12);
    }
    if (product) op.clear = ['original_url','target_price','brand','model','unit_rule','notes','required_terms',
      'preferred_terms','excluded_terms','required_attributes'].filter(k => product[k] && !op[k]);
    const duplicate = products.find(p => {
      const other = productLink(p.original_url);
      return p.id !== product?.id && (key(p) === key(op) || (link && link.store === other?.store && link.id === other.id));
    });
    if (duplicate) throw Error(`Produto já cadastrado: ${duplicate.name}. Use a tela de gestão.`);
    return op;
  }
  return { box, operation };
}

export function mountEditor(form, products, onClose, product = null) {
  form.innerHTML = `<div id="ap-items"></div>
    <datalist id="product-categories">${[...new Set(products.map(p => p.category))].map(c => `<option value="${escape(c)}"></option>`).join('')}</datalist>
    <div class="editor-footer">
      <small>O catálogo e a meta são públicos. Só Matheus-Sanchez pode confirmar. A busca começa na próxima coleta diária.</small>
      <p role="alert"></p>
      <div class="editor-actions"><button id="ap-add-item" type="button" class="btn btn-ghost" ${product ? 'hidden' : ''}>+ Outro produto</button>
      <button type="submit" class="btn btn-primary">Confirmar no GitHub</button></div>
    </div>`;
  const list = form.querySelector('#ap-items');
  let entries = [];
  function refresh() {
    for (const {box} of entries) box.querySelector('.remove-item').hidden = entries.length === 1;
  }
  function append() {
    const item = draft(product, products, box => {
      entries = entries.filter(item => item.box !== box);
      box.remove();
      refresh();
    });
    entries.push(item);
    list.append(item.box);
    refresh();
  }
  append();
  form.querySelector('#ap-add-item').onclick = () => {
    append();
    list.lastElementChild.querySelector('input').focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    try {
      const operations = entries.map(entry => entry.operation());
      if (new Set(operations.map(key)).size !== operations.length) throw Error('Há produtos repetidos no lote.');
      const links = operations.map(op => productLink(op.original_url)).filter(Boolean);
      if (new Set(links.map(link => link.store + link.id)).size !== links.length) throw Error('Há anúncios repetidos no lote.');
      const url = issueUrl(operations.length === 1 ? operations[0] : { action: 'batch', operations });
      if (url.length > 8000) throw Error('O lote está grande. Divida em grupos menores.');
      window.open(url, '_blank', 'noopener,noreferrer');
      onClose();
    } catch (error) { form.querySelector('[role="alert"]').textContent = error.message; }
  };
}
