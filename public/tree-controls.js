import { clamp } from './tree-layout.js';
import { isAscendancy } from './passive-rules.js';
import { isStart } from './tree-plan.js';

/** Bind keyboard, pointer and toolbar gestures to one tree viewport. */
export function bindTreeControls(panel, plan, renderer, focus, { edit, signal }) {
  const { root, canvas, search, pop, button, select, toggleWide } = panel;
  const { usable, byId, starts, adjacency, active } = plan;
  const { viewport, draw } = renderer;
  const firstClass = usable.find(n => starts.has(n.id) && n.type === 'start');
  let down = null;

  function hidePop() {
    focus.hover = null;
    pop.hidden = true;
    canvas.style.cursor = 'grab';
    draw();
  }

  function tooltip(x, y) {
    const next = viewport.hit(x, y);
    if (focus.hover !== next) {
      focus.hover = next;
      draw();
      pop.replaceChildren();
      if (next) panel.nodeFacts(pop, next, true);
    }
    canvas.style.cursor = next ? 'pointer' : 'grab';
    pop.hidden = !next;
    if (!next) return;
    const w = pop.offsetWidth,
      h = pop.offsetHeight;
    const { width, height } = viewport;
    pop.style.left = clamp(x + w + 24 < width ? x + 17 : x - w - 17, 7, width - w - 7) + 'px';
    pop.style.top = clamp(y - h * 0.35, 7, height - h - 7) + 'px';
  }

  function locate(n) {
    select(n);
    viewport.locate(n);
    hidePop();
    canvas.focus({ preventScroll: true });
  }

  function fit(group, padding, cap) {
    viewport.fit(group, padding, cap);
    hidePop();
  }

  function fitCharacter() {
    const group = usable.filter(n => !isAscendancy(n) && (active(n.id) || plan.view.base.has(n.id)));
    if (group.length === 1 && firstClass) {
      group.push(...adjacency.get(firstClass.id).map(id => byId.get(id)));
    }
    fit(group.length ? group : usable.filter(n => !isAscendancy(n)), 62, 0.185);
  }

  function focusChanges() {
    const { added, removed } = plan.view;
    const group = [...added, ...removed].map(id => byId.get(id));
    if (!group.length) return fitCharacter();
    const island = group.filter(n => isAscendancy(n) === isAscendancy(group[0]));
    fit(island, 86, 0.26);
    if (island.length < group.length)
      panel.message('Changes span both trees. Choose a change in the list to jump to it.', true);
    select(group[0]);
  }

  function switchArea(asc) {
    select(usable.find(n => isAscendancy(n) === asc && starts.has(n.id)) ?? null);
    if (asc) fit(usable.filter(isAscendancy), 75, 0.36);
    else fitCharacter();
  }

  function zoom(factor, x, y) {
    viewport.zoom(factor, x, y);
    hidePop();
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  function pointerDown(event) {
    if (!event.isPrimary || event.button !== 0 || down) return;
    canvas.focus({ preventScroll: true });
    const [x, y] = point(event);
    down = { id: event.pointerId, x, y, drag: false };
    canvas.setPointerCapture(event.pointerId);
  }

  function pointerMove(event) {
    const [x, y] = point(event);
    if (!down) return tooltip(x, y);
    if (down.id !== event.pointerId) return;
    if (!down.drag && Math.hypot(x - down.x, y - down.y) <= 4) return;
    viewport.pan(down.x - x, down.y - y);
    down = { id: event.pointerId, x, y, drag: true };
    hidePop();
    canvas.style.cursor = 'grabbing';
  }

  function pointerUp(event) {
    if (event.button !== 0 || down?.id !== event.pointerId) return;
    const { drag } = down;
    down = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    hidePop();
    if (drag) return;
    const candidate = viewport.hit(...point(event));
    if (!candidate || plan.view.target.has(candidate.id) || plan.view.prior || isStart(candidate))
      select(candidate);
    else edit(candidate, false);
  }

  function cancelPointer(event) {
    if (down?.id !== event.pointerId) return;
    down = null;
    hidePop();
  }

  function keyDown(event) {
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.defaultPrevented ||
      document.querySelector('dialog[open]')
    )
      return;
    if (event.key === 'Escape' && root.classList.contains('pt-wide')) {
      toggleWide();
      return;
    }
    if (event.target.matches('input,textarea,select,[contenteditable]')) return;
    if (event.key === '/') {
      event.preventDefault();
      search.focus();
      search.select();
      return;
    }
    if (event.target !== canvas) return;
    const { selected } = focus;
    switch (event.key) {
      case '+':
      case '=':
        zoom(1.4);
        break;
      case '-':
        zoom(1 / 1.4);
        break;
      case 'f':
      case 'F':
        focusChanges();
        break;
      case 'Home':
        fitCharacter();
        break;
      case 'ArrowLeft':
        viewport.pan(-80, 0);
        break;
      case 'ArrowRight':
        viewport.pan(80, 0);
        break;
      case 'ArrowUp':
        viewport.pan(0, -80);
        break;
      case 'ArrowDown':
        viewport.pan(0, 80);
        break;
      case 'Enter':
        if (selected && !event.repeat) edit(selected, plan.view.target.has(selected.id));
        break;
      case 'Delete':
      case 'Backspace':
        if (selected && !event.repeat) edit(selected, true);
        break;
      case 'Escape':
        select(null);
        break;
      default:
        return;
    }
    event.preventDefault();
    hidePop();
  }

  canvas.addEventListener('pointerdown', pointerDown, { signal });
  canvas.addEventListener('pointermove', pointerMove, { signal });
  canvas.addEventListener('pointerup', pointerUp, { signal });
  canvas.addEventListener('pointerleave', hidePop, { signal });
  canvas.addEventListener('pointercancel', cancelPointer, { signal });
  canvas.addEventListener('lostpointercapture', cancelPointer, { signal });
  canvas.addEventListener(
    'contextmenu',
    event => {
      event.preventDefault();
      hidePop();
      const candidate = viewport.hit(...point(event));
      if (candidate) edit(candidate, true);
    },
    { signal }
  );
  canvas.addEventListener(
    'wheel',
    event => {
      event.preventDefault();
      const delta = clamp(event.deltaY * (event.deltaMode === 1 ? 15 : 1), -250, 250);
      zoom(Math.exp(-delta * 0.0018), ...point(event));
    },
    { signal, passive: false }
  );
  document.addEventListener('keydown', keyDown, { signal });
  button('in').onclick = () => zoom(1.4);
  button('out').onclick = () => zoom(1 / 1.4);
  button('fit').onclick = focusChanges;
  button('all').onclick = () => fit(usable, 48);
  button('character').onclick = () => switchArea(false);
  if (button('asc')) button('asc').onclick = () => switchArea(true);
  button('wide').onclick = toggleWide;

  return { locate, fitCharacter, focusChanges, hidePop };
}
