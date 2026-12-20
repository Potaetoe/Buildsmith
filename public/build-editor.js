import { btn, esc, fields } from './views.js';
import { $, dialog, input, modal, notify, saveFile } from './dialogs.js';

const formEnd = label =>
  `<div class="actions">${btn('close', 'Cancel', '', 'plain')}<button class="solid">${esc(label)}</button></div></form>`;

/** Edit Buildsmith fields independently of the read-only PoB2 snapshot. */
export function editBuild(session, onSaved, create, key) {
  const b = create ? {} : session.build();
  const cols = (a, b) => `<div class="cols">${a}${b}</div>`;
  dialog(
    create ? 'New build' : 'Edit build',
    `<form id="editor" data-new="${create}">${input('name', 'Build name', b.name, 100, true)}
 <input type="hidden" name="game" value="Path of Exile 2">
 ${cols(input('patch', 'Patch / league', b.patch, 80), input('level', 'Level', b.level, 4))}
 ${input('className', 'Class / ascendancy', b.className, 12000)}
 ${input('goal', 'Goal', b.goal, 12000, false, 2)}
 ${
   create
     ? '<p class="hint">Once saved, add skills and gear or import another player’s setup under Tools → Sources.</p>'
     : ['skills', 'gear', 'rotation', 'passives', 'notes']
         .map(k => input(k, fields[k], b[k], 12000, false, k === 'rotation' ? 2 : 3))
         .join('')
 }
 ${formEnd(create ? 'Create build' : 'Save build')}`,
    true
  );
  if (key) $('#editor [name="' + key + '"]')?.focus();

  $('#editor').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    form.inert = true;
    try {
      await session.act(create ? 'new' : 'edit', { build: data });
      modal.close();
      onSaved();
      notify('Build saved.');
    } catch (error) {
      notify(error.message);
    } finally {
      form.inert = false;
    }
  };
}

export function downloadBuild(b, json) {
  const profile = Object.fromEntries(['name', 'game', 'patch', ...Object.keys(fields)].map(k => [k, b[k]]));
  const name = b.name.replace(/[^a-z0-9_-]+/gi, '-') || 'Build';
  if (json)
    saveFile(
      name + '.json',
      JSON.stringify(
        {
          format: 'buildsmith-1',
          build: profile,
          sources: b.sources.map(({ title, text, link }) => ({ title, text, link }))
        },
        null,
        2
      ),
      'application/json'
    );
  else
    saveFile(
      name + '.txt',
      [
        b.name,
        [b.game, b.patch].filter(Boolean).join(' · '),
        ...Object.entries(fields).map(([k, v]) => v + '\n' + (b[k] || '—')),
        'Sources',
        ...b.sources.map(s => [s.title, s.link, s.summary].filter(Boolean).join('\n'))
      ].join('\n\n'),
      'text/plain'
    );
  modal.close();
}
