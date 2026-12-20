import { btn, esc } from './views.js';

export const $ = selector => document.querySelector(selector);
export const modal = $('#modal');
let timer;

/** Route actionable errors into the active dialog where the player can correct them. */
export function notify(message) {
  const host = modal.open ? $('#error') : $('#toast');
  host.textContent = message;
  host.hidden = false;
  clearTimeout(timer);
  if (!modal.open) timer = setTimeout(() => (host.hidden = true), 5000);
}

export function dialog(title, body, large = false) {
  modal.className = large ? 'large' : '';
  modal.innerHTML = `<header class="bar"><h2 id="dialog-title">${esc(title)}</h2>${btn('close', '', 'close', 'ghost', '', 'Close')}</header>${body}<div id="error" role="alert" hidden></div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

export function confirmAction(title, text, label, fn) {
  dialog(
    title,
    `<p>${esc(text)}</p><div class="actions">${btn('close', 'Cancel', '', 'plain')}<button type="button" id="confirm" class="solid">${esc(label)}</button></div>`
  );
  $('#confirm').onclick = async e => {
    e.target.disabled = true;
    try {
      await fn();
      if (e.target.isConnected) modal.close();
    } catch (err) {
      e.target.disabled = false;
      notify(err.message);
    }
  };
}

/** The native host intercepts the download and offers a Windows Save As dialog. */
export function saveFile(filename, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

export function input(key, label, value = '', limit = 100, required = false, area = 0) {
  const common = `name="${key}" maxlength="${limit}" ${required ? 'required' : ''}`;
  return `<label class="field">${esc(label)}${area ? `<textarea ${common} rows="${area}">${esc(value)}</textarea>` : `<input ${common} value="${esc(value)}" ${key === 'level' ? 'inputmode="numeric" pattern="[1-9][0-9]{0,3}"' : ''}>`}</label>`;
}
