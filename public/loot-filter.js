import { esc, btn, fileStatus } from './views.js';
import { filterFor } from './session.js';
import { saveFile, notify } from './dialogs.js';

function lootPriority(t) {
  const [label, ...rest] = t.split(/\s+[—–-]\s+/);
  const marks = {
    'Red triangle': ['weapon', '▲'],
    'Pink star': ['target', '★'],
    'Gold diamond': ['craft', '◆'],
    'Lavender border': ['swap', '▭'],
    'Cyan circle': ['stats', '●'],
    'Blue border': ['armour', '▭']
  };
  if (!Object.hasOwn(marks, label) || !rest.length) return `<li>${esc(t)}</li>`;
  const [key, symbol] = marks[label];
  return `<li><span class="marker ${key}"><i aria-hidden="true">${symbol}</i>${esc(label)}</span><span>${esc(rest.join(' – '))}</span></li>`;
}

/** Keep the file and its save action scoped to this exact build revision and preview. */
export async function mountFilter(host, session, install = false) {
  const b = session.build();
  const version = session.state.version;
  const settings = filterFor(b);
  const serial = String(Number(host.dataset.request || 0) + 1);
  host.dataset.request = serial;
  const current = () =>
    host.isConnected &&
    host.dataset.request === serial &&
    b.id === session.active &&
    version === session.state.version;
  host.setAttribute('aria-busy', 'true');
  host.inert = true;
  try {
    const result = await session.request('filter', { id: b.id, ...settings, version, autoInstall: install });
    if (!current()) return;
    if (result.placement) session.receipts.remember(b, { filter: result.placement });
    const placement = session.receipts.read(b)?.filter;
    const selector = (
      key,
      title
    ) => `<label class="field">${title}<select id="filter-${key}" data-setting="${key}">
      ${Object.entries(result.options[key])
        .map(
          ([k, v]) => `<option value="${esc(k)}" ${settings[key] === k ? 'selected' : ''}>${esc(v)}</option>`
        )
        .join('')}
    </select></label>`;
    const resolved = ['focus', 'stage'].map(k => result.options[k][result[k]] || result[k]).join(' · ');
    const actions =
      (!placement || placement.error
        ? btn('retry-filter', placement ? 'Retry save' : 'Save to PoE2', 'export', 'solid')
        : '') + btn('download-filter', 'Download .filter', 'file');
    host.innerHTML = `<p>${esc(resolved)}. All drops stay visible.</p>
      <div class="filter-controls">${selector('focus', 'Weapon focus')}${selector('stage', 'Progression')}</div>
      <details class="filter-code"><summary>View highlights and file contents</summary>
        <ul class="priorities">${result.priorities.map(lootPriority).join('')}</ul>
        ${result.warnings.map(t => `<p class="hint">${esc(t)}</p>`).join('')}
        <details><summary>${esc(result.filename)}</summary><pre>${esc(result.content)}</pre></details>
      </details>
      <div class="flex wrap">${actions}</div>
      ${placement ? fileStatus({ filter: placement }) : ''}`;
    host.querySelector('[data-act=download-filter]').onclick = () => {
      if (current()) saveFile(result.filename, result.content, 'text/plain');
      else notify('Reopen Export to refresh this preview.');
    };
    const save = host.querySelector('[data-act=retry-filter]');
    if (save)
      save.onclick = () => {
        if (current()) void mountFilter(host, session, true);
        else void mountFilter(host, session);
      };
    host.onchange = async event => {
      const input = event.target;
      if (!input.dataset.setting || !current()) return;
      host.inert = true;
      try {
        await session.act('configure', { options: { [input.dataset.setting]: input.value } });
        if (host.isConnected) {
          await mountFilter(host, session);
          host.querySelector('#' + input.id)?.focus({ preventScroll: true });
        }
      } catch (error) {
        input.value = settings[input.dataset.setting];
        notify(error.message);
      } finally {
        host.inert = false;
      }
    };
  } catch (error) {
    if (current()) {
      host.innerHTML = `<p class="notice failure" role="alert">${esc(error.message)}</p>${btn('preview-filter', 'Retry preview', 'refresh')}`;
      host.querySelector('button').onclick = () => mountFilter(host, session);
    }
  } finally {
    if (host.dataset.request === serial) {
      host.removeAttribute('aria-busy');
      host.inert = false;
    }
  }
}
