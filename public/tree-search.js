import { el, nodeName, nodeStats } from './tree-panel.js';

const maxResults = 24;

function rankNode({ n, name, text }, query) {
  if (String(n.id) === query) return 0;
  if (name === query) return 1;
  if (name.startsWith(query)) return 2;
  if (name.includes(query)) return 3;
  return text.includes(query) ? 4 : -1;
}

/** Index static labels once. Re-evaluate allocation and class eligibility on each search. */
export function createNodeSearch(usable, active) {
  const index = usable.map(n => ({
    n,
    name: nodeName(n).toLowerCase(),
    text: [n.ascendancy, n.type, ...nodeStats(n)].join(' ').toLowerCase()
  }));
  return value => {
    const query = value.trim().toLowerCase().replace(/^#/, '');
    if (!query) return null;
    const matches = [];
    for (const record of index) {
      const rank = rankNode(record, query);
      if (rank < 0) continue;
      const { n } = record;
      matches.push({ n, score: rank * 100 + (active(n.id) ? 0 : 10) + (n.eligible ? 0 : 30) });
    }
    matches.sort((a, b) => a.score - b.score || a.n.id - b.n.id);
    return matches.map(m => m.n);
  };
}

/** Bind the combobox. The canvas highlights all matches, including those beyond the list limit. */
export function bindTreeSearch(panel, plan, focus, { draw, locate, signal }) {
  const { search, results, entry, canvas } = panel;
  const find = createNodeSearch(plan.usable, plan.active);
  let cursor = -1;
  let visible = [];

  function close() {
    results.hidden = true;
    cursor = -1;
    search.setAttribute('aria-expanded', 'false');
    search.removeAttribute('aria-activedescendant');
  }

  function moveCursor(index) {
    if (!visible.length) return;
    cursor = (index + visible.length) % visible.length;
    for (const [i, row] of results.querySelectorAll('button').entries()) {
      row.setAttribute('aria-selected', String(cursor === i));
      if (i === cursor) {
        search.setAttribute('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function update() {
    close();
    results.replaceChildren();
    const matches = find(search.value);
    focus.matches = new Set(matches?.map(n => n.id));
    visible = matches?.slice(0, maxResults) ?? [];
    draw();
    if (!matches) return;
    const count = matches.length;
    const summary = !count
      ? 'No passive matches this search.'
      : count +
        (count === 1 ? ' match' : ' matches') +
        (count > maxResults ? ' · First ' + maxResults + ' shown' : '');
    results.append(el('div', 'pt-muted', summary));
    for (const [i, n] of visible.entries()) {
      const row = entry(n, true);
      row.id = 'pt-result-' + i;
      row.onmousedown = e => e.preventDefault();
      results.append(row);
    }
    results.hidden = false;
    search.setAttribute('aria-expanded', 'true');
    results.scrollTop = 0;
  }

  function navigate(event) {
    const { key } = event;
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      search.value = '';
      update();
      canvas.focus({ preventScroll: true });
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (results.hidden) update();
      moveCursor(
        key === 'ArrowUp' && cursor < 0 ? visible.length - 1 : cursor + (key === 'ArrowDown' ? 1 : -1)
      );
    } else if (key === 'Enter' && visible.length && !results.hidden) {
      event.preventDefault();
      const n = visible[Math.max(cursor, 0)];
      close();
      locate(n);
    }
  }

  const dismissOutside = event => {
    if (!event.target.closest('.pt-search')) close();
  };
  search.addEventListener('input', update, { signal });
  search.addEventListener('focus', update, { signal });
  search.addEventListener('keydown', navigate, { signal });
  document.addEventListener('pointerdown', dismissOutside, { signal });
  document.addEventListener('focusin', dismissOutside, { signal });
  return { close };
}
