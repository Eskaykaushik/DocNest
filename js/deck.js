import { showToast } from "./effects.js";

const PPTX_SRC = "https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js";

const BG = "F7F4EC";
const CARD = "FFFFFF";
const INK = "1D1A16";
const MUTED = "6B6254";
const ACCENT = "B4451F";
const ACCENT_SOFT = "F8EAE4";
const BORDER = "D9CEBA";
const SURFACE = "ECE5D7";
const CODE_BG = "11161D";
const CODE_HEAD = "181E27";
const CODE_TEXT = "E8E3D5";
const CODE_MUTED = "8B98A5";

const SLIDE_W = 13.333;
const SLIDE_H = 7.5;
const MARGIN = 0.78;
const CONTENT_W = SLIDE_W - MARGIN * 2;

const MAX_SLIDES = 45;
const MAX_BULLETS = 5;
const MAX_BULLET_SLIDES = 3;
const MAX_TABLE_ROWS = 6;
const MAX_CODE_LINES = 16;
const MAX_SOURCES = 6;

let pptxLoader = null;

function loadPptx() {
  if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS);
  if (pptxLoader) return pptxLoader;

  pptxLoader = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PPTX_SRC;
    script.async = true;
    script.onload = () =>
      window.PptxGenJS
        ? resolve(window.PptxGenJS)
        : reject(new Error("PptxGenJS did not load"));
    script.onerror = () => reject(new Error("Could not load the PPTX engine"));
    document.head.appendChild(script);
  });

  return pptxLoader;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readableText(el) {
  if (!el) return "";
  const clone = el.cloneNode(true);
  clone.querySelectorAll(".katex-mathml, .heading-anchor, script, style").forEach((n) => n.remove());
  return (clone.textContent || "").replace(/\s+/g, " ").trim();
}

function truncate(text, max) {
  if (!text || text.length <= max) return text || "";
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function firstSentence(text, max = 185) {
  const normalized = (text || "").replace(/\s+/g, " ").trim();
  const match = normalized.match(/^(.+?[.!?])(?:\s|$)/);
  return truncate(match ? match[1] : normalized, max);
}

function isSkippable(text) {
  return /^(next|previous|up next|that closes|wrapping up)\b/i.test(text) && text.length < 260;
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function chunkLines(code, size) {
  const lines = code.replace(/\t/g, "  ").replace(/\r/g, "").split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i += size) out.push(lines.slice(i, i + size));
  return out;
}

function extractBulletItem(el, max = 190) {
  const full = readableText(el);
  if (!full) return null;
  const strong = el.querySelector(":scope > strong, :scope > b");
  if (strong) {
    const lead = readableText(strong);
    if (lead && lead.length <= 64 && full.startsWith(lead)) {
      const rest = full.slice(lead.length).replace(/^\s*[:—–-]\s*/, "").trim();
      if (rest) {
        return {
          lead,
          body: truncate(rest, Math.max(60, max - lead.length)),
          raw: truncate(full, max),
        };
      }
    }
  }
  const dashIdx = full.indexOf(" — ");
  if (dashIdx > 2 && dashIdx <= 56) {
    const lead = full.slice(0, dashIdx).trim();
    const rest = full.slice(dashIdx + 3).trim();
    return {
      lead,
      body: truncate(rest, Math.max(60, max - lead.length)),
      raw: truncate(full, max),
    };
  }
  return { lead: "", body: firstSentence(full, max), raw: truncate(full, max) };
}

function extractTable(wrapEl) {
  const table = wrapEl.querySelector("table");
  if (!table) return null;
  const headers = Array.from(table.querySelectorAll("thead th")).map((th) => truncate(readableText(th), 48));
  let rows = Array.from(table.querySelectorAll("tbody tr"))
    .map((tr) => Array.from(tr.children).map((td) => truncate(readableText(td), 110)))
    .filter((r) => r.length > 0 && r.some(Boolean));

  if (!headers.length && rows.length > 1) {
    headers.push(...rows.shift());
  }
  if (!headers.length || !rows.length) return null;

  const colCount = headers.length;
  rows = rows.map((r) => {
    const padded = r.slice(0, colCount);
    while (padded.length < colCount) padded.push("");
    return padded;
  });
  return { headers, rows };
}

function extractWorked(el) {
  const title = readableText(el.querySelector(".worked-title")) || "Worked Example";
  const problem = truncate(readableText(el.querySelector(".worked-problem")), 340);
  const metaItems = Array.from(el.querySelectorAll(".worked-meta-item"));
  let given = "";
  let find = "";
  metaItems.forEach((item) => {
    const lbl = readableText(item.querySelector(".worked-meta-label")).toLowerCase();
    const clone = item.cloneNode(true);
    clone.querySelector(".worked-meta-label")?.remove();
    const val = truncate(readableText(clone), 200);
    if (lbl.includes("given") || lbl.includes("input")) given = val;
    else if (lbl.includes("find") || lbl.includes("output")) find = val;
  });

  const steps = Array.from(el.querySelectorAll(".worked-step")).map((li, idx) => {
    const label = readableText(li.querySelector(".worked-step-label"));
    const bodyEl = li.querySelector(".worked-step-body")?.cloneNode(true);
    bodyEl?.querySelector(".worked-step-label")?.remove();
    const body = truncate(readableText(bodyEl), 220);
    return { num: idx + 1, label, body };
  });

  let answer = "";
  const ansEl = el.querySelector(".worked-answer");
  if (ansEl) {
    const clone = ansEl.cloneNode(true);
    clone.querySelector(".worked-answer-label")?.remove();
    answer = truncate(readableText(clone), 240);
  }

  const noteEl = el.querySelector(".worked-note");
  const note = noteEl ? truncate(readableText(noteEl), 220) : "";
  const noteLabel = noteEl?.getAttribute("data-label") || "Takeaway";

  if (!problem && !steps.length && !answer) return null;
  return { title, problem, given, find, steps, answer, note, noteLabel };
}

function collectSections(articleEl) {
  const sections = [];
  let current = null;

  const ensure = () => {
    if (!current) {
      current = {
        title: "Overview",
        bullets: [],
        tables: [],
        worked: [],
        notes: [],
        code: [],
        diagrams: [],
        quizzes: [],
        callout: null,
        sources: [],
      };
      sections.push(current);
    }
    return current;
  };

  Array.from(articleEl.children).forEach((el) => {
    if (el.matches("h2")) {
      current = {
        title: readableText(el),
        bullets: [],
        tables: [],
        worked: [],
        notes: [],
        code: [],
        diagrams: [],
        quizzes: [],
        callout: null,
        sources: [],
      };
      sections.push(current);
      return;
    }

    if (el.matches("h3")) {
      const text = readableText(el);
      if (text) ensure().notes.push(text);
      return;
    }

    if (el.matches("p")) {
      const text = readableText(el);
      if (!text || isSkippable(text)) return;
      ensure().notes.push(text);
      const item = extractBulletItem(el, 185);
      if (item) ensure().bullets.push(item);
      return;
    }

    if (el.matches("ul, ol")) {
      const section = ensure();
      const isSources = /^sources|read further$/i.test(section.title);
      el.querySelectorAll(":scope > li").forEach((li) => {
        const text = readableText(li);
        if (!text) return;
        section.notes.push(text);
        if (isSources) {
          li.querySelectorAll("a[href]").forEach((anchor) => {
            section.sources.push({
              text: readableText(anchor) || anchor.getAttribute("href"),
              href: anchor.href,
            });
          });
          if (!li.querySelector("a[href]")) {
            section.sources.push({ text: truncate(text, 100), href: "" });
          }
        } else {
          const item = extractBulletItem(li, 180);
          if (item) section.bullets.push(item);
        }
      });
      return;
    }

    if (el.matches(".callout")) {
      const text = readableText(el);
      if (text) ensure().callout = truncate(text, 280);
      return;
    }

    if (el.matches(".worked-example")) {
      const worked = extractWorked(el);
      if (worked) ensure().worked.push(worked);
      return;
    }

    if (el.matches(".code-tabs")) {
      const block = el.querySelector(".code-block:not([hidden])") || el.querySelector(".code-block");
      const lang = block?.querySelector(".code-lang")?.textContent.trim() || "";
      const code = block?.querySelector("pre code")?.textContent || "";
      if (code.trim()) ensure().code.push({ lang, code });
      return;
    }

    if (el.matches(".code-block")) {
      const lang = el.querySelector(".code-lang")?.textContent.trim() || "";
      const code = el.querySelector("pre code")?.textContent || "";
      if (code.trim()) ensure().code.push({ lang, code });
      return;
    }

    if (el.matches(".mermaid-diagram, .kg-diagram")) {
      const caption = el.querySelector(".kg-title")?.textContent.trim() || "";
      ensure().diagrams.push({ caption });
      return;
    }

    if (el.matches(".quiz")) {
      const raw = el.getAttribute("data-quiz");
      if (!raw) return;
      try {
        ensure().quizzes.push(JSON.parse(decodeURIComponent(raw)));
      } catch {
        /* ignore malformed quiz data */
      }
      return;
    }

    if (el.matches(".table-wrap")) {
      const parsed = extractTable(el);
      if (parsed) {
        ensure().tables.push(parsed);
      } else {
        el.querySelectorAll("tbody tr").forEach((row) => {
          const cells = Array.from(row.children).map(readableText);
          if (cells.length < 2) return;
          ensure().bullets.push({
            lead: truncate(cells[0], 48),
            body: truncate(cells.slice(1).join(" — "), 145),
            raw: truncate(`${cells[0]}: ${cells.slice(1).join(" — ")}`, 180),
          });
        });
      }
      return;
    }

    if (el.matches("blockquote")) {
      const text = readableText(el);
      if (text) ensure().bullets.push({ lead: "", body: firstSentence(text), raw: truncate(text, 185) });
    }
  });

  return sections
    .map((section, index) => ({
      ...section,
      number: index + 1,
      notes: truncate(section.notes.join(" "), 2400),
    }))
    .filter(
      (section) =>
        section.bullets.length ||
        section.tables.length ||
        section.worked.length ||
        section.code.length ||
        section.diagrams.length ||
        section.quizzes.length ||
        section.sources.length ||
        section.callout
    );
}

function splitForeignObjectLines(label) {
  const html = label.innerHTML || "";
  const cleaned = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  const tmp = document.createElement("textarea");
  tmp.innerHTML = cleaned;
  return tmp.value
    .split("\n")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

async function svgToPng(svg) {
  const viewBox = svg.viewBox.baseVal;
  const width = viewBox.width || svg.clientWidth || 640;
  const height = viewBox.height || svg.clientHeight || 420;
  const screenWidth = svg.getBoundingClientRect().width || width;
  const unitScale = screenWidth / width || 1;
  const scale = 2;

  const clone = svg.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));

  const liveLabels = Array.from(svg.querySelectorAll("foreignObject"));
  const cloneLabels = Array.from(clone.querySelectorAll("foreignObject"));
  const ctm = svg.getScreenCTM();

  cloneLabels.forEach((target, index) => {
    const label = liveLabels[index];
    const lines = splitForeignObjectLines(label);

    if (!ctm || !lines.length) {
      target.remove();
      return;
    }

    const rect = label.getBoundingClientRect();
    const point = new DOMPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    ).matrixTransform(ctm.inverse());
    const computed = parseFloat(getComputedStyle(label).fontSize) || 14;
    const fontSize = Math.max(10, Math.min(16, computed / unitScale));
    const lineHeight = fontSize * 1.2;
    const startY = point.y - ((lines.length - 1) * lineHeight) / 2;

    const node = document.createElementNS("http://www.w3.org/2000/svg", "text");
    node.setAttribute("x", String(point.x));
    node.setAttribute("y", String(startY));
    node.setAttribute("text-anchor", "middle");
    node.setAttribute("dominant-baseline", "central");
    node.setAttribute("font-family", "Inter, Arial, sans-serif");
    node.setAttribute("font-size", String(fontSize));
    node.setAttribute("fill", `#${INK}`);

    lines.forEach((lineText, idx) => {
      const tspan = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
      tspan.setAttribute("x", String(point.x));
      if (idx > 0) tspan.setAttribute("dy", String(lineHeight));
      tspan.textContent = lineText;
      node.appendChild(tspan);
    });

    target.parentNode.replaceChild(node, target);
  });

  const xml = new XMLSerializer().serializeToString(clone);
  const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Diagram could not be rasterised"));
      img.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = `#${CARD}`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    return {
      dataUrl: canvas.toDataURL("image/png"),
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function captureDiagrams(articleEl) {
  if (!articleEl.querySelector(".mermaid-diagram, .kg-diagram")) return [];

  const root = document.documentElement;
  const previous = root.dataset.theme;
  const previousSkin = root.dataset.skin;
  const needsLight = previous !== "light";
  const needsPaper = Boolean(previousSkin) && previousSkin !== "paper";

  if (needsLight) root.dataset.theme = "light";
  if (needsPaper) root.dataset.skin = "paper";
  if (needsLight || needsPaper) await wait(900);

  const images = [];
  try {
    for (const figure of articleEl.querySelectorAll(".mermaid-diagram, .kg-diagram")) {
      const svg = figure.querySelector("svg");
      if (!svg) {
        images.push(null);
        continue;
      }
      try {
        images.push(await svgToPng(svg));
      } catch {
        images.push(null);
      }
    }
  } finally {
    if (needsLight) root.dataset.theme = previous;
    if (needsPaper) root.dataset.skin = previousSkin;
  }

  return images;
}

function planDeck(sections, diagrams) {
  const plan = [{ type: "cover" }];

  const agenda = sections
    .map((section) => section.title)
    .filter((title) => title && !/^(sources|read further|check yourself|glossary)$/i.test(title))
    .slice(0, 12);

  if (agenda.length > 1) plan.push({ type: "agenda", items: agenda });

  let diagramCursor = 0;

  for (const section of sections) {
    if (plan.length >= MAX_SLIDES - 1) break;

    if (section.sources.length) {
      chunk(section.sources, MAX_SOURCES).forEach((items, index) => {
        if (plan.length >= MAX_SLIDES - 1) return;
        plan.push({ type: "sources", section, items, continued: index > 0 });
      });
      continue;
    }

    const bulletChunks = chunk(section.bullets, MAX_BULLETS).slice(0, MAX_BULLET_SLIDES);

    if (!bulletChunks.length && section.callout && !section.worked.length && !section.tables.length) {
      plan.push({ type: "section", section, bullets: [], callout: section.callout, continued: false });
    }

    bulletChunks.forEach((bullets, index) => {
      if (plan.length >= MAX_SLIDES - 1) return;
      plan.push({
        type: "section",
        section,
        bullets,
        callout: index === 0 ? section.callout : null,
        continued: index > 0,
      });
    });

    section.tables.forEach((table) => {
      chunk(table.rows, MAX_TABLE_ROWS).forEach((rows, index) => {
        if (plan.length >= MAX_SLIDES - 1) return;
        plan.push({
          type: "table",
          section,
          headers: table.headers,
          rows,
          continued: index > 0,
        });
      });
    });

    section.worked.forEach((worked) => {
      if (plan.length >= MAX_SLIDES - 1) return;
      const stepChunks = worked.steps.length ? chunk(worked.steps, 3) : [[]];
      stepChunks.forEach((steps, index) => {
        if (plan.length >= MAX_SLIDES - 1) return;
        const isLast = index === stepChunks.length - 1;
        plan.push({
          type: "worked",
          section,
          worked,
          steps,
          isFirst: index === 0,
          isLast,
          continued: index > 0,
        });
      });
    });

    section.code.forEach((block) => {
      chunkLines(block.code, MAX_CODE_LINES).forEach((lines, index) => {
        if (plan.length >= MAX_SLIDES - 1) return;
        plan.push({ type: "code", section, lang: block.lang, lines, continued: index > 0 });
      });
    });

    section.diagrams.forEach((diagMeta) => {
      const image = diagrams[diagramCursor++];
      if (image && plan.length < MAX_SLIDES - 1) {
        plan.push({ type: "diagram", section, image, caption: diagMeta?.caption || "" });
      }
    });

    section.quizzes.forEach((quiz) => {
      (quiz.questions || []).slice(0, 3).forEach((question) => {
        if (plan.length >= MAX_SLIDES - 1) return;
        plan.push({ type: "quiz", section, question });
      });
    });
  }

  plan.push({ type: "closing" });
  return plan;
}

function kicker(slide, text) {
  slide.addText(text, {
    x: MARGIN,
    y: 0.48,
    w: CONTENT_W,
    h: 0.28,
    fontFace: "Consolas",
    fontSize: 9.5,
    bold: true,
    color: ACCENT,
    charSpacing: 2,
  });
}

function heading(slide, text, options = {}) {
  slide.addText(text, {
    x: MARGIN,
    y: 0.8,
    w: CONTENT_W,
    h: 0.85,
    fontFace: "Georgia",
    fontSize: options.size || 25,
    color: INK,
    valign: "top",
    fit: "shrink",
  });
}

function rule(slide, pptx, y) {
  slide.addShape(pptx.ShapeType.rect, {
    x: MARGIN,
    y,
    w: 1.15,
    h: 0.045,
    fill: { color: ACCENT },
    line: { color: ACCENT },
  });
}

function footer(slide, pptx, title, index, total) {
  slide.addShape(pptx.ShapeType.rect, {
    x: MARGIN,
    y: 6.94,
    w: CONTENT_W,
    h: 0.012,
    fill: { color: BORDER },
    line: { color: BORDER },
  });
  slide.addText(`DocNest  ·  ${truncate(title, 72)}`, {
    x: MARGIN,
    y: 7.02,
    w: CONTENT_W - 1.5,
    h: 0.28,
    fontFace: "Calibri",
    fontSize: 9,
    color: MUTED,
  });
  slide.addText(`${index} / ${total}`, {
    x: SLIDE_W - MARGIN - 1.3,
    y: 7.02,
    w: 1.3,
    h: 0.28,
    fontFace: "Consolas",
    fontSize: 9,
    color: MUTED,
    align: "right",
  });
}

function renderCover(slide, pptx, entry, meta) {
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.26,
    h: SLIDE_H,
    fill: { color: ACCENT },
    line: { color: ACCENT },
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.88,
    y: 0.58,
    w: 1.32,
    h: 0.32,
    fill: { color: ACCENT_SOFT },
    line: { color: ACCENT, width: 0.75 },
    rectRadius: 0.08,
  });
  slide.addText("DOCNEST", {
    x: 0.88,
    y: 0.59,
    w: 1.32,
    h: 0.3,
    fontFace: "Consolas",
    fontSize: 10,
    bold: true,
    color: ACCENT,
    charSpacing: 2,
    align: "center",
    valign: "middle",
  });

  const categoryLabel = entry.venue
    ? `${entry.venue} · ${entry.year}`
    : String(entry.category || "Tutorial").toUpperCase();

  slide.addText(categoryLabel, {
    x: 0.9,
    y: 1.5,
    w: 11.2,
    h: 0.32,
    fontFace: "Consolas",
    fontSize: 11,
    color: MUTED,
    charSpacing: 2,
  });

  slide.addText(entry.title, {
    x: 0.9,
    y: 1.88,
    w: 11.2,
    h: 2.25,
    fontFace: "Georgia",
    fontSize: 36,
    color: INK,
    valign: "top",
    fit: "shrink",
  });

  const subtitle = Array.isArray(entry.authors) && entry.authors.length
    ? truncate(entry.authors.join(", "), 120)
    : truncate(entry.description || "", 150);

  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.9,
      y: 4.18,
      w: 11.0,
      h: 0.68,
      fontFace: "Calibri",
      fontSize: 14,
      color: MUTED,
      valign: "top",
    });
  }

  rule(slide, pptx, 5.18);

  const mins = Math.max(1, Math.round(meta.wordCount / 210));
  const stats = [entry.difficulty || "Guide", `${meta.wordCount.toLocaleString()} words`, `~${mins} min read`];
  if (entry.subtopic) stats.splice(1, 0, entry.subtopic);

  slide.addText(stats.join("   ·   "), {
    x: 0.9,
    y: 5.42,
    w: 10.5,
    h: 0.36,
    fontFace: "Consolas",
    fontSize: 11,
    color: INK,
  });
}

function renderAgenda(slide, pptx, items) {
  kicker(slide, "WHAT YOU'LL LEARN");
  heading(slide, "In this deck");
  rule(slide, pptx, 1.66);

  const half = Math.ceil(items.length / 2);
  const drawColumn = (list, startNum, x) => {
    list.forEach((title, idx) => {
      const y = 1.96 + idx * 0.78;
      slide.addShape(pptx.ShapeType.roundRect, {
        x,
        y,
        w: 5.65,
        h: 0.62,
        fill: { color: CARD },
        line: { color: BORDER, width: 0.75 },
        rectRadius: 0.05,
      });
      slide.addShape(pptx.ShapeType.roundRect, {
        x: x + 0.14,
        y: y + 0.14,
        w: 0.42,
        h: 0.34,
        fill: { color: ACCENT_SOFT },
        line: { color: ACCENT_SOFT },
        rectRadius: 0.04,
      });
      slide.addText(String(startNum + idx).padStart(2, "0"), {
        x: x + 0.14,
        y: y + 0.14,
        w: 0.42,
        h: 0.34,
        fontFace: "Consolas",
        fontSize: 10,
        bold: true,
        color: ACCENT,
        align: "center",
        valign: "middle",
      });
      slide.addText(truncate(title, 62), {
        x: x + 0.68,
        y: y + 0.08,
        w: 4.82,
        h: 0.46,
        fontFace: "Calibri",
        fontSize: 13,
        color: INK,
        valign: "middle",
        fit: "shrink",
      });
    });
  };

  drawColumn(items.slice(0, half), 1, MARGIN);
  drawColumn(items.slice(half), half + 1, MARGIN + 6.1);
}

function renderSection(slide, pptx, item) {
  const { section, bullets, callout, continued } = item;
  kicker(slide, `SECTION ${String(section.number).padStart(2, "0")}${continued ? " · CONTINUED" : ""}`);
  heading(slide, section.title);
  rule(slide, pptx, 1.66);

  const areaTop = 1.94;
  const areaBottom = callout ? 5.26 : 6.72;
  const availH = areaBottom - areaTop;

  if (bullets.length) {
    const slotH = Math.min(0.92, availH / bullets.length);
    bullets.forEach((b, idx) => {
      const y = areaTop + idx * slotH;
      const cardH = Math.max(0.56, slotH - 0.12);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: MARGIN,
        y,
        w: CONTENT_W,
        h: cardH,
        fill: { color: CARD },
        line: { color: BORDER, width: 0.65 },
        rectRadius: 0.05,
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: MARGIN,
        y: y + 0.1,
        w: 0.06,
        h: cardH - 0.2,
        fill: { color: ACCENT },
        line: { color: ACCENT },
      });

      const runs = b.lead
        ? [
            { text: `${b.lead}  —  `, options: { bold: true, color: INK } },
            { text: b.body, options: { color: INK } },
          ]
        : [{ text: b.body, options: { color: INK } }];

      slide.addText(runs, {
        x: MARGIN + 0.22,
        y: y + 0.05,
        w: CONTENT_W - 0.36,
        h: cardH - 0.1,
        fontFace: "Calibri",
        fontSize: bullets.length <= 4 ? 14.5 : 13.5,
        valign: "middle",
        fit: "shrink",
      });
    });
  }

  if (callout) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: MARGIN,
      y: 5.42,
      w: CONTENT_W,
      h: 1.24,
      fill: { color: ACCENT_SOFT },
      line: { color: ACCENT, width: 0.85 },
      rectRadius: 0.06,
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: MARGIN,
      y: 5.42,
      w: 0.09,
      h: 1.24,
      fill: { color: ACCENT },
      line: { color: ACCENT },
    });
    slide.addText(callout, {
      x: MARGIN + 0.24,
      y: 5.5,
      w: CONTENT_W - 0.42,
      h: 1.08,
      fontFace: "Calibri",
      fontSize: 12.5,
      italic: true,
      color: INK,
      valign: "middle",
      fit: "shrink",
    });
  }

  if (section.notes) slide.addNotes(section.notes);
}

function renderTable(slide, pptx, item) {
  const { section, headers, rows, continued } = item;
  kicker(slide, `SECTION ${String(section.number).padStart(2, "0")} · COMPARISON${continued ? " · CONTINUED" : ""}`);
  heading(slide, section.title, { size: 22 });
  rule(slide, pptx, 1.62);

  const tableRows = [
    headers.map((h) => ({
      text: h,
      options: {
        bold: true,
        color: "FFFFFF",
        fill: { color: ACCENT },
        fontFace: "Calibri",
        fontSize: 12,
        valign: "middle",
      },
    })),
    ...rows.map((r, rIdx) =>
      r.map((cell, cIdx) => ({
        text: cell,
        options: {
          bold: cIdx === 0,
          color: INK,
          fill: { color: rIdx % 2 === 0 ? CARD : SURFACE },
          fontFace: "Calibri",
          fontSize: 11.5,
          valign: "middle",
        },
      }))
    ),
  ];

  const colW = Array(headers.length).fill(CONTENT_W / headers.length);
  if (headers.length >= 3) {
    colW[0] = CONTENT_W * 0.24;
    const rem = (CONTENT_W - colW[0]) / (headers.length - 1);
    for (let i = 1; i < headers.length; i += 1) colW[i] = rem;
  }

  slide.addTable(tableRows, {
    x: MARGIN,
    y: 1.88,
    w: CONTENT_W,
    colW,
    rowH: Math.min(0.74, 4.75 / tableRows.length),
    border: { type: "solid", color: BORDER, pt: 0.75 },
    margin: [5, 8, 5, 8],
    autoPage: false,
  });

  if (section.notes) slide.addNotes(section.notes);
}

function renderWorked(slide, pptx, item) {
  const { section, worked, steps, isFirst, isLast, continued } = item;
  kicker(slide, `WORKED EXAMPLE${continued ? " · CONTINUED" : ""}`);
  heading(slide, worked.title || section.title, { size: 22 });
  rule(slide, pptx, 1.6);

  let cursorY = 1.82;

  if (isFirst && worked.problem) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: MARGIN,
      y: cursorY,
      w: CONTENT_W,
      h: 0.88,
      fill: { color: CARD },
      line: { color: BORDER, width: 0.75 },
      rectRadius: 0.05,
    });
    slide.addText(
      [
        { text: "Problem: ", options: { bold: true, color: ACCENT } },
        { text: worked.problem, options: { color: INK } },
      ],
      {
        x: MARGIN + 0.18,
        y: cursorY + 0.06,
        w: CONTENT_W - 0.36,
        h: 0.76,
        fontFace: "Calibri",
        fontSize: 12,
        valign: "middle",
        fit: "shrink",
      }
    );
    cursorY += 0.98;
  }

  if (isFirst && (worked.given || worked.find)) {
    const halfW = (CONTENT_W - 0.24) / 2;
    const boxes = [
      { label: "GIVEN", text: worked.given, x: MARGIN },
      { label: "FIND", text: worked.find, x: MARGIN + halfW + 0.24 },
    ];
    boxes.forEach((b) => {
      if (!b.text) return;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: b.x,
        y: cursorY,
        w: halfW,
        h: 0.72,
        fill: { color: SURFACE },
        line: { color: BORDER, width: 0.75 },
        rectRadius: 0.05,
      });
      slide.addText(
        [
          { text: `${b.label}  `, options: { bold: true, color: ACCENT, fontFace: "Consolas", fontSize: 9.5 } },
          { text: b.text, options: { color: INK, fontFace: "Calibri", fontSize: 11.5 } },
        ],
        {
          x: b.x + 0.14,
          y: cursorY + 0.06,
          w: halfW - 0.28,
          h: 0.6,
          valign: "middle",
          fit: "shrink",
        }
      );
    });
    cursorY += 0.84;
  }

  if (steps.length) {
    const footerReserve = isLast && worked.answer ? 1.38 : 0.3;
    const avail = Math.max(1.5, 6.72 - footerReserve - cursorY);
    const stepH = Math.min(0.84, avail / steps.length);

    steps.forEach((st, idx) => {
      const y = cursorY + idx * stepH;
      const boxH = Math.max(0.54, stepH - 0.1);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: MARGIN,
        y,
        w: CONTENT_W,
        h: boxH,
        fill: { color: CARD },
        line: { color: BORDER, width: 0.65 },
        rectRadius: 0.05,
      });
      slide.addShape(pptx.ShapeType.roundRect, {
        x: MARGIN + 0.14,
        y: y + (boxH - 0.32) / 2,
        w: 0.34,
        h: 0.32,
        fill: { color: ACCENT_SOFT },
        line: { color: ACCENT, width: 0.6 },
        rectRadius: 0.04,
      });
      slide.addText(String(st.num), {
        x: MARGIN + 0.14,
        y: y + (boxH - 0.32) / 2,
        w: 0.34,
        h: 0.32,
        fontFace: "Consolas",
        fontSize: 10,
        bold: true,
        color: ACCENT,
        align: "center",
        valign: "middle",
      });
      const runs = st.label
        ? [
            { text: `${st.label}: `, options: { bold: true, color: INK } },
            { text: st.body, options: { color: INK } },
          ]
        : [{ text: st.body, options: { color: INK } }];
      slide.addText(runs, {
        x: MARGIN + 0.6,
        y: y + 0.04,
        w: CONTENT_W - 0.76,
        h: boxH - 0.08,
        fontFace: "Calibri",
        fontSize: 11.5,
        valign: "middle",
        fit: "shrink",
      });
    });
    cursorY += steps.length * stepH + 0.08;
  }

  if (isLast && worked.answer) {
    const ansY = Math.max(cursorY, 5.42);
    const ansH = worked.note ? 0.66 : 1.05;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: MARGIN,
      y: ansY,
      w: CONTENT_W,
      h: ansH,
      fill: { color: ACCENT_SOFT },
      line: { color: ACCENT, width: 0.85 },
      rectRadius: 0.05,
    });
    slide.addText(
      [
        { text: "ANSWER  ", options: { bold: true, color: ACCENT, fontFace: "Consolas", fontSize: 10 } },
        { text: worked.answer, options: { bold: true, color: INK, fontFace: "Calibri", fontSize: 12.5 } },
      ],
      {
        x: MARGIN + 0.18,
        y: ansY + 0.04,
        w: CONTENT_W - 0.36,
        h: ansH - 0.08,
        valign: "middle",
        fit: "shrink",
      }
    );
    if (worked.note) {
      slide.addText(`${worked.noteLabel}: ${worked.note}`, {
        x: MARGIN + 0.06,
        y: ansY + ansH + 0.08,
        w: CONTENT_W - 0.12,
        h: 0.48,
        fontFace: "Calibri",
        fontSize: 11,
        italic: true,
        color: MUTED,
        valign: "top",
        fit: "shrink",
      });
    }
  }

  if (section.notes) slide.addNotes(section.notes);
}

function renderCode(slide, pptx, item) {
  const { section, lang, lines, continued } = item;
  kicker(slide, `SECTION ${String(section.number).padStart(2, "0")} · CODE${continued ? " · CONTINUED" : ""}`);
  heading(slide, section.title, { size: 20 });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN,
    y: 1.66,
    w: CONTENT_W,
    h: 5.05,
    fill: { color: CODE_BG },
    line: { color: CODE_BG },
    rectRadius: 0.07,
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN,
    y: 1.66,
    w: CONTENT_W,
    h: 0.42,
    fill: { color: CODE_HEAD },
    line: { color: CODE_HEAD },
    rectRadius: 0.07,
  });

  ["FF5F56", "FFBD2E", "27C93F"].forEach((dotColor, i) => {
    slide.addShape(pptx.ShapeType.ellipse, {
      x: MARGIN + 0.22 + i * 0.2,
      y: 1.81,
      w: 0.11,
      h: 0.11,
      fill: { color: dotColor },
      line: { color: dotColor },
    });
  });

  slide.addText((lang || "code").toUpperCase(), {
    x: MARGIN + 0.92,
    y: 1.72,
    w: 4,
    h: 0.3,
    fontFace: "Consolas",
    fontSize: 9.5,
    bold: true,
    color: CODE_MUTED,
    charSpacing: 1.5,
    valign: "middle",
  });

  slide.addText(
    lines.map((line) => ({
      text: line.length ? line : " ",
      options: { breakLine: true },
    })),
    {
      x: MARGIN + 0.26,
      y: 2.2,
      w: CONTENT_W - 0.52,
      h: 4.35,
      fontFace: "Consolas",
      fontSize: 10,
      color: CODE_TEXT,
      valign: "top",
      lineSpacingMultiple: 1.15,
    }
  );
}

function renderDiagram(slide, pptx, item) {
  const { section, image, caption } = item;
  kicker(slide, `SECTION ${String(section.number).padStart(2, "0")} · DIAGRAM`);
  heading(slide, caption || section.title, { size: 21 });

  const frameX = MARGIN;
  const frameY = 1.66;
  const frameW = CONTENT_W;
  const frameH = 5.02;

  slide.addShape(pptx.ShapeType.roundRect, {
    x: frameX,
    y: frameY,
    w: frameW,
    h: frameH,
    fill: { color: CARD },
    line: { color: BORDER, width: 0.85 },
    rectRadius: 0.06,
  });

  const maxWidth = frameW - 0.5;
  const maxHeight = frameH - 0.4;
  const ratio = image.width / image.height || 1;
  let width = maxWidth;
  let height = width / ratio;

  if (height > maxHeight) {
    height = maxHeight;
    width = height * ratio;
  }

  slide.addImage({
    data: image.dataUrl.replace(/^data:/, ""),
    x: frameX + (frameW - width) / 2,
    y: frameY + (frameH - height) / 2,
    w: width,
    h: height,
  });
}

function renderSources(slide, pptx, item) {
  const { items, continued } = item;
  kicker(slide, `SOURCES${continued ? " · CONTINUED" : ""}`);
  heading(slide, "Sources & further reading", { size: 24 });
  rule(slide, pptx, 1.66);

  items.forEach((source, index) => {
    const y = 1.94 + index * 0.8;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: MARGIN,
      y,
      w: CONTENT_W,
      h: 0.68,
      fill: { color: CARD },
      line: { color: BORDER, width: 0.65 },
      rectRadius: 0.05,
    });
    slide.addText(truncate(source.text, 92), {
      x: MARGIN + 0.18,
      y: y + 0.08,
      w: CONTENT_W - 0.36,
      h: 0.28,
      fontFace: "Calibri",
      fontSize: 13,
      bold: true,
      color: INK,
      valign: "top",
    });
    if (source.href) {
      slide.addText(truncate(source.href, 110), {
        x: MARGIN + 0.18,
        y: y + 0.36,
        w: CONTENT_W - 0.36,
        h: 0.24,
        fontFace: "Consolas",
        fontSize: 9,
        color: ACCENT,
        hyperlink: { url: source.href },
        valign: "top",
      });
    }
  });
}

function renderQuiz(slide, pptx, item) {
  const { section, question } = item;
  kicker(slide, "CHECK YOURSELF");
  heading(slide, section.title, { size: 19 });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN,
    y: 1.68,
    w: CONTENT_W,
    h: 1.28,
    fill: { color: CARD },
    line: { color: BORDER, width: 0.75 },
    rectRadius: 0.06,
  });
  slide.addText(question.q, {
    x: MARGIN + 0.22,
    y: 1.76,
    w: CONTENT_W - 0.44,
    h: 1.12,
    fontFace: "Calibri",
    fontSize: 17,
    bold: true,
    color: INK,
    valign: "middle",
    fit: "shrink",
  });

  const letters = ["A", "B", "C", "D", "E", "F"];
  const options = (question.options || []).slice(0, 4);
  const colW = (CONTENT_W - 0.26) / 2;

  options.forEach((option, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = MARGIN + col * (colW + 0.26);
    const y = 3.22 + row * 1.56;
    const h = 1.34;

    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y,
      w: colW,
      h,
      fill: { color: CARD },
      line: { color: BORDER, width: 0.75 },
      rectRadius: 0.06,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.16,
      y: y + 0.18,
      w: 0.36,
      h: 0.34,
      fill: { color: ACCENT_SOFT },
      line: { color: ACCENT, width: 0.6 },
      rectRadius: 0.04,
    });
    slide.addText(letters[index] || "·", {
      x: x + 0.16,
      y: y + 0.18,
      w: 0.36,
      h: 0.34,
      fontFace: "Consolas",
      fontSize: 11,
      bold: true,
      color: ACCENT,
      align: "center",
      valign: "middle",
    });
    slide.addText(option, {
      x: x + 0.64,
      y: y + 0.14,
      w: colW - 0.8,
      h: h - 0.28,
      fontFace: "Calibri",
      fontSize: 13,
      color: INK,
      valign: "middle",
      fit: "shrink",
    });
  });

  slide.addText("Answer & explanation included in presenter speaker notes.", {
    x: MARGIN,
    y: 6.42,
    w: CONTENT_W,
    h: 0.28,
    fontFace: "Consolas",
    fontSize: 9.5,
    color: MUTED,
  });

  const answer = (question.options || [])[question.answer];
  slide.addNotes(
    `Answer: ${letters[question.answer] || ""} — ${answer || ""}${question.why ? `. ${question.why}` : ""}`
  );
}

function renderClosing(slide, pptx, entry, meta) {
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.26,
    h: SLIDE_H,
    fill: { color: ACCENT },
    line: { color: ACCENT },
  });
  kicker(slide, "KEEP READING");
  slide.addText(entry.title, {
    x: MARGIN,
    y: 1.25,
    w: 11.2,
    h: 1.75,
    fontFace: "Georgia",
    fontSize: 30,
    color: INK,
    valign: "top",
    fit: "shrink",
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN,
    y: 3.18,
    w: CONTENT_W,
    h: 0.72,
    fill: { color: CARD },
    line: { color: BORDER, width: 0.75 },
    rectRadius: 0.05,
  });
  slide.addText(meta.url, {
    x: MARGIN + 0.2,
    y: 3.24,
    w: CONTENT_W - 0.4,
    h: 0.6,
    fontFace: "Consolas",
    fontSize: 12,
    color: ACCENT,
    valign: "middle",
    hyperlink: { url: meta.url },
  });

  rule(slide, pptx, 4.28);
  slide.addText("Exported from DocNest. Slides are a summary — open the link above for interactive graphs, worked math, and quizzes.", {
    x: MARGIN,
    y: 4.54,
    w: 9.8,
    h: 0.8,
    fontFace: "Calibri",
    fontSize: 12.5,
    color: MUTED,
  });
}

function renderPlan(pptx, plan, entry, meta) {
  plan.forEach((item, index) => {
    const slide = pptx.addSlide();
    slide.background = { color: BG };

    if (item.type === "cover") renderCover(slide, pptx, entry, meta);
    else if (item.type === "agenda") renderAgenda(slide, pptx, item.items);
    else if (item.type === "section") renderSection(slide, pptx, item);
    else if (item.type === "table") renderTable(slide, pptx, item);
    else if (item.type === "worked") renderWorked(slide, pptx, item);
    else if (item.type === "code") renderCode(slide, pptx, item);
    else if (item.type === "diagram") renderDiagram(slide, pptx, item);
    else if (item.type === "sources") renderSources(slide, pptx, item);
    else if (item.type === "quiz") renderQuiz(slide, pptx, item);
    else if (item.type === "closing") renderClosing(slide, pptx, entry, meta);

    if (item.type !== "cover") footer(slide, pptx, entry.title, index + 1, plan.length);
  });
}

export async function buildDeck({ entry, articleEl, url, wordCount }) {
  const sections = collectSections(articleEl);
  const diagrams = await captureDiagrams(articleEl);
  const plan = planDeck(sections, diagrams);

  const PptxGenJS = await loadPptx();
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "DOCNEST_16X9", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "DOCNEST_16X9";
  pptx.author = "DocNest";
  pptx.title = entry.title;
  pptx.subject = entry.description || "DocNest tutorial";

  renderPlan(pptx, plan, entry, {
    wordCount,
    url,
  });

  return { pptx, slideCount: plan.length };
}

export async function downloadDeck(options) {
  const { pptx, slideCount } = await buildDeck(options);
  await pptx.writeFile({ fileName: `docnest-${options.entry.id}.pptx` });
  return slideCount;
}

export function initDeckButton({ button, entry, articleEl, url, wordCount }) {
  if (!button) return;

  const label = button.querySelector(".deck-label");

  button.addEventListener("click", async () => {
    if (button.disabled) return;

    const original = label?.textContent || "Download PPT";
    button.disabled = true;
    button.classList.add("is-busy");
    button.setAttribute("aria-busy", "true");
    if (label) label.textContent = "Building…";

    try {
      const slideCount = await downloadDeck({
        entry,
        articleEl,
        url,
        wordCount,
      });
      showToast(`Deck downloaded — ${slideCount} slides`);
    } catch (error) {
      console.error(error);
      showToast("Couldn't build the deck — try again");
    } finally {
      button.disabled = false;
      button.classList.remove("is-busy");
      button.removeAttribute("aria-busy");
      if (label) label.textContent = original;
    }
  });
}
