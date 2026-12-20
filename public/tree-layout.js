const TAU = 2 * Math.PI;
const maxScale = 1.2;
const defaultSize = { normal: 54, notable: 80, keystone: 120, jewel: 76, start: 90, ascendancyStart: 65 };

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const nodeSize = n => (n.frameSize > 1 ? n.frameSize : defaultSize[n.type] || 54);

/** Resolve PoB2 edge centers once. Missing or inconsistent centers use straight paths. */
export function edgePaths(edges, byId) {
  const paths = [];
  for (const [id, next, cx, cy] of edges) {
    const a = byId.get(id);
    const b = byId.get(next);
    if (!a || !b) continue;
    const edge = { a, b };
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      const start = Math.atan2(a.y - cy, a.x - cx);
      const stop = Math.atan2(b.y - cy, b.x - cx);
      const span = ((stop - start + 3 * Math.PI) % TAU) - Math.PI;
      const radius = Math.hypot(a.x - cx, a.y - cy);
      if (radius > 0 && Math.abs(radius - Math.hypot(b.x - cx, b.y - cy)) < 2) {
        Object.assign(edge, { cx, cy, start, span, radius });
      }
    }
    paths.push(edge);
  }
  return paths;
}

/** Project PoB2 coordinates to CSS pixels for both drawing and pointer hit testing. */
export function createViewport(usable) {
  let width = 0;
  let height = 0;
  let pixel = 1;
  let scale = 0.1;
  let minScale = 0.01;
  let x = 0;
  let y = 0;
  const sx = n => (n.x - x) * scale + width / 2;
  const sy = n => (n.y - y) * scale + height / 2;

  function resize(w, h, ratio) {
    if (!w || !h) return;
    const oldExtent = Math.min(width, height);
    width = w;
    height = h;
    // Keep canvas memory bounded even on high-DPI, ultrawide displays.
    pixel = Math.min(ratio || 1, Math.sqrt(16000000 / (w * h)), 8192 / Math.max(w, h));
    minScale = Math.max(0.001, Math.min(w, h) / 68000);
    if (oldExtent) scale = clamp((scale * Math.min(w, h)) / oldExtent, minScale, maxScale);
  }

  function fit(group, padding = 75, cap = 0.21) {
    if (!group.length) return;
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const n of group) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x);
      maxY = Math.max(maxY, n.y);
    }
    const dx = Math.max(1, maxX - minX);
    const dy = Math.max(1, maxY - minY);
    scale = clamp(Math.min((width - padding * 2) / dx, (height - padding * 2) / dy), minScale, cap);
    x = (minX + maxX) / 2;
    y = (minY + maxY) / 2;
  }

  function zoom(factor, cx = width / 2, cy = height / 2) {
    const next = clamp(scale * factor, minScale, maxScale);
    x += (cx - width / 2) * (1 / scale - 1 / next);
    y += (cy - height / 2) * (1 / scale - 1 / next);
    scale = next;
  }

  function pan(dx, dy) {
    x += dx / scale;
    y += dy / scale;
  }

  function locate(n) {
    x = n.x;
    y = n.y;
    scale = Math.max(scale, 0.275);
  }

  function hit(cx, cy) {
    let best = null;
    let distance = Infinity;
    for (const n of usable) {
      const squared = (sx(n) - cx) ** 2 + (sy(n) - cy) ** 2;
      const radius = Math.max(6, nodeSize(n) * scale + 2);
      if (squared < distance && squared <= radius * radius) {
        distance = squared;
        best = n;
      }
    }
    return best;
  }

  return {
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get pixel() {
      return pixel;
    },
    get scale() {
      return scale;
    },
    sx,
    sy,
    resize,
    fit,
    zoom,
    pan,
    locate,
    hit
  };
}
