import { storeNames } from './product.js?v=20261222a';
import { mountEditor, issueUrl } from './editor.js?v=20261222a';
const ALL = '__all__';
let resolvedDataRoot = null;

const els = {
  categoryFilter: document.getElementById('category-filter'),
  activeFilter: document.getElementById('active-filter'),
  searchInput: document.getElementById('search-input'),
  stats: document.getElementById('manage-stats'),
  tbody: document.getElementById('products-manage-tbody'),
  openAdd: document.getElementById('open-add'),
  modal: document.getElementById('manage-modal'),
  closeModal: document.getElementById('close-manage-modal'),
  form: document.getElementById('manage-form'),
  modalTitle: document.getElementById('manage-modal-title'),
};

const state = {
  products: [],
  categories: [],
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

function normalizeKey(value, fallback = '') {
  const normalized = String(value || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || fallback;
}

function formatCategoryLabel(value) {
  return normalizeKey(value, 'sem-categoria')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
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
        return candidate;
      }
    } catch {
      // Try next candidate.
    }
  }
  throw new Error('Não foi possível localizar products.json.');
}

async function fetchProducts() {
  const dataRoot = await detectDataRoot();
  const response = await fetch(`${dataRoot}/products.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Falha ao carregar products.json (${response.status})`);
  const products = await response.json();
  return Array.isArray(products) ? products : [];
}

function setCategoryFilterOptions() {
  if (!els.categoryFilter) return;
  els.categoryFilter.innerHTML = [
    `<option value="${ALL}">Todas</option>`,
    ...state.categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(formatCategoryLabel(category))}</option>`),
  ].join('');
}

function renderStats() {
  const total = state.products.length;
  const active = state.products.filter((product) => product.is_active).length;
  if (!els.stats) return;
  els.stats.innerHTML = [
    `<span class="stat-pill"><strong>${total}</strong> produtos</span>`,
    `<span class="stat-pill"><strong>${active}</strong> ativos</span>`,
    `<span class="stat-pill"><strong>${state.categories.length}</strong> categorias</span>`,
  ].join('');
}

function currentFilteredProducts() {
  const category = els.categoryFilter?.value || ALL;
  const activeFilter = els.activeFilter?.value || ALL;
  const query = String(els.searchInput?.value || '').trim().toLowerCase();

  return state.products.filter((product) => {
    const productCategory = normalizeKey(product.category, 'sem-categoria');
    if (category !== ALL && productCategory !== category) return false;
    if (activeFilter === 'active' && !product.is_active) return false;
    if (activeFilter === 'inactive' && product.is_active) return false;
    if (!query) return true;
    return [
      product.id,
      product.name,
      product.characteristics,
      product.category,
      product.stores?.join(' '),
      product.required_terms?.join(' '),
      product.preferred_terms?.join(' '),
      product.notes,
    ].join(' ').toLowerCase().includes(query);
  });
}

function renderProductsTable() {
  const rows = currentFilteredProducts().sort((a, b) => a.name.localeCompare(b.name));
  if (!els.tbody) return;
  if (rows.length === 0) {
    els.tbody.innerHTML = '<tr><td colspan="6">Nenhuma intenção para o filtro atual.</td></tr>';
    return;
  }

  els.tbody.innerHTML = rows.map((product) => `
    <tr>
      <td>
        <div class="product-name-cell">
          <strong>${escapeHtml(product.name)}</strong>
          <span class="product-meta">${escapeHtml(product.characteristics || '')}</span>
        </div>
      </td>
      <td>${escapeHtml(formatCategoryLabel(product.category))}</td>
      <td>${escapeHtml((product.stores || []).filter(id => Object.hasOwn(storeNames, id)).map(id => storeNames[id]).join(', ') || (product.stores?.length ? 'Aguardando suporte' : 'Todas'))}</td>
      <td>${escapeHtml((product.required_terms || []).join(', ') || '-')}</td>
      <td><span class="status-pill ${product.is_active ? 'status-ok' : 'status-fallback'}">${product.is_active ? 'Ativo' : 'Inativo'}</span></td>
      <td class="actions-cell">
        <button type="button" class="btn btn-ghost" data-action="edit" data-id="${escapeHtml(product.id)}">Editar</button>
        <button type="button" class="btn btn-ghost" data-action="toggle" data-id="${escapeHtml(product.id)}">${product.is_active ? 'Pausar' : 'Ativar'}</button>
        <button type="button" class="btn btn-danger" data-action="remove" data-id="${escapeHtml(product.id)}">Remover</button>
      </td>
    </tr>
  `).join('');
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

function openModal(mode, product = null, trigger = null) {
  state.lastFocusedElement = trigger instanceof HTMLElement ? trigger : document.activeElement;
  if (els.modal) els.modal.setAttribute('aria-hidden', 'false');
  setModalBackgroundInert(true);
  if (els.modalTitle) els.modalTitle.textContent = mode === 'add' ? 'Adicionar produto' : 'Editar produto';
  mountEditor(els.form, state.products, closeModal, product);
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

function onRemoveProduct(product) {
  if (!window.confirm('Confirmar remoção de ' + product.name + ' pelo GitHub?')) return;
  window.open(issueUrl({ action: 'remove', product_id: product.id, name: product.name }), '_blank', 'noopener,noreferrer');
}

function bindTableActions() {
  els.tbody?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action][data-id]');
    if (!button) return;
    const product = state.products.find((item) => item.id === button.dataset.id);
    if (!product) return;
    if (button.dataset.action === 'toggle') {
      window.open(issueUrl({ action: 'edit', product_id: product.id, is_active: !product.is_active }), '_blank', 'noopener,noreferrer');
    }
    if (button.dataset.action === 'edit') openModal('edit', product, button);
    if (button.dataset.action === 'remove') onRemoveProduct(product);
  });
}

async function init() {
  try {
    state.products = await fetchProducts();
    state.categories = [...new Set(state.products.map((item) => normalizeKey(item.category, 'sem-categoria')))].sort();
    setCategoryFilterOptions();
    renderStats();
    renderProductsTable();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (els.tbody) els.tbody.innerHTML = `<tr><td colspan="6">Erro: ${escapeHtml(message)}</td></tr>`;
  }


}

els.openAdd?.addEventListener('click', (event) => openModal('add', null, event.currentTarget));
document.querySelectorAll('[data-open-manage-add]').forEach((button) => {
  button.addEventListener('click', (event) => openModal('add', null, event.currentTarget));
});
els.closeModal?.addEventListener('click', closeModal);
els.modal?.addEventListener('click', (event) => {
  if (event.target.dataset.closeModal === 'true') closeModal();
});
els.categoryFilter?.addEventListener('change', renderProductsTable);
els.activeFilter?.addEventListener('change', renderProductsTable);
els.searchInput?.addEventListener('input', renderProductsTable);
bindTableActions();

document.addEventListener('keydown', (event) => {
  trapModalFocus(event);
  if (event.key === 'Escape' && modalIsOpen()) closeModal();
});

init();
