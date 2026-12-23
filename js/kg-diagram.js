const SVG_NS = "http://www.w3.org/2000/svg";
const SELECTOR = ".kg-diagram";
const DEFAULT_WIDTH = 760;
const DEFAULT_HEIGHT = 440;

let instanceSeq = 0;

function readToken(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function paletteColors() {
  return [
    readToken("--chart-1", "#f07143"),
    readToken("--chart-2", "#e5b549"),
    readToken("--chart-3", "#4cc38a"),
    readToken("--chart-4", "#6ea8fe"),
    readToken("--chart-5", "#c084fc"),
    readToken("--chart-6", "#f472b6"),
    readToken("--chart-7", "#ff8f66"),
    readToken("--chart-8", "#969eab"),
  ];
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = text;
  return el;
}

function escapeText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapLabel(text, maxChars = 15) {
  const words = String(text || "").trim().split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

function typeAbbr(typeName) {
  const clean = String(typeName || "Node").trim();
  const words = clean.split(/[\s_-]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function normalizeSpec(raw) {
  const spec = typeof raw === "string" ? JSON.parse(raw) : raw;
  const width = DEFAULT_WIDTH;
  const height = Math.max(280, Math.min(540, Number(spec.height) || DEFAULT_HEIGHT));
  const rawTypes = spec.types || {};
  const palette = paletteColors();

  const typeOrder = [];
  const typeMap = new Map();
  const ensureType = (typeName) => {
    const name = typeName || "Entity";
    if (typeMap.has(name)) return typeMap.get(name);
    const cfg = rawTypes[name] || {};
    const idx = Number.isFinite(cfg.color)
      ? Math.abs(Math.round(cfg.color) - 1) % palette.length
      : typeOrder.length % palette.length;
    const info = {
      name,
      colorIndex: idx,
      color: typeof cfg.color === "string" ? cfg.color : palette[idx],
      badge: cfg.badge || typeAbbr(name),
    };
    typeMap.set(name, info);
    typeOrder.push(info);
    return info;
  };

  Object.keys(rawTypes).forEach(ensureType);

  const nodes = (spec.nodes || []).map((n, index) => {
    const t = ensureType(n.type);
    return {
      id: String(n.id),
      label: String(n.label || n.id),
      type: t.name,
      typeInfo: t,
      props: n.props || {},
      degree: 0,
      index,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      pinned: false,
    };
  });

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const pairCounts = new Map();
  const edges = [];

  for (const e of spec.edges || []) {
    const source = nodeById.get(String(e.from));
    const target = nodeById.get(String(e.to));
    if (!source || !target) continue;
    source.degree += 1;
    target.degree += 1;
    const key = [source.id, target.id].sort().join("::");
    const count = pairCounts.get(key) || 0;
    pairCounts.set(key, count + 1);
    edges.push({
      id: `e_${edges.length}`,
      from: source.id,
      to: target.id,
      source,
      target,
      label: String(e.label || ""),
      dashed: Boolean(e.dashed),
      props: e.props || {},
      pairKey: key,
      pairIndex: count,
      pairTotal: 1,
    });
  }

  edges.forEach((edge) => {
    edge.pairTotal = pairCounts.get(edge.pairKey) || 1;
  });

  nodes.forEach((n) => {
    n.r = Math.min(21, 15 + Math.min(n.degree, 5) * 1.1);
  });

  return {
    title: spec.title || "Knowledge Graph",
    width,
    height,
    nodes,
    edges,
    nodeById,
    types: typeOrder,
  };
}

function seedPositions(graph, seedOffset = 0) {
  const { nodes, edges, width, height } = graph;
  const cx = width / 2;
  const cy = (height - 12) / 2;
  const nCount = Math.max(1, nodes.length);

  const ordered = [];
  const remaining = new Set(nodes.map((n) => n.id));
  const sortedByDeg = [...nodes].sort((a, b) => b.degree - a.degree);
  const adj = new Map(nodes.map((n) => [n.id, []]));
  edges.forEach((e) => {
    adj.get(e.from)?.push(e.to);
    adj.get(e.to)?.push(e.from);
  });

  if (sortedByDeg.length) {
    const startIdx = seedOffset % sortedByDeg.length;
    const queue = [sortedByDeg[startIdx].id];
    while (remaining.size) {
      if (!queue.length) {
        for (const cand of sortedByDeg) {
          if (remaining.has(cand.id)) {
            queue.push(cand.id);
            break;
          }
        }
      }
      const id = queue.shift();
      if (!remaining.has(id)) continue;
      remaining.delete(id);
      ordered.push(graph.nodeById.get(id));
      const nbrs = adj.get(id) || [];
      nbrs.forEach((nid, k) => {
        if (remaining.has(nid)) {
          if ((seedOffset + k) % 2 === 0) queue.push(nid);
          else queue.unshift(nid);
        }
      });
    }
  }

  const rx = (width - 180) * 0.44;
  const ry = (height - 120) * 0.43;
  const phase = seedOffset * 1.17;

  ordered.forEach((n, i) => {
    const angle = phase + (i / nCount) * Math.PI * 2;
    const ring = i === 0 && n.degree >= 3 ? 0.18 : 0.78 + hashSeed(`${n.id}_${seedOffset}`) * 0.28;
    n.x = cx + Math.cos(angle) * rx * ring;
    n.y = cy + Math.sin(angle) * ry * ring;
    n.vx = 0;
    n.vy = 0;
  });
}

function stepPhysics(graph, alpha = 1) {
  const { nodes, edges, width, height } = graph;
  const padX = 72;
  const padTop = 40;
  const padBottom = 56;
  const cx = width / 2;
  const cy = (height - 14) / 2;
  const repel = 13500;
  const idealLen = Math.max(155, Math.min(198, 520 / Math.sqrt(Math.max(nodes.length, 3))));

  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distSq = dx * dx + dy * dy;
      if (distSq < 1) {
        dx = 1;
        dy = 0.5;
        distSq = 1.25;
      }
      const dist = Math.sqrt(distSq);
      let force = repel / distSq;

      const labelGapX = 118;
      const labelGapY = 74;
      const normDist = Math.hypot(dx / labelGapX, dy / labelGapY);
      if (normDist < 1) {
        force += (1 - normDist) * 46;
      }

      const fx = (dx / dist) * force * alpha;
      const fy = (dy / dist) * force * alpha;
      if (!a.pinned) {
        a.vx -= fx;
        a.vy -= fy;
      }
      if (!b.pinned) {
        b.vx += fx;
        b.vy += fy;
      }
    }
  }

  for (const edge of edges) {
    const { source, target } = edge;
    if (source === target) continue;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const stretch = (dist - idealLen) * 0.055 * alpha;
    const fx = (dx / dist) * stretch;
    const fy = (dy / dist) * stretch;
    if (!source.pinned) {
      source.vx += fx;
      source.vy += fy;
    }
    if (!target.pinned) {
      target.vx -= fx;
      target.vy -= fy;
    }

    const mx = (source.x + target.x) / 2;
    const my = (source.y + target.y) / 2;
    for (const node of nodes) {
      if (node === source || node === target || node.pinned) continue;
      const ndx = node.x - mx;
      const ndy = node.y - my;
      const nd = Math.hypot(ndx, ndy);
      if (nd > 0 && nd < 64) {
        const push = ((64 - nd) / 64) * 4.5 * alpha;
        node.vx += (ndx / nd) * push;
        node.vy += (ndy / nd) * push;
      }
    }
  }

  for (const n of nodes) {
    if (n.pinned) {
      n.vx = 0;
      n.vy = 0;
      continue;
    }
    n.vx += (cx - n.x) * 0.005 * alpha;
    n.vy += (cy - n.y) * 0.006 * alpha;
    n.vx *= 0.7;
    n.vy *= 0.7;
    n.x = Math.max(padX, Math.min(width - padX, n.x + Math.max(-22, Math.min(22, n.vx))));
    n.y = Math.max(padTop, Math.min(height - padBottom, n.y + Math.max(-22, Math.min(22, n.vy))));
  }
}

function segmentsCross(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

function scoreLayout(graph) {
  const { nodes, edges } = graph;
  let crossings = 0;
  for (let i = 0; i < edges.length; i += 1) {
    const e1 = edges[i];
    for (let j = i + 1; j < edges.length; j += 1) {
      const e2 = edges[j];
      if (
        e1.from === e2.from ||
        e1.from === e2.to ||
        e1.to === e2.from ||
        e1.to === e2.to
      ) {
        continue;
      }
      if (segmentsCross(e1.source, e1.target, e2.source, e2.target)) {
        crossings += 1;
      }
    }
  }

  let overlaps = 0;
  let minDist = Infinity;
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j];
      const dx = Math.abs(a.x - b.x);
      const dy = Math.abs(a.y - b.y);
      const dist = Math.hypot(dx, dy);
      if (dist < minDist) minDist = dist;
      if (dx < 104 && dy < 64) overlaps += 1;
    }
  }

  let edgeFit = 0;
  for (const e of edges) {
    const len = Math.hypot(e.target.x - e.source.x, e.target.y - e.source.y);
    if (len < 110) edgeFit -= (110 - len) * 2;
  }

  return -crossings * 600 - overlaps * 350 + Math.min(minDist, 160) * 2 + edgeFit;
}

function runLayout(graph, baseSeed = 0, candidates = 6, ticks = 220) {
  let bestScore = -Infinity;
  let bestCoords = null;

  for (let c = 0; c < candidates; c += 1) {
    seedPositions(graph, baseSeed + c);
    for (let i = 0; i < ticks; i += 1) {
      const alpha = Math.max(0.1, 1 - i / ticks);
      stepPhysics(graph, alpha);
    }
    const score = scoreLayout(graph);
    if (score > bestScore) {
      bestScore = score;
      bestCoords = graph.nodes.map((n) => ({ x: n.x, y: n.y }));
    }
  }

  if (bestCoords) {
    graph.nodes.forEach((n, idx) => {
      n.x = bestCoords[idx].x;
      n.y = bestCoords[idx].y;
      n.vx = 0;
      n.vy = 0;
    });
  }
}

function edgeCurve(edge) {
  const { source, target } = edge;
  if (source === target) {
    const r = source.r;
    const x = source.x;
    const y = source.y - r;
    return {
      d: `M ${x - 8} ${y + 2} C ${x - 36} ${y - 44}, ${x + 36} ${y - 44}, ${x + 8} ${y + 2}`,
      lx: x,
      ly: y - 34,
    };
  }

  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;

  let curveOffset = 0;
  if (edge.pairTotal > 1) {
    const spread = (edge.pairIndex - (edge.pairTotal - 1) / 2) * 34;
    const dir = source.id < target.id ? 1 : -1;
    curveOffset = spread * dir;
  } else {
    curveOffset = 10;
  }

  const mx = (source.x + target.x) / 2 + nx * curveOffset;
  const my = (source.y + target.y) / 2 + ny * curveOffset;

  const sDx = mx - source.x;
  const sDy = my - source.y;
  const sLen = Math.max(1, Math.hypot(sDx, sDy));
  const sx = source.x + (sDx / sLen) * (source.r + 3);
  const sy = source.y + (sDy / sLen) * (source.r + 3);

  const tDx = target.x - mx;
  const tDy = target.y - my;
  const tLen = Math.max(1, Math.hypot(tDx, tDy));
  const ex = target.x - (tDx / tLen) * (target.r + 8);
  const ey = target.y - (tDy / tLen) * (target.r + 8);

  const lx = 0.25 * sx + 0.5 * mx + 0.25 * ex;
  const ly = 0.25 * sy + 0.5 * my + 0.25 * ey;

  return {
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    lx,
    ly,
  };
}

function collectHopNeighborhood(graph, startId, maxHops) {
  const litNodes = new Set([startId]);
  const litEdges = new Set();
  let frontier = new Set([startId]);

  for (let hop = 0; hop < maxHops; hop += 1) {
    const next = new Set();
    for (const edge of graph.edges) {
      if (frontier.has(edge.from) || frontier.has(edge.to)) {
        litEdges.add(edge.id);
        if (!litNodes.has(edge.from)) {
          litNodes.add(edge.from);
          next.add(edge.from);
        }
        if (!litNodes.has(edge.to)) {
          litNodes.add(edge.to);
          next.add(edge.to);
        }
      }
    }
    frontier = next;
    if (!frontier.size) break;
  }

  return { litNodes, litEdges };
}

function formatProps(props) {
  const entries = Object.entries(props || {});
  if (!entries.length) return "";
  return entries
    .map(([k, v]) => `<span class="kg-prop"><b>${escapeText(k)}:</b> ${escapeText(v)}</span>`)
    .join("");
}

function mountKgFigure(figure) {
  const raw = decodeURIComponent(figure.dataset.kgSrc || "");
  if (!raw) return;

  let graph;
  try {
    graph = normalizeSpec(raw);
  } catch {
    return;
  }
  if (!graph.nodes.length) return;

  let layoutSeed = 0;
  let animRaf = null;
  runLayout(graph, layoutSeed, 6, 220);
  instanceSeq += 1;
  const markerId = `kg-arrow-${instanceSeq}`;
  const markerLitId = `kg-arrow-lit-${instanceSeq}`;

  let selectedNodeId = null;
  let selectedEdgeId = null;
  let activeType = null;
  let hopDepth = 1;

  const renderColors = () => {
    const palette = paletteColors();
    graph.types.forEach((t) => {
      t.color = palette[t.colorIndex % palette.length];
    });
  };

  figure.innerHTML = "";
  figure.classList.add("kg-plate");

  const bar = document.createElement("div");
  bar.className = "kg-bar";
  bar.innerHTML = `
    <div class="kg-bar-top">
      <span class="kg-title">${escapeText(graph.title)}</span>
      <div class="kg-controls">
        <button type="button" class="diagram-btn kg-hop-btn" title="Toggle trace depth">1-hop</button>
        <button type="button" class="diagram-btn kg-relayout-btn" title="Re-run graph layout">Shuffle</button>
        <button type="button" class="diagram-clear kg-clear-btn" hidden>Clear</button>
      </div>
    </div>
    <div class="kg-legend" role="group" aria-label="Filter by entity type"></div>
  `;

  const legendEl = bar.querySelector(".kg-legend");
  const hopBtn = bar.querySelector(".kg-hop-btn");
  const relayoutBtn = bar.querySelector(".kg-relayout-btn");
  const clearBtn = bar.querySelector(".kg-clear-btn");

  const svg = svgEl("svg", {
    class: "kg-svg",
    viewBox: `0 0 ${graph.width} ${graph.height}`,
    role: "img",
    "aria-label": graph.title,
  });

  const defs = svgEl("defs");
  const makeMarker = (id, fillColor) => {
    const marker = svgEl("marker", {
      id,
      viewBox: "0 0 10 10",
      refX: "8",
      refY: "5",
      markerWidth: "6",
      markerHeight: "6",
      orient: "auto-start-reverse",
    });
    marker.appendChild(svgEl("path", { d: "M 0 1.5 L 8.5 5 L 0 8.5 z", fill: fillColor }));
    return marker;
  };
  defs.appendChild(makeMarker(markerId, readToken("--color-accent-border-strong", "#6cc497")));
  defs.appendChild(makeMarker(markerLitId, readToken("--color-accent", "#6cc497")));
  svg.appendChild(defs);

  const edgeLayer = svgEl("g", { class: "kg-edges" });
  const labelLayer = svgEl("g", { class: "kg-edge-labels" });
  const nodeLayer = svgEl("g", { class: "kg-nodes" });
  svg.appendChild(edgeLayer);
  svg.appendChild(labelLayer);
  svg.appendChild(nodeLayer);

  const inspector = document.createElement("div");
  inspector.className = "kg-inspector";
  inspector.innerHTML = `<span class="kg-hint">Drag nodes · Click a node or edge to inspect & trace</span>`;

  figure.appendChild(bar);
  figure.appendChild(svg);
  figure.appendChild(inspector);

  const edgeEls = new Map();
  const edgeLabelEls = new Map();
  const nodeEls = new Map();
  const typeChipEls = new Map();

  const applyThemeColors = () => {
    renderColors();
    const bgColor = readToken("--plate-bg", readToken("--color-surface", "#191d1b"));
    const textColor = readToken("--color-text", "#d5dae2");
    const mutedColor = readToken("--color-muted", "#8a93a2");
    const edgeColor = readToken("--color-accent-border-strong", "#6cc497");
    const accentColor = readToken("--color-accent", "#6cc497");

    defs.querySelector(`#${markerId} path`)?.setAttribute("fill", edgeColor);
    defs.querySelector(`#${markerLitId} path`)?.setAttribute("fill", accentColor);

    graph.types.forEach((t) => {
      const chipDot = typeChipEls.get(t.name)?.querySelector(".kg-chip-dot");
      if (chipDot) chipDot.style.background = t.color;
    });

    graph.nodes.forEach((node) => {
      const parts = nodeEls.get(node.id);
      if (!parts) return;
      parts.halo.setAttribute("stroke", node.typeInfo.color);
      parts.circle.setAttribute("stroke", node.typeInfo.color);
      parts.circle.setAttribute("fill", bgColor);
      parts.tint.setAttribute("fill", node.typeInfo.color);
      parts.badge.setAttribute("fill", node.typeInfo.color);
      parts.label.setAttribute("fill", textColor);
      parts.label.setAttribute("stroke", bgColor);
    });

    graph.edges.forEach((edge) => {
      const eParts = edgeEls.get(edge.id);
      const lParts = edgeLabelEls.get(edge.id);
      if (eParts) {
        eParts.path.setAttribute("stroke", edgeColor);
      }
      if (lParts) {
        lParts.pill.setAttribute("fill", bgColor);
        lParts.pill.setAttribute("stroke", edgeColor);
        lParts.text.setAttribute("fill", mutedColor);
      }
    });
  };

  const updatePositions = () => {
    for (const edge of graph.edges) {
      const { d, lx, ly } = edgeCurve(edge);
      const eParts = edgeEls.get(edge.id);
      const lParts = edgeLabelEls.get(edge.id);
      if (eParts) {
        eParts.path.setAttribute("d", d);
        eParts.hit.setAttribute("d", d);
      }
      if (lParts) {
        lParts.group.setAttribute("transform", `translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`);
      }
    }

    for (const node of graph.nodes) {
      const parts = nodeEls.get(node.id);
      if (parts) {
        parts.group.setAttribute("transform", `translate(${node.x.toFixed(1)}, ${node.y.toFixed(1)})`);
      }
    }
  };

  const updateInspectorAndTrace = () => {
    const isTracing = Boolean(selectedNodeId || selectedEdgeId || activeType);
    svg.classList.toggle("is-tracing", isTracing);
    clearBtn.hidden = !isTracing;

    let litNodes = new Set();
    let litEdges = new Set();

    if (selectedNodeId && graph.nodeById.has(selectedNodeId)) {
      const hopRes = collectHopNeighborhood(graph, selectedNodeId, hopDepth);
      litNodes = hopRes.litNodes;
      litEdges = hopRes.litEdges;
      const n = graph.nodeById.get(selectedNodeId);
      const propsHtml = formatProps(n.props);
      inspector.innerHTML = `
        <span class="kg-badge" style="--kg-c:${n.typeInfo.color}">${escapeText(n.type)}</span>
        <strong>${escapeText(n.label)}</strong>
        ${propsHtml}
        <span class="kg-meta">${n.degree} link${n.degree === 1 ? "" : "s"} · ${hopDepth}-hop trace</span>
      `;
    } else if (selectedEdgeId) {
      const edge = graph.edges.find((e) => e.id === selectedEdgeId);
      if (edge) {
        litEdges.add(edge.id);
        litNodes.add(edge.from);
        litNodes.add(edge.to);
        const propsHtml = formatProps(edge.props);
        inspector.innerHTML = `
          <span class="kg-badge" style="--kg-c:${edge.source.typeInfo.color}">${escapeText(edge.label || "LINK")}</span>
          <strong>${escapeText(edge.source.label)} → ${escapeText(edge.target.label)}</strong>
          ${propsHtml}
        `;
      }
    } else if (activeType) {
      graph.nodes.forEach((n) => {
        if (n.type === activeType) litNodes.add(n.id);
      });
      graph.edges.forEach((e) => {
        if (litNodes.has(e.from) || litNodes.has(e.to)) {
          litEdges.add(e.id);
        }
      });
      const typeInfo = graph.types.find((t) => t.name === activeType);
      inspector.innerHTML = `
        <span class="kg-badge" style="--kg-c:${typeInfo?.color || "var(--color-accent)"}">${escapeText(activeType)}</span>
        <span>${litNodes.size} node${litNodes.size === 1 ? "" : "s"} highlighted</span>
      `;
    } else {
      inspector.innerHTML = `<span class="kg-hint">Drag nodes · Click a node or edge to inspect & trace</span>`;
    }

    nodeEls.forEach((parts, id) => {
      const isSelf = id === selectedNodeId;
      const isLit = isTracing ? litNodes.has(id) : false;
      parts.group.classList.toggle("is-self", isSelf);
      parts.group.classList.toggle("is-lit", isLit);
    });

    edgeEls.forEach((parts, id) => {
      const isLit = isTracing ? litEdges.has(id) : false;
      parts.group.classList.toggle("is-lit", isLit);
      parts.path.setAttribute("marker-end", `url(#${isLit ? markerLitId : markerId})`);
    });

    edgeLabelEls.forEach((parts, id) => {
      parts.group.classList.toggle("is-lit", isTracing ? litEdges.has(id) : false);
    });

    typeChipEls.forEach((chip, typeName) => {
      const active = activeType === typeName;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
  };

  for (const t of graph.types) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "kg-type-chip";
    chip.setAttribute("aria-pressed", "false");
    chip.innerHTML = `<span class="kg-chip-dot"></span><span>${escapeText(t.name)}</span>`;
    chip.addEventListener("click", () => {
      selectedNodeId = null;
      selectedEdgeId = null;
      activeType = activeType === t.name ? null : t.name;
      updateInspectorAndTrace();
    });
    legendEl.appendChild(chip);
    typeChipEls.set(t.name, chip);
  }

  for (const edge of graph.edges) {
    const g = svgEl("g", { class: `kg-edge${edge.dashed ? " is-dashed" : ""}` });
    const hit = svgEl("path", { class: "kg-edge-hit", fill: "none", stroke: "transparent", "stroke-width": "14" });
    const path = svgEl("path", {
      class: "kg-edge-path",
      fill: "none",
      "stroke-width": "1.8",
      "marker-end": `url(#${markerId})`,
      ...(edge.dashed ? { "stroke-dasharray": "5 4" } : {}),
    });
    g.appendChild(hit);
    g.appendChild(path);

    const onEdgeSelect = (ev) => {
      ev.stopPropagation();
      selectedNodeId = null;
      activeType = null;
      selectedEdgeId = selectedEdgeId === edge.id ? null : edge.id;
      updateInspectorAndTrace();
    };
    g.addEventListener("click", onEdgeSelect);
    edgeLayer.appendChild(g);
    edgeEls.set(edge.id, { group: g, path, hit });

    if (edge.label) {
      const lg = svgEl("g", { class: "kg-edge-label-group" });
      const textWidth = Math.max(36, edge.label.length * 5.6 + 12);
      const pill = svgEl("rect", {
        class: "kg-edge-pill",
        x: (-textWidth / 2).toFixed(1),
        y: "-9",
        width: textWidth.toFixed(1),
        height: "18",
        rx: "9",
        "stroke-width": "1",
      });
      const text = svgEl(
        "text",
        {
          class: "kg-edge-text",
          "text-anchor": "middle",
          "dominant-baseline": "central",
          "font-size": "9",
          "font-family": "JetBrains Mono, monospace",
          "font-weight": "500",
        },
        edge.label,
      );
      lg.appendChild(pill);
      lg.appendChild(text);
      lg.addEventListener("click", onEdgeSelect);
      labelLayer.appendChild(lg);
      edgeLabelEls.set(edge.id, { group: lg, pill, text });
    }
  }

  for (const node of graph.nodes) {
    const g = svgEl("g", {
      class: "kg-node",
      tabindex: "0",
      role: "button",
      "aria-label": `${node.label} (${node.type})`,
    });

    const halo = svgEl("circle", {
      class: "kg-node-halo",
      r: node.r + 5,
      fill: "none",
      "stroke-width": "1.5",
      opacity: "0",
    });
    const circle = svgEl("circle", {
      class: "kg-node-circle",
      r: node.r,
      "stroke-width": "2.2",
    });
    const tint = svgEl("circle", {
      class: "kg-node-tint",
      r: node.r - 1,
      opacity: "0.2",
    });
    const badge = svgEl(
      "text",
      {
        class: "kg-node-badge",
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-size": "10",
        "font-family": "JetBrains Mono, monospace",
        "font-weight": "700",
      },
      node.typeInfo.badge,
    );

    const lines = wrapLabel(node.label, 16);
    const labelEl = svgEl("text", {
      class: "kg-node-label",
      y: node.r + 13,
      "text-anchor": "middle",
      "font-size": "11",
      "font-weight": "600",
      "font-family": "Inter, sans-serif",
      "paint-order": "stroke",
      "stroke-width": "4",
      "stroke-linejoin": "round",
    });
    lines.forEach((lineText, idx) => {
      labelEl.appendChild(
        svgEl("tspan", { x: "0", dy: idx === 0 ? "0" : "13" }, lineText),
      );
    });

    g.appendChild(halo);
    g.appendChild(circle);
    g.appendChild(tint);
    g.appendChild(badge);
    g.appendChild(labelEl);

    let dragState = null;

    g.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      g.setPointerCapture(ev.pointerId);
      node.pinned = true;
      dragState = {
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        moved: false,
      };
    });

    g.addEventListener("pointermove", (ev) => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const dist = Math.hypot(ev.clientX - dragState.startX, ev.clientY - dragState.startY);
      if (dist > 4) dragState.moved = true;
      if (!dragState.moved) return;

      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
      node.x = Math.max(44, Math.min(graph.width - 44, pt.x));
      node.y = Math.max(30, Math.min(graph.height - 42, pt.y));
      stepPhysics(graph, 0.35);
      updatePositions();
    });

    const endDrag = (ev) => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const wasMoved = dragState.moved;
      dragState = null;
      node.pinned = false;
      if (!wasMoved) {
        selectedEdgeId = null;
        activeType = null;
        selectedNodeId = selectedNodeId === node.id ? null : node.id;
        updateInspectorAndTrace();
      }
    };

    g.addEventListener("pointerup", endDrag);
    g.addEventListener("pointercancel", endDrag);
    g.addEventListener("click", (ev) => ev.stopPropagation());
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        selectedEdgeId = null;
        activeType = null;
        selectedNodeId = selectedNodeId === node.id ? null : node.id;
        updateInspectorAndTrace();
      } else if (ev.key === "Escape") {
        selectedNodeId = null;
        selectedEdgeId = null;
        activeType = null;
        updateInspectorAndTrace();
      }
    });

    nodeLayer.appendChild(g);
    nodeEls.set(node.id, { group: g, halo, circle, tint, badge, label: labelEl });
  }

  svg.addEventListener("click", () => {
    if (!selectedNodeId && !selectedEdgeId && !activeType) return;
    selectedNodeId = null;
    selectedEdgeId = null;
    activeType = null;
    updateInspectorAndTrace();
  });

  hopBtn.addEventListener("click", () => {
    hopDepth = hopDepth === 1 ? 2 : 1;
    hopBtn.textContent = `${hopDepth}-hop`;
    updateInspectorAndTrace();
  });

  relayoutBtn.addEventListener("click", () => {
    if (animRaf) cancelAnimationFrame(animRaf);
    const prev = graph.nodes.map((n) => ({ x: n.x, y: n.y }));
    layoutSeed += 6;
    runLayout(graph, layoutSeed, 6, 220);
    const next = graph.nodes.map((n) => ({ x: n.x, y: n.y }));

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      updatePositions();
      return;
    }

    const start = performance.now();
    const duration = 340;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      graph.nodes.forEach((n, i) => {
        n.x = prev[i].x + (next[i].x - prev[i].x) * ease;
        n.y = prev[i].y + (next[i].y - prev[i].y) * ease;
      });
      updatePositions();
      if (t < 1) {
        animRaf = requestAnimationFrame(tick);
      } else {
        animRaf = null;
      }
    };
    animRaf = requestAnimationFrame(tick);
  });

  clearBtn.addEventListener("click", () => {
    selectedNodeId = null;
    selectedEdgeId = null;
    activeType = null;
    updateInspectorAndTrace();
  });

  applyThemeColors();
  updatePositions();
  updateInspectorAndTrace();

  figure._applyKgTheme = applyThemeColors;
}

function watchKgTheme() {
  const root = document.documentElement;
  if (root.dataset.kgThemeWatched === "true") return;
  root.dataset.kgThemeWatched = "true";

  new MutationObserver(() => {
    document.querySelectorAll(SELECTOR).forEach((figure) => {
      figure._applyKgTheme?.();
    });
  }).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-skin"] });
}

export function initKgDiagrams(container = document) {
  const figures = Array.from(container.querySelectorAll(SELECTOR));
  if (!figures.length) return;

  figures.forEach((figure) => {
    if (!figure.dataset.kgSrc) {
      const fallback = figure.querySelector(".mermaid-fallback");
      figure.dataset.kgSrc = encodeURIComponent(fallback ? fallback.textContent : figure.textContent);
    }
    mountKgFigure(figure);
  });

  watchKgTheme();
}
