/* Diagram Kit — renders, themes, orients and traces every Mermaid block. */

const SELECTOR = ".mermaid-diagram";
let colorCtx = null;

function cssColorToHex(value, fallback) {
  if (!value) return fallback;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) || /^rgba?\(/i.test(value)) {
    return value;
  }
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && !CSS.supports("color", value)) {
    return fallback;
  }
  try {
    if (!colorCtx) {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      colorCtx = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!colorCtx) return fallback;
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = "#000000";
    colorCtx.fillStyle = value;
    colorCtx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = colorCtx.getImageData(0, 0, 1, 1).data;
    if (a === 0 && !/transparent|\/\s*0\b/i.test(value)) return fallback;
    if (a < 255) {
      return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
    }
    return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  } catch {
    return fallback;
  }
}

function token(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function colorToken(name, fallback) {
  return cssColorToHex(token(name, fallback), fallback);
}

function chartPalette() {
  return Array.from({ length: 8 }, (_, i) => colorToken(`--chart-${i + 1}`, "#b4451f"));
}

function themeVariables() {
  const surface = colorToken("--color-surface", "#14171f");
  const surfaceHover = colorToken("--color-surface-hover", "#1c202b");
  const border = colorToken("--color-border", "#252a36");
  const text = colorToken("--color-text", "#f1f3f5");
  const accent = colorToken("--color-accent", "#f07143");
  const bg = colorToken("--color-bg", "#0d0f13");
  const clusterBg = colorToken("--diagram-cluster-bg", surfaceHover);
  const clusterBorder = colorToken("--diagram-cluster-border", border);
  const chart = chartPalette();

  return {
    primaryColor: surface,
    primaryTextColor: text,
    primaryBorderColor: border,
    lineColor: accent,
    secondaryColor: surfaceHover,
    tertiaryColor: bg,
    clusterBkg: clusterBg,
    clusterBorder: clusterBorder,
    labelTextColor: text,
    edgeLabelBackground: bg,
    nodeBorder: accent,
    nodeTextColor: text,
    actorBkg: surface,
    actorBorder: border,
    actorTextColor: text,
    activationBkgColor: surfaceHover,
    sequenceNumberColor: text,
    notesBkgColor: surface,
    notesBorderColor: border,
    pie1: chart[0],
    pie2: chart[1],
    pie3: chart[2],
    pie4: chart[3],
    pie5: chart[4],
    pie6: chart[5],
    pie7: chart[6],
    pie8: chart[7],
    pieStrokeWidth: "1.5px",
    pieTitleTextSize: "15px",
    pieSectionTextSize: "12px",
  };
}

function mermaidConfig() {
  return {
    startOnLoad: false,
    securityLevel: "loose",
    theme: "base",
    themeVariables: themeVariables(),
    fontFamily: token("--font-ui", "Inter, ui-sans-serif, system-ui, sans-serif"),
    flowchart: {
      nodeSpacing: 28,
      rankSpacing: 24,
      padding: 18,
      subGraphTitleMargin: { top: 10, bottom: 8 },
    },
    sequence: { useMaxWidth: true },
  };
}

let renderCount = 0;
let queue = Promise.resolve();

const VERTICAL = new Set(["TD", "TB", "BT"]);
const MIN_SCALE = 0.82;
const FLIP_GAIN = 1.15;
const MAX_HEIGHT_RATIO = 3.2;
const MAX_UPSCALE = 1.25;
const TALL_HEIGHT_PX = 480;

function diagramWidth() {
  const value = parseFloat(token("--diagram-max-width", "560px"));
  return Number.isFinite(value) ? value : 560;
}

function directionOf(source) {
  const match = source.match(/^\s*(?:graph|flowchart)\s+(TB|TD|BT|RL|LR)\b/im);
  return match ? match[1].toUpperCase() : null;
}

function forcedDirection(source) {
  const match = source.match(/%%\s*direction\s*:\s*(TB|TD|BT|RL|LR|keep|auto)\b/i);
  return match ? match[1].toUpperCase() : null;
}

function setDirection(source, direction) {
  return source.replace(/^(\s*(?:graph|flowchart)\s+)(TB|TD|BT|RL|LR)\b/im, `$1${direction}`);
}

function flipDirection(direction) {
  return VERTICAL.has(direction) ? "LR" : "TD";
}

function measure(svg, width) {
  const match = svg.match(/viewBox="([^"]+)"/);
  if (!match) return null;
  const parts = match[1].trim().split(/[\s,]+/).map(Number);
  const naturalWidth = parts[2];
  const naturalHeight = parts[3];
  if (!naturalWidth || !naturalHeight) return null;
  const scale = Math.min(width / naturalWidth, MAX_UPSCALE);
  return { scale, height: naturalHeight * scale, naturalWidth, naturalHeight };
}

async function draw(source) {
  renderCount += 1;
  try {
    const { svg } = await window.mermaid.render(`diagram-${renderCount}`, source);
    return svg;
  } catch {
    return null;
  }
}

async function pick(source, figure) {
  const authored = directionOf(source);
  const manual = figure?.dataset.forcedDirection?.toUpperCase();
  const forced = manual || forcedDirection(source);

  if (authored && forced && forced !== "AUTO" && forced !== "KEEP") {
    return { svg: await draw(setDirection(source, forced)), direction: forced };
  }

  const first = await draw(source);
  if (!first || !authored || forced === "KEEP") return { svg: first, direction: authored };

  const width = diagramWidth();
  const base = measure(first, width);
  if (!base) return { svg: first, direction: authored };

  const needsWidthFlip = base.scale < MIN_SCALE;
  const needsHeightFlip = VERTICAL.has(authored) && base.height > TALL_HEIGHT_PX && base.height > base.naturalWidth * 1.45;
  if (!needsWidthFlip && !needsHeightFlip) return { svg: first, direction: authored };

  const other = flipDirection(authored);
  const second = await draw(setDirection(source, other));
  const flipped = second ? measure(second, width) : null;
  if (!flipped) return { svg: first, direction: authored };

  if (needsWidthFlip && flipped.scale > base.scale * FLIP_GAIN && flipped.height <= width * MAX_HEIGHT_RATIO) {
    return { svg: second, direction: other };
  }
  if (needsHeightFlip && flipped.scale >= 0.72 && flipped.height < base.height * 0.78) {
    return { svg: second, direction: other };
  }
  return { svg: first, direction: authored };
}

async function render(figures, container) {
  if (typeof window.mermaid !== "object") return;
  window.mermaid.initialize(mermaidConfig());

  for (const figure of figures) {
    const source = figure.dataset.mermaidSrc;
    if (!source) continue;
    const { svg, direction } = await pick(source, figure);
    if (!svg) continue;
    const box = measure(svg, diagramWidth());
    if (box) {
      const fit = figure.dataset.diagramFit === "natural" ? box.naturalWidth : box.naturalWidth * MAX_UPSCALE;
      let width = Math.min(diagramWidth(), fit);
      if (figure.dataset.diagramFit !== "natural" && box.naturalHeight) {
        const renderedHeight = width * (box.naturalHeight / box.naturalWidth);
        const maxH = 520;
        if (renderedHeight > maxH) {
          width = Math.max(260, Math.round(maxH * (box.naturalWidth / box.naturalHeight)));
        }
      }
      figure.style.setProperty("--diagram-max-width", `${Math.round(width)}px`);
    }
    figure.innerHTML = svg;
    roomForLabels(figure.querySelector("svg"));
    if (direction) figure.dataset.direction = direction.toLowerCase();
  }

  initDiagramInteractions(container);
  initDiagramDraw(container);
}

function initDiagramDraw(container = document) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const figures = Array.from(container.querySelectorAll(SELECTOR));
  if (!figures.length || !("IntersectionObserver" in window)) return;

  const animateFigure = (figure) => {
    const svg = figure.querySelector("svg");
    if (!svg || svg.dataset.drawn === "true") return;
    svg.dataset.drawn = "true";

    const paths = Array.from(svg.querySelectorAll("path.flowchart-link"));
    const prepared = [];
    paths.forEach((path, idx) => {
      const dash = getComputedStyle(path).strokeDasharray;
      if (dash && dash !== "none") return;
      let length = 0;
      try {
        length = path.getTotalLength();
      } catch {
        return;
      }
      if (!length || !Number.isFinite(length)) return;
      path.style.strokeDasharray = `${length}`;
      path.style.strokeDashoffset = `${length}`;
      path.style.transition = `stroke-dashoffset 520ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(idx * 35, 280)}ms`;
      prepared.push(path);
    });

    if (!prepared.length) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        prepared.forEach((path) => {
          path.style.strokeDashoffset = "0";
        });
      });
    });

    setTimeout(() => {
      prepared.forEach((path) => {
        path.style.strokeDasharray = "";
        path.style.strokeDashoffset = "";
        path.style.transition = "";
      });
    }, 950);
  };

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        animateFigure(entry.target);
      });
    },
    { threshold: 0.12 },
  );

  figures.forEach((figure) => {
    if (figure.querySelector("svg:not([data-drawn='true'])")) {
      observer.observe(figure);
    }
  });
}

function roomForLabels(svg) {
  if (!svg) return;
  const pad = 10;
  svg.querySelectorAll("foreignObject").forEach((fo) => {
    const width = parseFloat(fo.getAttribute("width"));
    if (!Number.isFinite(width) || width <= 0) return;
    fo.setAttribute("width", String(width + pad));
    fo.setAttribute("x", String((parseFloat(fo.getAttribute("x")) || 0) - pad / 2));
  });
}

function schedule(figures, container) {
  queue = queue.then(() => render(figures, container)).catch(() => {});
  return queue;
}

function watchTheme() {
  const root = document.documentElement;
  if (root.dataset.mermaidWatched === "true") return;
  root.dataset.mermaidWatched = "true";

  new MutationObserver(() => {
    schedule(Array.from(document.querySelectorAll(SELECTOR)), document);
  }).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-skin"] });
}

const MERMAID_FALLBACK_CDNS = [
  "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js",
  "https://unpkg.com/mermaid@11/dist/mermaid.min.js",
];

let mermaidLoadPromise = null;

function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(script);
  });
}

async function ensureMermaid() {
  if (typeof window.mermaid === "object") return true;
  if (!mermaidLoadPromise) {
    mermaidLoadPromise = (async () => {
      for (const src of MERMAID_FALLBACK_CDNS) {
        if (typeof window.mermaid === "object") return true;
        try {
          await loadExternalScript(src);
          if (typeof window.mermaid === "object") return true;
        } catch {
          /* try next CDN */
        }
      }
      return typeof window.mermaid === "object";
    })();
  }
  return mermaidLoadPromise;
}

export async function initDiagrams(container = document) {
  const figures = Array.from(container.querySelectorAll(SELECTOR));
  if (!figures.length) return;

  figures.forEach((figure) => {
    if (!figure.dataset.mermaidSrc) {
      const fallback = figure.querySelector(".mermaid-fallback");
      figure.dataset.mermaidSrc = fallback ? fallback.textContent : figure.textContent;
    }
  });

  if (!(await ensureMermaid())) return;

  watchTheme();
  return render(figures, container);
}

function nodeKey(id) {
  const match = id.match(/-flowchart-(.+)-\d+$/);
  return match ? match[1] : null;
}

function edgeEndpoints(pair, nodes) {
  for (let i = 1; i < pair.length - 1; i += 1) {
    if (pair[i] !== "_") continue;
    const from = pair.slice(0, i);
    const to = pair.slice(i + 1);
    if (nodes.has(from) && nodes.has(to)) return [from, to];
  }
  return null;
}

function matchEdgeLabels(svg, links) {
  const candidates = Array.from(svg.querySelectorAll("g.edgeLabel")).filter(
    (label) => label.textContent.trim().length > 0,
  );
  if (!candidates.length || !links.length) return;

  const boxes = candidates.map((el) => {
    const r = el.getBoundingClientRect();
    return { el, x: r.left + r.width / 2, y: r.top + r.height / 2, used: false };
  });

  links.forEach((link) => {
    let midX;
    let midY;
    try {
      const len = link.el.getTotalLength();
      const pt = link.el.getPointAtLength(len * 0.5);
      const ctm = link.el.getScreenCTM();
      if (ctm) {
        midX = pt.x * ctm.a + pt.y * ctm.c + ctm.e;
        midY = pt.x * ctm.b + pt.y * ctm.d + ctm.f;
      }
    } catch {
      /* fallback to bbox */
    }
    if (!Number.isFinite(midX)) {
      const r = link.el.getBoundingClientRect();
      midX = r.left + r.width / 2;
      midY = r.top + r.height / 2;
    }

    let best = null;
    let bestDist = 42;
    for (const candidate of boxes) {
      if (candidate.used) continue;
      const dist = Math.hypot(candidate.x - midX, candidate.y - midY);
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
      }
    }
    if (best) {
      best.used = true;
      link.labelEl = best.el;
    }
  });
}

export function initDiagramInteractions(container = document) {
  container.querySelectorAll(SELECTOR).forEach((figure) => {
    const svg = figure.querySelector("svg");
    if (!svg || svg.dataset.traceReady === "true") return;

    const nodes = new Map();
    svg.querySelectorAll("g.node").forEach((group) => {
      const key = nodeKey(group.id);
      if (key) nodes.set(key, group);
    });
    if (!nodes.size) return;

    svg.dataset.traceReady = "true";

    const links = [];
    svg.querySelectorAll("path.flowchart-link").forEach((path) => {
      const match = path.id.match(/-L_(.+)_(\d+)$/);
      if (!match) return;
      const pair = edgeEndpoints(match[1], nodes);
      if (pair) links.push({ from: pair[0], to: pair[1], el: path, labelEl: null });
    });
    matchEdgeLabels(svg, links);

    const clusters = [];
    svg.querySelectorAll("g.cluster").forEach((group) => {
      const rect = group.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const members = new Set();
      nodes.forEach((node, key) => {
        const box = node.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        if (cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom) {
          members.add(key);
        }
      });
      if (members.size) clusters.push({ el: group, members });
    });

    const adjacency = new Map();
    nodes.forEach((_, key) => adjacency.set(key, new Set()));
    links.forEach(({ from, to }) => {
      adjacency.get(from)?.add(to);
      adjacency.get(to)?.add(from);
    });

    figure.querySelector(".diagram-bar")?.remove();

    const bar = document.createElement("div");
    bar.className = "diagram-bar";

    const status = document.createElement("span");
    status.className = "diagram-status";
    status.textContent = "Click a node to trace";

    const actions = document.createElement("span");
    actions.className = "diagram-actions";

    const currentDir = (figure.dataset.direction || "").toUpperCase();
    if (currentDir && !figure.closest(".code-flow") && forcedDirection(figure.dataset.mermaidSrc || "") !== "KEEP") {
      const nextDir = VERTICAL.has(currentDir) ? "LR" : "TD";
      const flipButton = document.createElement("button");
      flipButton.type = "button";
      flipButton.className = "diagram-btn";
      flipButton.textContent = nextDir;
      flipButton.title = `Switch layout to ${nextDir === "LR" ? "horizontal (left-to-right)" : "vertical (top-down)"}`;
      flipButton.setAttribute("aria-label", flipButton.title);
      flipButton.addEventListener("click", (event) => {
        event.stopPropagation();
        figure.dataset.forcedDirection = nextDir;
        schedule([figure], figure.parentElement || document);
      });
      actions.append(flipButton);
    }

    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "diagram-clear";
    clearButton.textContent = "Clear";
    clearButton.hidden = true;
    actions.append(clearButton);

    bar.append(status, actions);
    figure.prepend(bar);

    let active = null;

    const clear = () => {
      active = null;
      bar.classList.remove("is-tracing");
      status.textContent = "Click a node to trace";
      clearButton.hidden = true;
      svg.classList.remove("is-tracing");
      nodes.forEach((group) => group.classList.remove("is-lit", "is-self"));
      links.forEach((link) => {
        link.el.classList.remove("is-lit");
        link.labelEl?.classList.remove("is-lit");
      });
      clusters.forEach((cluster) => cluster.el.classList.remove("is-lit"));
    };

    const trace = (key) => {
      if (active === key) {
        clear();
        return;
      }
      active = key;
      const nodeEl = nodes.get(key);
      const labelEl = nodeEl?.querySelector(".nodeLabel") || nodeEl;
      const label = (labelEl?.innerHTML || nodeEl?.textContent || key)
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim() || key;
      let litLinks = 0;

      svg.classList.add("is-tracing");
      nodes.forEach((group, nodeId) => {
        group.classList.toggle("is-self", nodeId === key);
        group.classList.toggle("is-lit", nodeId === key || adjacency.get(key).has(nodeId));
      });
      links.forEach((link) => {
        const lit = link.from === key || link.to === key;
        if (lit) litLinks += 1;
        link.el.classList.toggle("is-lit", lit);
        link.labelEl?.classList.toggle("is-lit", lit);
      });
      clusters.forEach((cluster) => {
        const lit = Array.from(cluster.members).some(
          (member) => member === key || adjacency.get(key).has(member),
        );
        cluster.el.classList.toggle("is-lit", lit);
      });

      bar.classList.add("is-tracing");
      status.textContent = `Tracing: ${label} · ${litLinks} ${litLinks === 1 ? "link" : "links"}`;
      clearButton.hidden = false;
    };

    nodes.forEach((group, key) => {
      const label = group.textContent.replace(/\s+/g, " ").trim();
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      if (label) group.setAttribute("aria-label", `Trace connections for ${label}`);
      group.addEventListener("click", (event) => {
        event.stopPropagation();
        trace(key);
      });
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          trace(key);
        }
        if (event.key === "Escape") clear();
      });
    });

    figure.addEventListener("click", (event) => {
      if (event.target.closest("g.node, .diagram-clear")) return;
      clear();
    });
    svg.addEventListener("keydown", (event) => {
      if (event.key === "Escape") clear();
    });
    clearButton.addEventListener("click", clear);
  });
}
