import { clamp, createViewport, edgePaths, nodeSize } from './tree-layout.js';

const TAU = 2 * Math.PI;

function palette() {
  const theme = getComputedStyle(document.documentElement);
  const color = token => theme.getPropertyValue('--' + token).trim();
  return {
    unallocated: color('tree-idle'),
    neutral: color('tree-path'),
    base: color('gold'),
    added: color('mint'),
    removed: color('danger'),
    search: color('lilac'),
    focus: color('focus'),
    node: color('tree-node')
  };
}

/**
 * Paint the installed PoB2 artwork and comparison onto one canvas. Aborting the
 * view detaches scale observers and pending frame and image callbacks.
 */
export function createTreeCanvas({ canvas, stage }, plan, focus, signal) {
  const { usable, byId, graph, starts, active, status } = plan;
  const ctx = canvas.getContext('2d');
  const viewport = createViewport(usable);
  const { sx, sy } = viewport;
  const paths = edgePaths(graph.edges, byId);
  const masteries = plan.nodes.filter(n => n.type === 'mastery');
  const images = new Map();
  const colors = palette();
  let frameId = 0;

  function draw() {
    if (!frameId && !signal.aborted) frameId = requestAnimationFrame(paint);
  }

  function sprite(src, x, y, w, h, angle = 0) {
    if (!src?.file) return false;
    let image = images.get(src.file);
    if (!image) {
      const url = graph.assets?.[src.file];
      if (typeof url !== 'string' || !url.startsWith('/api/tree-asset/')) return false;
      image = new Image();
      images.set(src.file, image);
      image.onload = draw;
      image.decoding = 'async';
      image.src = url;
    }
    if (!image.complete || !image.naturalWidth) return false;
    if (angle) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      x = y = 0;
    }
    ctx.drawImage(
      image,
      src.x || 0,
      src.y || 0,
      src.w || image.naturalWidth,
      src.h || image.naturalHeight,
      x - w / 2,
      y - h / 2,
      w,
      h
    );
    if (angle) ctx.restore();
    return true;
  }

  function circle(x, y, radius) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
  }

  function ring(x, y, radius, color, line) {
    circle(x, y, radius);
    ctx.strokeStyle = color;
    ctx.lineWidth = line;
    ctx.stroke();
  }

  function backgrounds(near, scale) {
    ctx.globalAlpha = 0.47;
    for (const layer of graph.backgrounds ?? []) {
      if (!near(layer, Math.max(layer.width, layer.height) * scale)) continue;
      sprite(layer.icon, sx(layer), sy(layer), layer.width * scale, layer.height * scale, layer.rotation);
    }
    ctx.globalAlpha = 0.28;
    if (scale > 0.025) {
      for (const n of masteries) {
        if (!near(n, 400 * scale)) continue;
        const size = (n.iconSize || 380) * 2 * scale;
        sprite(n.icon, sx(n), sy(n), size, size);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPaths(near, scale, width, height) {
    const { base } = plan.view;
    const buckets = { unallocated: [], neutral: [], removed: [], base: [], added: [] };
    for (const edge of paths) {
      const { a, b } = edge;
      if (!near(a, 100 * scale) && !near(b, 100 * scale)) {
        const margin = (edge.radius || 0) * scale;
        if (
          Math.max(sx(a), sx(b)) < -margin ||
          Math.min(sx(a), sx(b)) > width + margin ||
          Math.max(sy(a), sy(b)) < -margin ||
          Math.min(sy(a), sy(b)) > height + margin
        )
          continue;
      }
      const before = (starts.has(a.id) || base.has(a.id)) && (starts.has(b.id) || base.has(b.id));
      const group =
        active(a.id) && active(b.id)
          ? before
            ? 'base'
            : 'added'
          : before
            ? 'removed'
            : active(a.id) || active(b.id)
              ? 'neutral'
              : 'unallocated';
      buckets[group].push(edge);
    }
    for (const [kind, edges] of Object.entries(buckets)) {
      if (!edges.length) continue;
      const dim = kind === 'unallocated' || kind === 'neutral';
      ctx.beginPath();
      for (const { a, b, cx, cy, radius, start, span } of edges) {
        ctx.moveTo(sx(a), sy(a));
        if (radius) ctx.arc(sx({ x: cx }), sy({ y: cy }), radius * scale, start, start + span, span < 0);
        else ctx.lineTo(sx(b), sy(b));
      }
      if (kind === 'removed') ctx.setLineDash([5, 5]);
      ctx.lineWidth = dim ? clamp(scale * 10, 0.7, 5) : clamp(scale * 17, 1.8, 8);
      ctx.strokeStyle = colors[kind];
      ctx.globalAlpha = dim ? 0.67 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }
  }

  function drawNodes(near, scale) {
    const marked = [];
    for (const n of usable) {
      const picked = active(n.id);
      const size = nodeSize(n) * scale;
      const radius = Math.max(picked ? 2.4 : 1.3, size * 0.79);
      if (!near(n, radius + 65)) continue;
      const x = sx(n),
        y = sy(n);
      const state = starts.has(n.id) ? 'base' : status(n.id);
      const highlight = n === focus.hover || n === focus.selected || focus.matches.has(n.id);
      if (highlight || state === 'removed' || state === 'added') marked.push({ n, x, y, radius, state });
      const bright = state !== 'unallocated';
      const color = bright ? colors[state] : n.eligible ? colors.neutral : colors.unallocated;
      circle(x, y, radius);
      ctx.fillStyle = radius < 4 ? color : colors.node;
      ctx.fill();
      if (radius < 3) continue;
      ctx.globalAlpha = bright || highlight ? 1 : n.eligible ? 0.72 : 0.33;
      const iconSize = (n.iconSize || nodeSize(n) * 0.68) * 2 * scale;
      const art = sprite(n.icon, x, y, iconSize, iconSize);
      const frame = sprite(n.frame?.[picked ? 'active' : 'inactive'], x, y, 2 * size, 2 * size);
      if (!frame || bright) ring(x, y, radius, color, bright ? clamp(scale * 8, 1.25, 3) : 1);
      if (!art && radius > 5) {
        circle(x, y, radius * 0.42);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // Overlay marks last so adjacent node sprites cannot cover them.
    for (const { n, x, y, radius, state } of marked) {
      if (state === 'added' || state === 'removed') {
        if (state === 'removed') ctx.setLineDash([3, 3]);
        ring(x, y, Math.max(6, radius + 2), colors[state], 2);
        ctx.setLineDash([]);
        if (scale > 0.027) {
          const px = x + Math.max(5, radius * 0.78);
          const py = y - Math.max(5, radius * 0.78);
          circle(px, py, 6);
          ctx.fillStyle = colors[state];
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(px - 2.7, py);
          ctx.lineTo(px + 2.7, py);
          if (state === 'added') {
            ctx.moveTo(px, py - 2.7);
            ctx.lineTo(px, py + 2.7);
          }
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = colors.node;
          ctx.stroke();
        }
      }
      if (focus.matches.has(n.id)) ring(x, y, Math.max(5, radius + 5), colors.search, 2);
      if (n === focus.selected || n === focus.hover)
        ring(x, y, Math.max(11, radius + 8), colors.focus, n === focus.selected ? 2 : 1.2);
    }
  }

  function paint() {
    frameId = 0;
    const { width, height, pixel, scale } = viewport;
    if (signal.aborted || !width) return;
    ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.imageSmoothingEnabled = true;
    const near = (n, r) => sx(n) > -r && sy(n) > -r && sx(n) < width + r && sy(n) < height + r;
    backgrounds(near, scale);
    drawPaths(near, scale, width, height);
    drawNodes(near, scale);
  }

  function observe(initialFit) {
    function resize() {
      if (!stage.clientWidth || !stage.clientHeight) return;
      const initial = !viewport.width;
      viewport.resize(stage.clientWidth, stage.clientHeight, window.devicePixelRatio);
      canvas.width = Math.round(viewport.width * viewport.pixel);
      canvas.height = Math.round(viewport.height * viewport.pixel);
      if (initial) initialFit();
      draw();
    }

    // Moving monitors can change device pixels while CSS dimensions stay fixed.
    function watchScale() {
      const media = matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)');
      media.addEventListener(
        'change',
        () => {
          resize();
          watchScale();
        },
        { signal, once: true }
      );
    }

    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    signal.addEventListener(
      'abort',
      () => {
        cancelAnimationFrame(frameId);
        observer.disconnect();
        for (const image of images.values()) image.onload = null;
      },
      { once: true }
    );
    watchScale();
    resize();
  }

  return { draw, viewport, observe };
}
