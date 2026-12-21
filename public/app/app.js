// BlockGraph — front de l'API (pages et blocs imbriqués).
// Aucun build : ce fichier est chargé tel quel par index.html.

/* ------------------------------------------------------------------ */
/* Client d'API                                                        */
/* ------------------------------------------------------------------ */

// L'application vit dans <racine>/app/ ; l'API dans <racine>/api.
// Fonctionne donc avec `php -S localhost:8000 -t public` comme sous XAMPP
// (http://localhost/blockgraph-api/public/app/).
const API_ROOT = (() => {
  const p = location.pathname;
  const i = p.indexOf('/app/');
  if (i >= 0) return p.slice(0, i);
  return p.endsWith('/app') ? p.slice(0, -4) : '';
})();
const API = API_ROOT + '/api';

// Colle ici l'adresse de ton dépôt GitHub : le lien « Code source » apparaîtra sur l'accueil.
const REPO_URL = '';

class ApiError extends Error {
  constructor(status, data) {
    super(`HTTP ${status}`);
    this.status = status;
    this.data = data;
  }
  get detail() {
    const d = this.data;
    return d?.detail ?? d?.['hydra:description'] ?? d?.description ?? null;
  }
  violations() {
    const v = this.data?.violations;
    if (!Array.isArray(v)) return [];
    return v.map((x) => ({ field: x.propertyPath || '', message: x.message || '' }));
  }
}

async function apiFetch(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/ld+json' };
  if (body !== undefined) {
    headers['Content-Type'] = method === 'PATCH' ? 'application/merge-patch+json' : 'application/ld+json';
  }
  // Les IRI renvoyées par l'API (view.next, @id) contiennent déjà le préfixe.
  const url = path.startsWith(API) ? path : API + path;

  let res;
  try {
    res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, null);
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* corps vide ou non JSON */ }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

const members = (d) => d?.member ?? d?.['hydra:member'] ?? [];
const nextLink = (d) => {
  const v = d?.view ?? d?.['hydra:view'];
  return v?.next ?? v?.['hydra:next'] ?? null;
};

async function loadAll(path) {
  const items = [];
  let next = path;
  for (let guard = 0; next && guard < 100; guard++) {
    const data = await apiFetch(next);
    items.push(...members(data));
    next = nextLink(data);
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Petits outils                                                       */
/* ------------------------------------------------------------------ */

const $ = (sel) => document.querySelector(sel);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  let deferredValue;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value' && tag === 'select') deferredValue = v;
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  if (deferredValue !== undefined) el.value = deferredValue;
  return el;
}

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

function idOf(x) {
  if (x == null) return null;
  if (typeof x === 'object') x = x['@id'] ?? x.id;
  return x == null ? null : String(x).split('/').pop();
}

function slugify(s) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const excerpt = (s, n = 42) => {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

let toastTimer;
function toast(message, isError = false) {
  const el = $('#status');
  el.textContent = message;
  el.classList.toggle('is-error', isError);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), isError ? 6000 : 3500);
}

/* ------------------------------------------------------------------ */
/* Vocabulaire                                                         */
/* ------------------------------------------------------------------ */

const TYPES = [
  ['heading', 'Titre'],
  ['paragraph', 'Paragraphe'],
  ['code', 'Code'],
  ['image', 'Image'],
  ['callout', 'Note'],
];
const VARIANTS = [
  ['info', 'Note'],
  ['warning', 'Attention'],
  ['success', 'Validé'],
  ['danger', 'Danger'],
];
const CONTENT_LABEL = {
  heading: 'Titre',
  paragraph: 'Texte',
  code: 'Code',
  image: 'Légende',
  callout: 'Texte de la note',
};
// Clés de metadata gérées par un champ dédié, selon le type.
const SPECIFIC_KEYS = {
  heading: ['level'],
  paragraph: [],
  code: ['language'],
  image: ['url', 'alt'],
  callout: ['variant'],
};
const META_LABEL = {
  director: 'Réalisateur',
  year: 'Année',
  title: 'Titre',
  location: 'Lieu',
  source: 'Source',
  author: 'Auteur',
  date: 'Date',
  address: 'Adresse',
};
const FIELD_LABEL = {
  parent: 'Emplacement',
  page: 'Page',
  metadata: 'Informations',
  content: 'Texte',
  position: 'Position',
  title: 'Titre',
  slug: 'Adresse',
  type: 'Type',
};

const metaLabel = (k) => META_LABEL[k] ?? (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '));
const metaValue = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));

/* ------------------------------------------------------------------ */
/* État et arbre                                                       */
/* ------------------------------------------------------------------ */

const state = {
  apiOk: null,       // null = inconnu, true/false après le premier appel
  pages: [],
  page: null,
  blocks: [],
  tree: { roots: [], nodes: new Map(), depth: 0 },
  status: 'home',    // home | loading | ready | error | missing
  allBlocks: null,   // tous les blocs, pour le plan de l'accueil (null = à charger, false = échec)
  collapsed: new Set(),
  focusId: null,
};
let routeToken = 0;

function normalizeMetadata(m) {
  // PHP encode un tableau vide en [] : on veut toujours un objet.
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}

function buildTree(blocks) {
  const nodes = new Map();
  for (const b of blocks) {
    nodes.set(String(b.id), { ...b, id: String(b.id), metadata: normalizeMetadata(b.metadata), kids: [] });
  }
  const roots = [];
  for (const n of nodes.values()) {
    const pid = idOf(n.parent);
    const parent = pid ? nodes.get(pid) : null;
    n.parentId = parent ? pid : null;
    (parent ? parent.kids : roots).push(n);
  }
  const order = (a, b) => (a.position - b.position) || (Number(a.id) - Number(b.id));
  let depthMax = 0;
  const walk = (list, prefix, depth, parentNode) => {
    list.sort(order);
    list.forEach((n, i) => {
      n.num = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      n.depth = depth;
      n.parentNode = parentNode;
      depthMax = Math.max(depthMax, depth + 1);
      walk(n.kids, n.num, depth + 1, n);
    });
  };
  walk(roots, '', 0, null);
  return { roots, nodes, depth: depthMax };
}

function* descendants(n) {
  for (const k of n.kids) {
    yield k;
    yield* descendants(k);
  }
}

const siblingsOf = (n) => (n.parentNode ? n.parentNode.kids : state.tree.roots);

function setBlocks(blocks) {
  state.blocks = blocks;
  state.tree = buildTree(blocks);
}

/* ------------------------------------------------------------------ */
/* Chargement                                                          */
/* ------------------------------------------------------------------ */

async function refreshPages() {
  try {
    state.pages = await loadAll('/pages');
    state.apiOk = true;
    state.allBlocks = null;
  } catch (e) {
    state.apiOk = false;
    state.pages = [];
    state.pagesError = e;
  }
  renderSide();
}

async function reloadBlocks() {
  const y = window.scrollY;
  setBlocks(await loadAll(`/blocks?page.id=${state.page.id}`));
  state.allBlocks = null;
  state.status = 'ready';
  renderMain();
  window.scrollTo(0, y);
  $('#main').focus({ preventScroll: true });
}

async function route() {
  const token = ++routeToken;
  const m = location.hash.match(/^#\/pages\/(\d+)(?:\/(\d+))?/);

  if (!state.apiOk) {
    state.page = null;
    state.status = 'error';
    renderSide();
    renderMain();
    return;
  }

  // Accueil : le plan a besoin de tous les blocs.
  if (!m) {
    state.page = null;
    state.status = 'home';
    document.title = 'BlockGraph';
    renderSide();
    renderMain();
    if (state.allBlocks === null) {
      try {
        const all = await loadAll('/blocks');
        if (token !== routeToken) return;
        state.allBlocks = all;
      } catch {
        if (token !== routeToken) return;
        state.allBlocks = false;
      }
      renderMain();
    }
    return;
  }

  const page = state.pages.find((p) => String(p.id) === m[1]);
  if (!page) {
    state.page = null;
    state.status = 'missing';
    renderSide();
    renderMain();
    return;
  }

  state.page = page;
  state.focusId = m[2] ?? null;
  state.status = 'loading';
  document.title = `${page.title} - BlockGraph`;
  renderSide();
  renderMain();
  try {
    const blocks = await loadAll(`/blocks?page.id=${page.id}`);
    if (token !== routeToken) return;
    setBlocks(blocks);
    state.status = 'ready';
  } catch (e) {
    if (token !== routeToken) return;
    state.status = 'error';
    state.blocksError = e;
  }
  renderMain();
  applyFocus();
}

// Arrivée sur un bloc précis (depuis le plan) : on déplie ses ancêtres, on le centre, on le repère.
function applyFocus() {
  const id = state.focusId;
  if (!id) return;
  state.focusId = null;
  const n = state.tree.nodes.get(id);
  if (!n) return;
  let reopened = false;
  for (let a = n.parentNode; a; a = a.parentNode) reopened = state.collapsed.delete(a.id) || reopened;
  if (reopened) renderMain();
  const body = document.querySelector(`li[data-id="${id}"] > .body`);
  if (!body) return;
  body.scrollIntoView({ block: 'center' });
  body.classList.add('is-focus');
  setTimeout(() => body.classList.remove('is-focus'), 2600);
}

/* ------------------------------------------------------------------ */
/* Rendu : colonne des pages                                           */
/* ------------------------------------------------------------------ */

function renderSide() {
  const mark = document.querySelector('.wordmark');
  if (state.status === 'home') mark.setAttribute('aria-current', 'page');
  else mark.removeAttribute('aria-current');

  const list = $('#page-list');
  list.replaceChildren(
    ...state.pages.map((p) =>
      h('li', {},
        h('a', {
          href: `#/pages/${p.id}`,
          'aria-current': state.page && state.page.id === p.id ? 'page' : null,
        },
          h('span', { class: 'p-title' }, p.title),
          h('span', { class: 'p-slug' }, `/${p.slug}`),
        ),
      ),
    ),
  );

  const conn = $('#conn');
  conn.classList.toggle('is-down', state.apiOk === false);
  if (state.apiOk === null) conn.textContent = 'Connexion à l’API…';
  else if (state.apiOk) conn.textContent = `API : ${location.host}${API}`;
  else conn.textContent = state.pagesError?.status ? 'API en erreur' : 'API injoignable';
}

/* ------------------------------------------------------------------ */
/* Rendu : zone principale                                             */
/* ------------------------------------------------------------------ */

function renderMain() {
  const main = $('#main');

  if (state.status === 'error') {
    main.replaceChildren(errorView());
    return;
  }
  if (state.status === 'missing') {
    main.replaceChildren(
      h('section', { class: 'notice' },
        h('h1', {}, 'Page introuvable'),
        h('p', {}, 'Cette adresse ne correspond à aucune page. Elle a peut-être été supprimée.'),
        h('a', { class: 'btn', href: '#/' }, 'Retour au plan'),
      ),
    );
    return;
  }
  if (state.status === 'home' || !state.page) {
    main.replaceChildren(homeView());
    return;
  }
  if (state.status === 'loading') {
    main.replaceChildren(pageHead(), h('p', { class: 'tree-empty' }, 'Chargement des blocs…'));
    return;
  }
  main.replaceChildren(pageHead(), treeTools(), treeView());
}

function errorView() {
  const e = state.apiOk === false ? state.pagesError : state.blocksError;
  const unreachable = !e || e.status === 0;
  return h('section', { class: 'notice' },
    h('h1', {}, unreachable ? 'L’API ne répond pas' : 'L’API a renvoyé une erreur'),
    unreachable
      ? h('p', {},
          'Le serveur Symfony n’est pas joignable à l’adresse ',
          h('code', {}, `${location.host}${API}`),
          '. Lancez-le, par exemple avec ',
          h('code', {}, 'php -S localhost:8000 -t public'),
          ', puis réessayez.')
      : h('p', {}, `Réponse ${e.status}. ${e.detail ?? 'Consultez les logs de Symfony (var/log) pour le détail.'}`),
    h('button', { type: 'button', class: 'btn btn-primary', onclick: retry }, 'Réessayer'),
  );
}

async function retry() {
  await refreshPages();
  route();
}

const LINE_COLORS = ['var(--l0)', 'var(--l1)', 'var(--l2)', 'var(--l3)', 'var(--l4)'];

function stationLabel(n) {
  switch (n.type) {
    case 'heading': return n.content;
    case 'code': return `Code ${n.metadata.language ?? ''}`.trim();
    case 'image': return excerpt(n.content, 26) || 'Image';
    default: return excerpt(n.content, 26);
  }
}

// Une ligne par page, une station par bloc de tête (racines et leurs enfants directs).
function networkMap() {
  if (state.allBlocks === null) return h('p', { class: 'map-help' }, 'Chargement du plan…');
  if (state.allBlocks === false) return h('p', { class: 'map-help' }, 'Le plan n’a pas pu être chargé. Les pages restent accessibles à gauche.');

  const byPage = new Map();
  for (const b of state.allBlocks) {
    const pid = idOf(b.page);
    if (!byPage.has(pid)) byPage.set(pid, []);
    byPage.get(pid).push(b);
  }

  return h('ol', { class: 'net' }, ...state.pages.map((p, i) => {
    const tree = buildTree(byPage.get(String(p.id)) ?? []);
    const stations = [];
    const walk = (list, depth) => {
      for (const n of list) {
        stations.push(n);
        if (depth < 1) walk(n.kids, depth + 1);
      }
    };
    walk(tree.roots, 0);
    const shown = stations.slice(0, 7);
    const rest = stations.length - shown.length;

    return h('li', { class: 'net-line', style: `--c: ${LINE_COLORS[i % LINE_COLORS.length]}` },
      h('a', { class: 'net-pill', href: `#/pages/${p.id}` }, p.title),
      shown.length
        ? h('ol', { class: 'stations' },
            ...shown.map((n) => h('li', { class: n.depth === 0 ? 'st st-root' : 'st' },
              h('a', { href: `#/pages/${p.id}/${n.id}` }, stationLabel(n)))),
            rest > 0 ? h('li', { class: 'st st-more' }, h('a', { href: `#/pages/${p.id}` }, `+ ${rest} autres`)) : null,
          )
        : h('p', { class: 'net-empty' }, 'Aucun bloc pour l’instant.'),
    );
  }));
}

function homeView() {
  const none = state.pages.length === 0;
  const nb = Array.isArray(state.allBlocks) ? state.allBlocks.length : null;

  return h('div', { class: 'home' },
    h('h1', {}, 'Des pages faites de blocs'),
    h('p', { class: 'lead' },
      'BlockGraph range chaque page en arbre : un titre, des paragraphes, du code, des images, et sous chacun d’eux d’autres blocs, aussi profond qu’il faut. Tout ce que vous voyez ici est lu depuis l’API.'),
    h('div', { class: 'home-actions' },
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => openPageDialog(null) }, 'Nouvelle page'),
      h('a', { class: 'btn btn-ghost', href: API, target: '_blank', rel: 'noopener' }, 'Documentation de l’API'),
      REPO_URL ? h('a', { class: 'btn btn-ghost', href: REPO_URL, target: '_blank', rel: 'noopener' }, 'Code source') : null,
    ),

    none
      ? h('p', { class: 'map-help' }, 'Aucune page pour l’instant. Créez la première, puis ajoutez-y des blocs.')
      : h('section', { 'aria-labelledby': 'plan-title' },
          h('h2', { id: 'plan-title', class: 'map-title' }, 'Plan des pages'),
          h('p', { class: 'map-help' }, 'Une ligne par page, une station par bloc de tête. Cliquez une station pour y aller.'),
          networkMap(),
          nb !== null ? h('p', { class: 'net-count' }, `${plural(state.pages.length, 'page')}, ${plural(nb, 'bloc')}.`) : null,
        ),

    h('dl', { class: 'spec' },
      h('div', {}, h('dt', {}, 'Un type par bloc'),
        h('dd', {}, 'Titre, paragraphe, code, image ou note. Chaque type vérifie ce qu’on lui envoie : une image sans adresse ou un bloc de code sans langage sont refusés.')),
      h('div', {}, h('dt', {}, 'Pas de boucle'),
        h('dd', {}, 'Un bloc ne peut ni devenir son propre ancêtre, ni se ranger sous une autre page. L’API répond par une erreur 422 et dit pourquoi.')),
      h('div', {}, h('dt', {}, 'Rien d’orphelin'),
        h('dd', {}, 'Supprimer un bloc supprime ses sous-blocs, supprimer une page supprime tous ses blocs. L’ordre des frères se règle en montant ou en descendant un bloc.')),
    ),
    h('p', { class: 'stack' }, 'Côté serveur : Symfony 8, API Platform 5 et MariaDB.'),
  );
}

function pageHead() {
  const n = state.blocks.length;
  const meta = state.status === 'ready'
    ? n === 0
      ? 'Aucun bloc'
      : `${plural(n, 'bloc')} sur ${state.tree.depth} niveau${state.tree.depth > 1 ? 'x' : ''}`
    : '';
  return h('header', { class: 'page-head' },
    h('div', {},
      h('a', { class: 'back', href: '#/' }, 'Plan des pages'),
      h('h1', {}, state.page.title),
      h('p', { class: 'page-meta' }, h('b', {}, `/${state.page.slug}`), meta ? `, ${meta}` : ''),
    ),
    h('div', { class: 'page-tools' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => openPageDialog(state.page) }, 'Renommer'),
      h('button', { type: 'button', class: 'btn btn-danger', onclick: deletePage }, 'Supprimer la page'),
    ),
  );
}

function foldables() {
  return [...state.tree.nodes.values()].filter((n) => n.kids.length);
}

function toggleFold(n) {
  if (state.collapsed.has(n.id)) state.collapsed.delete(n.id);
  else state.collapsed.add(n.id);
  const y = window.scrollY;
  renderMain();
  window.scrollTo(0, y);
}

function foldAll() {
  const nodes = foldables();
  const allFolded = nodes.every((n) => state.collapsed.has(n.id));
  if (allFolded) nodes.forEach((n) => state.collapsed.delete(n.id));
  else nodes.forEach((n) => state.collapsed.add(n.id));
  const y = window.scrollY;
  renderMain();
  window.scrollTo(0, y);
}

function treeTools() {
  const nodes = foldables();
  const allFolded = nodes.length > 0 && nodes.every((n) => state.collapsed.has(n.id));
  return h('div', { class: 'tree-tools' },
    h('button', { type: 'button', class: 'btn btn-primary', onclick: () => openBlockDialog({}) }, 'Ajouter un bloc'),
    nodes.length ? h('button', { type: 'button', class: 'act', onclick: foldAll }, allFolded ? 'Tout déplier' : 'Tout replier') : null,
  );
}

function treeView() {
  if (!state.tree.roots.length) {
    return h('p', { class: 'tree-empty' }, 'Cette page est vide. Un bon début : un titre, puis un paragraphe dessous.');
  }
  return h('div', {},
    h('ol', { class: 'tree' }, ...state.tree.roots.map(blockItem)),
    h('div', { class: 'tree-foot' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => openBlockDialog({}) }, 'Ajouter un bloc'),
    ),
  );
}

const headingLevel = (n) => Math.min(6, Math.max(1, Number(n.metadata.level) || 2));

function blockItem(n) {
  const folded = n.kids.length > 0 && state.collapsed.has(n.id);
  const showKids = n.kids.length > 0 && !folded;

  const classes = [];
  if (showKids) classes.push('has-children');
  if (n.type === 'heading') classes.push(`lv${headingLevel(n)}`);

  const hidden = folded ? [...descendants(n)].length : 0;

  const li = h('li', { class: classes.join(' '), dataset: { id: n.id, depth: String(n.depth % 5), type: n.type } },
    h('div', { class: 'body' },
      blockContent(n),
      extraFiche(n),
      h('span', { class: 'num', 'aria-hidden': 'true' }, n.num),
      folded
        ? h('p', { class: 'fold-note' },
            `${plural(hidden, 'sous-bloc')} replié${hidden > 1 ? 's' : ''}. `,
            h('button', { type: 'button', class: 'act', 'aria-label': `Déplier le bloc ${n.num}`, onclick: () => toggleFold(n) }, 'Déplier'))
        : null,
      blockActions(n),
    ),
  );
  if (showKids) li.append(h('ol', { class: 'children' }, ...n.kids.map(blockItem)));
  return li;
}

function extrasOf(n) {
  const known = SPECIFIC_KEYS[n.type] ?? [];
  return Object.entries(n.metadata).filter(([k]) => !known.includes(k));
}

function fiche(entries, loose = false) {
  return h('dl', { class: loose ? 'fiche is-loose' : 'fiche' },
    ...entries.flatMap(([k, v]) => [h('dt', {}, metaLabel(k)), h('dd', {}, metaValue(v))]),
  );
}

// Les informations libres des blocs autres que les notes s'affichent sous le contenu.
function extraFiche(n) {
  if (n.type === 'callout') return null;
  const entries = extrasOf(n);
  return entries.length ? fiche(entries, true) : null;
}

function blockContent(n) {
  const m = n.metadata;
  switch (n.type) {
    case 'heading':
      return h(`h${Math.min(6, headingLevel(n) + 1)}`, { class: 'b-heading' }, n.content);

    case 'code':
      return h('figure', { class: 'b-code' },
        h('figcaption', {}, m.language || 'code'),
        h('pre', {}, h('code', {}, n.content)),
      );

    case 'image': {
      const url = typeof m.url === 'string' && /^https?:\/\//i.test(m.url) ? m.url : null;
      const fig = h('figure', { class: 'b-image' });
      const missing = () => h('div', { class: 'img-missing' }, `L’image ne se charge pas. Vérifiez l’adresse : ${m.url ?? '(aucune)'}`);
      if (url) {
        const img = h('img', { src: url, alt: m.alt || n.content || '', loading: 'lazy' });
        img.addEventListener('error', () => img.replaceWith(missing()), { once: true });
        fig.append(img);
      } else {
        fig.append(missing());
      }
      if (n.content) fig.append(h('figcaption', {}, n.content));
      return fig;
    }

    case 'callout': {
      const variant = VARIANTS.find(([v]) => v === m.variant) ?? VARIANTS[0];
      const entries = extrasOf(n);
      return h('aside', { class: `b-callout v-${variant[0]}` },
        h('span', { class: 'c-label' }, variant[1]),
        h('p', { class: 'c-text' }, n.content),
        entries.length ? fiche(entries) : null,
      );
    }

    default:
      return h('p', { class: 'b-text' }, n.content);
  }
}

function blockActions(n) {
  const sibs = siblingsOf(n);
  const i = sibs.indexOf(n);
  const ref = `le bloc ${n.num}`;
  return h('div', { class: 'actions' },
    h('button', { type: 'button', class: 'act', 'aria-label': `Modifier ${ref}`, onclick: () => openBlockDialog({ block: n }) }, 'Modifier'),
    n.kids.length && !state.collapsed.has(n.id)
      ? h('button', { type: 'button', class: 'act', 'aria-label': `Replier le bloc ${n.num}`, onclick: () => toggleFold(n) }, 'Replier')
      : null,
    h('button', { type: 'button', class: 'act', 'aria-label': `Ajouter un sous-bloc au bloc ${n.num}`, onclick: () => openBlockDialog({ parentId: n.id }) }, 'Ajouter un sous-bloc'),
    h('button', { type: 'button', class: 'act', 'aria-label': `Monter ${ref}`, disabled: i === 0, onclick: () => moveBlock(n, -1) }, 'Monter'),
    h('button', { type: 'button', class: 'act', 'aria-label': `Descendre ${ref}`, disabled: i === sibs.length - 1, onclick: () => moveBlock(n, 1) }, 'Descendre'),
    h('button', { type: 'button', class: 'act act-danger', 'aria-label': `Supprimer ${ref}`, onclick: () => deleteBlock(n) }, 'Supprimer'),
  );
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function reportFailure(e) {
  if (e instanceof ApiError && e.status === 0) toast('L’API ne répond pas.', true);
  else if (e instanceof ApiError && e.status === 422) {
    const v = e.violations()[0];
    toast(v ? v.message : 'Les données sont refusées par l’API.', true);
  } else if (e instanceof ApiError && e.status === 404) toast('Cet élément n’existe plus. La page va se recharger.', true);
  else toast('L’action a échoué.', true);
}

async function moveBlock(n, dir) {
  const sibs = siblingsOf(n);
  const i = sibs.indexOf(n);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return;
  const order = sibs.slice();
  [order[i], order[j]] = [order[j], order[i]];
  try {
    // On renumérote les frères de 0 à n-1 : pas de doublon, pas de trou.
    for (let k = 0; k < order.length; k++) {
      if (order[k].position !== k) {
        await apiFetch(`/blocks/${order[k].id}`, { method: 'PATCH', body: { position: k } });
      }
    }
    await reloadBlocks();
    toast('Ordre enregistré.');
  } catch (e) {
    reportFailure(e);
    if (e.status === 404) route();
  }
}

async function deleteBlock(n) {
  const sub = [...descendants(n)].length;
  const ok = await confirmAction({
    title: `Supprimer le bloc ${n.num} ?`,
    body: sub
      ? `« ${excerpt(n.content, 60)} » sera supprimé avec ses ${plural(sub, 'sous-bloc')}. Cette action est définitive.`
      : `« ${excerpt(n.content, 60)} » sera supprimé. Cette action est définitive.`,
    confirm: 'Supprimer',
  });
  if (!ok) return;
  try {
    await apiFetch(`/blocks/${n.id}`, { method: 'DELETE' });
    await reloadBlocks();
    toast('Bloc supprimé.');
  } catch (e) {
    reportFailure(e);
    if (e.status === 404) route();
  }
}

async function deletePage() {
  const p = state.page;
  const count = state.blocks.length;
  const ok = await confirmAction({
    title: `Supprimer la page « ${p.title} » ?`,
    body: count
      ? `Ses ${plural(count, 'bloc')} seront supprimés avec elle. Cette action est définitive.`
      : 'Cette action est définitive.',
    confirm: 'Supprimer la page',
  });
  if (!ok) return;
  try {
    await apiFetch(`/pages/${p.id}`, { method: 'DELETE' });
    await refreshPages();
    toast('Page supprimée.');
    location.hash = '#/';
  } catch (e) {
    reportFailure(e);
  }
}

/* ------------------------------------------------------------------ */
/* Dialogues                                                           */
/* ------------------------------------------------------------------ */

function confirmAction({ title, body, confirm }) {
  return new Promise((resolve) => {
    const dlg = $('#confirm-dialog');
    let done = false;

    const finish = (value) => {
      if (done) return;
      done = true;
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(value);
    };
    // Échap ou clic hors de la boîte. Un événement « close » tardif d'une boîte précédente
    // arrive quand celle-ci est déjà rouverte : on l'ignore.
    function onClose() {
      if (dlg.open) return;
      finish(false);
    }

    const cancel = h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => finish(false) }, 'Annuler');
    const ok = h('button', { type: 'button', class: 'btn btn-danger', onclick: () => finish(true) }, confirm);
    dlg.replaceChildren(
      h('div', { class: 'dlg' },
        h('h2', { id: 'confirm-dialog-title' }, title),
        h('p', {}, body),
        h('div', { class: 'dlg-actions' }, cancel, ok),
      ),
    );
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    cancel.focus();
  });
}

function showApiErrors(box, err, lead) {
  box.replaceChildren();
  if (err instanceof ApiError && err.status === 422) {
    const items = err.violations();
    box.append(h('p', {}, lead));
    if (items.length) {
      box.append(h('ul', {}, ...items.map((v) => h('li', {}, FIELD_LABEL[v.field] ? `${FIELD_LABEL[v.field]} : ${v.message}` : v.message))));
    } else if (err.detail) {
      box.append(h('ul', {}, h('li', {}, err.detail)));
    }
  } else if (err instanceof ApiError && err.status === 0) {
    box.append(h('p', {}, 'L’API ne répond pas. Vérifiez que le serveur Symfony est lancé.'));
  } else if (err instanceof ApiError && err.status === 404) {
    box.append(h('p', {}, 'Cet élément n’existe plus. Fermez cette fenêtre : la page va se recharger.'));
  } else {
    box.append(h('p', {}, `L’API a répondu par une erreur${err?.status ? ` ${err.status}` : ''}.`));
    if (err?.detail) box.append(h('ul', {}, h('li', {}, err.detail)));
  }
  box.scrollIntoView({ block: 'nearest' });
}

function field(labelText, control, hint) {
  const id = control.id || `f-${Math.random().toString(36).slice(2, 8)}`;
  control.id = id;
  return h('div', { class: 'field' },
    h('label', { htmlFor: id }, labelText),
    control,
    hint ? h('p', { class: 'hint' }, hint) : null,
  );
}

/* ----- Page : création et renommage ----- */

function openPageDialog(page) {
  const dlg = $('#page-dialog');
  const editing = Boolean(page);
  let slugTouched = editing;

  const errors = h('div', { class: 'form-errors', role: 'alert' });
  const title = h('input', { type: 'text', name: 'title', required: true, autocomplete: 'off', value: page?.title ?? '' });
  const slug = h('input', {
    type: 'text', name: 'slug', required: true, autocomplete: 'off',
    pattern: '[a-z0-9]+(-[a-z0-9]+)*', value: page?.slug ?? '',
  });

  title.addEventListener('input', () => { if (!slugTouched) slug.value = slugify(title.value); });
  slug.addEventListener('input', () => { slugTouched = true; });

  const form = h('form', {},
    h('h2', { id: 'page-dialog-title' }, editing ? 'Renommer la page' : 'Nouvelle page'),
    field('Titre', title),
    field('Adresse', slug, 'Lettres minuscules, chiffres et tirets. Elle doit être unique.'),
    errors,
    h('div', { class: 'dlg-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dlg.close() }, 'Annuler'),
      h('button', { type: 'submit', class: 'btn btn-primary' }, editing ? 'Enregistrer' : 'Créer la page'),
    ),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errors.replaceChildren();
    const body = { title: title.value.trim(), slug: slug.value.trim() };
    try {
      let saved;
      if (editing) saved = await apiFetch(`/pages/${page.id}`, { method: 'PATCH', body });
      else saved = await apiFetch('/pages', { method: 'POST', body });
      dlg.close();
      await refreshPages();
      const id = idOf(saved) ?? page?.id;
      toast(editing ? 'Page enregistrée.' : 'Page créée.');
      if (location.hash === `#/pages/${id}`) route();
      else location.hash = `#/pages/${id}`;
    } catch (err) {
      showApiErrors(errors, err, editing ? 'La page n’a pas été enregistrée.' : 'La page n’a pas été créée.');
    }
  });

  dlg.replaceChildren(h('div', { class: 'dlg' }, form));
  dlg.showModal();
  title.focus();
}

/* ----- Bloc : création et modification ----- */

function parentChoices(exclude) {
  const skip = new Set();
  if (exclude) {
    skip.add(exclude.id);
    for (const d of descendants(exclude)) skip.add(d.id);
  }
  const out = [['', 'Racine de la page']];
  const walk = (list) => {
    for (const n of list) {
      if (skip.has(n.id)) continue;
      out.push([n.id, `${'\u00a0\u00a0'.repeat(n.depth)}${n.num}  ${excerpt(n.content) || '(sans texte)'}`]);
      walk(n.kids);
    }
  };
  walk(state.tree.roots);
  return out;
}

const siblingCount = (parentId) =>
  parentId ? (state.tree.nodes.get(parentId)?.kids.length ?? 0) : state.tree.roots.length;

function openBlockDialog({ block = null, parentId = null }) {
  const dlg = $('#block-dialog');
  const editing = Boolean(block);
  const m = block?.metadata ?? {};

  const draft = {
    type: block?.type ?? 'paragraph',
    parentId: editing ? (block.parentId ?? '') : (parentId ?? ''),
    position: editing ? block.position : siblingCount(parentId),
    content: block?.content ?? '',
    level: m.level ?? 2,
    language: m.language ?? '',
    url: m.url ?? '',
    alt: m.alt ?? '',
    variant: m.variant ?? 'info',
    extra: '',
  };
  const initialExtras = Object.fromEntries(
    Object.entries(m).filter(([k]) => !(SPECIFIC_KEYS[draft.type] ?? []).includes(k)),
  );
  if (Object.keys(initialExtras).length) draft.extra = JSON.stringify(initialExtras, null, 2);

  const errors = h('div', { class: 'form-errors', role: 'alert' });
  const fields = h('div', {});

  const typeSelect = h('select', { name: 'type', value: draft.type },
    ...TYPES.map(([v, l]) => h('option', { value: v }, l)));
  typeSelect.addEventListener('change', () => { draft.type = typeSelect.value; renderFields(); });

  function renderFields() {
    const parentSelect = h('select', { name: 'parent', value: draft.parentId },
      ...parentChoices(block).map(([v, l]) => h('option', { value: v }, l)));
    const position = h('input', { type: 'number', name: 'position', min: 0, step: 1, required: true, value: String(draft.position) });
    parentSelect.addEventListener('change', () => {
      draft.parentId = parentSelect.value;
      draft.position = siblingCount(draft.parentId);
      position.value = String(draft.position);
    });
    position.addEventListener('input', () => { draft.position = position.value; });

    const content = h('textarea', {
      name: 'content', required: true, rows: 5,
      class: draft.type === 'code' ? 'is-code' : '',
    }, draft.content);
    content.spellcheck = draft.type !== 'code';
    content.addEventListener('input', () => { draft.content = content.value; });

    const extra = h('textarea', { name: 'extra', rows: 4, class: 'is-code', placeholder: '{ "director": "Leos Carax", "year": 1991 }' }, draft.extra);
    extra.spellcheck = false;
    extra.addEventListener('input', () => { draft.extra = extra.value; });

    fields.replaceChildren(
      h('div', { class: 'row' },
        field('Placé sous', parentSelect),
        field('Position', position, 'La position 0 passe en premier.'),
      ),
      field(CONTENT_LABEL[draft.type], content,
        draft.type === 'image' ? 'Sert aussi de texte alternatif si vous n’en précisez pas.' : null),
      ...typeFields(),
      h('details', { class: 'more', open: Boolean(draft.extra) },
        h('summary', {}, 'Autres informations'),
        field('Informations libres, au format JSON', extra,
          'Affichées en fiche sous le bloc : un réalisateur, une année, un lieu.'),
      ),
    );
  }

  function typeFields() {
    const bind = (el, key) => { el.addEventListener('input', () => { draft[key] = el.value; }); return el; };
    switch (draft.type) {
      case 'heading':
        return [field('Niveau du titre',
          bind(h('select', { name: 'level', value: String(draft.level) },
            ...[1, 2, 3, 4, 5, 6].map((n) => h('option', { value: String(n) }, String(n)))), 'level'),
          '1 est le plus grand.')];
      case 'code':
        return [field('Langage',
          bind(h('input', { type: 'text', name: 'language', required: true, autocomplete: 'off', placeholder: 'php', value: draft.language }), 'language'),
          'Affiché au-dessus du code.')];
      case 'image':
        return [
          field('Adresse de l’image',
            bind(h('input', { type: 'url', name: 'url', required: true, placeholder: 'https://', value: draft.url }), 'url')),
          field('Texte alternatif',
            bind(h('input', { type: 'text', name: 'alt', autocomplete: 'off', value: draft.alt }), 'alt')),
        ];
      case 'callout':
        return [field('Ton de la note',
          bind(h('select', { name: 'variant', value: draft.variant },
            ...VARIANTS.map(([v, l]) => h('option', { value: v }, l))), 'variant'))];
      default:
        return [];
    }
  }

  function specificMetadata() {
    switch (draft.type) {
      case 'heading': return { level: Number(draft.level) };
      case 'code': return { language: draft.language.trim() };
      case 'image': return { url: draft.url.trim(), ...(draft.alt.trim() ? { alt: draft.alt.trim() } : {}) };
      case 'callout': return { variant: draft.variant };
      default: return {};
    }
  }

  const form = h('form', {},
    h('h2', { id: 'block-dialog-title' },
      editing ? `Modifier le bloc ${block.num}` : parentId ? 'Ajouter un sous-bloc' : 'Ajouter un bloc'),
    field('Type', typeSelect),
    fields,
    errors,
    h('div', { class: 'dlg-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dlg.close() }, 'Annuler'),
      h('button', { type: 'submit', class: 'btn btn-primary' }, editing ? 'Enregistrer' : 'Ajouter le bloc'),
    ),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errors.replaceChildren();

    let extra = {};
    if (draft.extra.trim()) {
      try {
        extra = JSON.parse(draft.extra);
        if (extra === null || typeof extra !== 'object' || Array.isArray(extra)) throw new Error('not an object');
      } catch {
        errors.append(
          h('p', {}, 'Les informations libres ne sont pas un objet JSON valide.'),
          h('ul', {}, h('li', {}, 'Exemple : { "director": "Leos Carax", "year": 1991 }')),
        );
        return;
      }
    }

    const body = {
      type: draft.type,
      content: draft.content,
      position: Number(draft.position),
      parent: draft.parentId ? state.tree.nodes.get(draft.parentId)['@id'] : null,
      metadata: { ...extra, ...specificMetadata() },
    };

    try {
      if (editing) {
        await apiFetch(`/blocks/${block.id}`, { method: 'PATCH', body });
      } else {
        body.page = state.page['@id'];
        await apiFetch('/blocks', { method: 'POST', body });
      }
      dlg.close();
      await reloadBlocks();
      toast(editing ? 'Bloc enregistré.' : 'Bloc ajouté.');
    } catch (err) {
      showApiErrors(errors, err, editing ? 'Le bloc n’a pas été enregistré.' : 'Le bloc n’a pas été ajouté.');
      if (err instanceof ApiError && err.status === 404) {
        dlg.addEventListener('close', route, { once: true });
      }
    }
  });

  renderFields();
  dlg.replaceChildren(h('div', { class: 'dlg' }, form));
  dlg.showModal();
  typeSelect.focus();
}

/* ------------------------------------------------------------------ */
/* Démarrage                                                           */
/* ------------------------------------------------------------------ */

$('#new-page').addEventListener('click', () => openPageDialog(null));
$('#confirm-dialog').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close('cancel');
});
window.addEventListener('hashchange', route);

(async function init() {
  renderSide();
  await refreshPages();
  route();
})();
