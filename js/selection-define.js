import { renderMarkdown, initMath } from "./markdown.js";
import {
  warmTeacherApi,
  streamQuickAnswer,
  openChatWithContext,
} from "./chat.js";

const MIN_CHARS = 2;
const MAX_CHARS = 160;
const MAX_SNIPPET_CHARS = 350;
const CACHE_KEY = "docnest.define.v1";
const MAX_CACHE_ENTRIES = 30;
const VIEWPORT_GUTTER = 12;
const BLOCK_SELECTOR = "p, li, td, th, blockquote, pre, h1, h2, h3, h4";
const EXCLUDED_SELECTOR =
  ".quiz, .playground, .challenge, .kg-diagram, .mermaid-diagram, .copy-btn, .code-flow-btn, .heading-anchor, button, input, textarea, select, [contenteditable='true']";

let activeCleanup = null;

function normalizeText(text) {
  return String(text || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clampSnippet(fullText, selectionText) {
  const clean = normalizeText(fullText);
  if (clean.length <= MAX_SNIPPET_CHARS) return clean;
  const idx = clean.toLowerCase().indexOf(selectionText.toLowerCase());
  if (idx === -1) return `${clean.slice(0, MAX_SNIPPET_CHARS - 1).trimEnd()}…`;
  const half = Math.floor((MAX_SNIPPET_CHARS - selectionText.length) / 2);
  let start = Math.max(0, idx - half);
  let end = Math.min(clean.length, start + MAX_SNIPPET_CHARS);
  if (end === clean.length) start = Math.max(0, end - MAX_SNIPPET_CHARS);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function extractCleanRangeText(range) {
  const fragment = range.cloneContents();
  fragment
    .querySelectorAll(".katex-mathml, .copy-btn, .code-flow-btn, .heading-anchor, button")
    .forEach((node) => node.remove());
  return normalizeText(fragment.textContent);
}

function getElementFromNode(node) {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
}

function countTouchedBlocks(range, contentEl) {
  const startEl = getElementFromNode(range.startContainer)?.closest(BLOCK_SELECTOR);
  const endEl = getElementFromNode(range.endContainer)?.closest(BLOCK_SELECTOR);
  if (!startEl && !endEl) return 0;
  if (startEl === endEl) return 1;
  const blocks = Array.from(contentEl.querySelectorAll(BLOCK_SELECTOR));
  const i = blocks.indexOf(startEl);
  const j = blocks.indexOf(endEl);
  if (i === -1 || j === -1) return 2;
  return Math.abs(j - i) + 1;
}

function findNearestHeading(startEl, contentEl) {
  const headings = Array.from(contentEl.querySelectorAll("h2, h3"));
  let current = "";
  for (const h of headings) {
    const pos = h.compareDocumentPosition(startEl);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING || h.contains(startEl)) {
      const clone = h.cloneNode(true);
      clone.querySelectorAll(".heading-anchor, button").forEach((n) => n.remove());
      current = normalizeText(clone.textContent);
    } else {
      break;
    }
  }
  return current;
}

function extractSelectionData(contentEl) {
  if (document.body.classList.contains("pen-active")) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;

  const range = sel.getRangeAt(0);
  const commonEl = getElementFromNode(range.commonAncestorContainer);
  const startEl = getElementFromNode(range.startContainer);
  const endEl = getElementFromNode(range.endContainer);

  if (!commonEl || !startEl || !endEl) return null;
  if (!contentEl.contains(startEl) || !contentEl.contains(endEl)) return null;
  if (startEl.closest(EXCLUDED_SELECTOR) || endEl.closest(EXCLUDED_SELECTOR)) return null;
  if (countTouchedBlocks(range, contentEl) > 2) return null;

  const text = extractCleanRangeText(range);
  if (text.length < MIN_CHARS || text.length > MAX_CHARS) return null;

  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;

  const blockEl = startEl.closest(BLOCK_SELECTOR);
  let blockText = "";
  if (blockEl) {
    const clone = blockEl.cloneNode(true);
    clone
      .querySelectorAll(".katex-mathml, .copy-btn, .code-flow-btn, .heading-anchor, button")
      .forEach((n) => n.remove());
    blockText = clone.textContent || "";
  }

  return {
    text,
    range: range.cloneRange(),
    rect,
    isCode: Boolean(startEl.closest("pre, code") && endEl.closest("pre, code")),
    heading: findNearestHeading(startEl, contentEl),
    snippet: clampSnippet(blockText || text, text),
  };
}

function loadCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveCache(cache) {
  try {
    const keys = Object.keys(cache);
    while (keys.length > MAX_CACHE_ENTRIES) {
      delete cache[keys.shift()];
    }
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* ignore storage errors */
  }
}

function cacheKeyFor(heading, text) {
  return `${window.location.pathname}${window.location.search}\u0000${heading}\u0000${text.toLowerCase()}`;
}

function buildDefinePrompt(data, pageCtx) {
  const pageTitle = pageCtx?.title || "DocNest";
  const pageKind = pageCtx?.kind || "article";
  const section = data.heading || "Introduction";
  if (data.isCode) {
    return (
      `Explain what "${data.text}" does in this code snippet in 1-2 crisp sentences ` +
      `(max 45 words, no preamble, no repetition).\n` +
      `Page: ${pageKind} "${pageTitle}" | Section: "${section}"\n` +
      `Code: "${data.snippet}"`
    );
  }
  return (
    `Define or explain "${data.text}" strictly as used in this context in 1-2 crisp sentences ` +
    `(max 45 words, no preamble, no repetition).\n` +
    `Page: ${pageKind} "${pageTitle}" | Section: "${section}"\n` +
    `Excerpt: "${data.snippet}"`
  );
}

function positionFloatingBox(el, rect, { preferBelow = false, gap = 8 } = {}) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const box = el.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const left = Math.max(
    VIEWPORT_GUTTER,
    Math.min(center - box.width / 2, vw - box.width - VIEWPORT_GUTTER)
  );

  const spaceAbove = rect.top - VIEWPORT_GUTTER;
  const spaceBelow = vh - rect.bottom - VIEWPORT_GUTTER;
  let placeBelow = preferBelow;
  if (placeBelow && spaceBelow < box.height + gap && spaceAbove >= box.height + gap) {
    placeBelow = false;
  } else if (!placeBelow && spaceAbove < box.height + gap && spaceBelow >= box.height + gap) {
    placeBelow = true;
  }

  const rawTop = placeBelow ? rect.bottom + gap : rect.top - box.height - gap;
  const top = Math.max(
    VIEWPORT_GUTTER,
    Math.min(rawTop, vh - box.height - VIEWPORT_GUTTER)
  );

  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

export function initSelectionDefine({ contentEl, getContext }) {
  if (!contentEl) return () => {};
  activeCleanup?.();

  const ac = new AbortController();
  const { signal } = ac;
  const coarsePointer = window.matchMedia("(pointer: coarse)");

  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = "define-pill";
  pill.hidden = true;
  pill.setAttribute("aria-label", "Define selected text in context");
  pill.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/>' +
    "</svg>" +
    '<span class="define-pill-label">Define</span>';

  const popover = document.createElement("div");
  popover.className = "define-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", "Contextual definition");
  popover.hidden = true;
  popover.innerHTML = `
    <div class="define-popover-header">
      <div class="define-popover-title-wrap">
        <span class="define-popover-term"></span>
        <span class="define-popover-context"></span>
      </div>
      <div class="define-popover-actions">
        <button type="button" class="define-popover-btn define-popover-refresh" aria-label="Refresh definition" title="Refresh definition">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>
          </svg>
        </button>
        <button type="button" class="define-popover-btn define-popover-close" aria-label="Close definition" title="Close (Esc)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18"/>
          </svg>
        </button>
      </div>
    </div>
    <div class="define-popover-body" aria-live="polite"></div>
    <div class="define-popover-footer">
      <button type="button" class="define-popover-owl">Ask Mr. Owl →</button>
    </div>
  `;

  document.body.append(pill, popover);

  const pillLabel = pill.querySelector(".define-pill-label");
  const termEl = popover.querySelector(".define-popover-term");
  const contextEl = popover.querySelector(".define-popover-context");
  const bodyEl = popover.querySelector(".define-popover-body");
  const refreshBtn = popover.querySelector(".define-popover-refresh");
  const closeBtn = popover.querySelector(".define-popover-close");
  const owlBtn = popover.querySelector(".define-popover-owl");

  let currentSelection = null;
  let popoverSelection = null;
  let lastAnswer = "";
  let requestAbort = null;
  let selectionTimer = 0;
  let positionFrame = 0;

  const hidePill = () => {
    pill.hidden = true;
    currentSelection = null;
  };

  const abortFetch = () => {
    if (requestAbort) {
      requestAbort.abort();
      requestAbort = null;
    }
  };

  const closePopover = () => {
    abortFetch();
    popover.hidden = true;
    popover.classList.remove("is-loading", "is-error");
    popoverSelection = null;
    lastAnswer = "";
  };

  const syncFloatingPositions = () => {
    positionFrame = 0;
    const vh = window.innerHeight;
    if (!pill.hidden && currentSelection?.range) {
      const rect = currentSelection.range.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > vh || (rect.width === 0 && rect.height === 0)) {
        hidePill();
      } else {
        currentSelection.rect = rect;
        positionFloatingBox(pill, rect, { preferBelow: coarsePointer.matches, gap: 8 });
      }
    }
    if (!popover.hidden && popoverSelection?.range) {
      const rect = popoverSelection.range.getBoundingClientRect();
      if (rect.bottom < -40 || rect.top > vh + 40) {
        closePopover();
      } else if (rect.width > 0 || rect.height > 0) {
        popoverSelection.rect = rect;
        positionFloatingBox(popover, rect, { preferBelow: true, gap: 10 });
      }
    }
  };

  const scheduleReposition = () => {
    if (positionFrame || (pill.hidden && popover.hidden)) return;
    positionFrame = requestAnimationFrame(syncFloatingPositions);
  };

  const updatePillFromSelection = () => {
    if (!popover.hidden) return;
    const data = extractSelectionData(contentEl);
    if (!data) {
      hidePill();
      return;
    }
    currentSelection = data;
    pillLabel.textContent = data.isCode ? "Explain" : "Define";
    pill.hidden = false;
    positionFloatingBox(pill, data.rect, { preferBelow: coarsePointer.matches, gap: 8 });
    warmTeacherApi();
  };

  const schedulePillUpdate = (delayMs = 20) => {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(updatePillFromSelection, delayMs);
  };

  const renderDefinitionText = (markdownText) => {
    bodyEl.innerHTML = renderMarkdown(markdownText);
    initMath(bodyEl);
  };

  const openDefinition = async ({ forceLive = false } = {}) => {
    const data = popoverSelection || currentSelection;
    if (!data) return;

    popoverSelection = data;
    hidePill();
    abortFetch();

    const pageCtx = getContext?.() || null;
    const cacheKey = cacheKeyFor(data.heading, data.text);
    const cache = loadCache();
    const cached = forceLive ? null : cache[cacheKey];

    termEl.textContent = data.text;
    contextEl.textContent = data.isCode
      ? data.heading
        ? `Code · ${data.heading}`
        : "Code snippet"
      : data.heading
        ? `In: ${data.heading}`
        : pageCtx?.title || "In this section";

    popover.classList.remove("is-error");
    popover.hidden = false;

    if (cached) {
      popover.classList.remove("is-loading");
      lastAnswer = cached;
      renderDefinitionText(cached);
      positionFloatingBox(popover, data.rect, { preferBelow: true, gap: 10 });
      return;
    }

    lastAnswer = "";
    popover.classList.add("is-loading");
    refreshBtn.disabled = true;
    bodyEl.innerHTML = '<span class="define-popover-status">Defining in context…</span>';
    positionFloatingBox(popover, data.rect, { preferBelow: true, gap: 10 });

    const controller = new AbortController();
    requestAbort = controller;
    const prompt = buildDefinePrompt(data, pageCtx);
    const uiState = pageCtx ? { page: pageCtx } : null;

    let renderFrame = 0;
    let latest = "";
    const flush = () => {
      renderFrame = 0;
      if (!latest || popover.hidden || requestAbort !== controller) return;
      renderDefinitionText(latest);
      positionFloatingBox(popover, data.rect, { preferBelow: true, gap: 10 });
    };

    try {
      const answer = await streamQuickAnswer({
        endpoint: "/api/teacher",
        fallbackEndpoint: "/api/assistant",
        stream: false,
        message: prompt,
        uiState,
        signal: controller.signal,
        onDelta: (partial) => {
          latest = partial || "";
          if (!renderFrame && latest) renderFrame = requestAnimationFrame(flush);
        },
      });
      if (renderFrame) cancelAnimationFrame(renderFrame);
      if (controller.signal.aborted || requestAbort !== controller) return;

      const finalAnswer = (answer || latest || "").trim();
      if (!finalAnswer) throw new Error("Empty response");

      popover.classList.remove("is-loading");
      lastAnswer = finalAnswer;
      renderDefinitionText(finalAnswer);
      positionFloatingBox(popover, data.rect, { preferBelow: true, gap: 10 });

      const updatedCache = loadCache();
      updatedCache[cacheKey] = finalAnswer;
      saveCache(updatedCache);
    } catch (error) {
      if (renderFrame) cancelAnimationFrame(renderFrame);
      if (controller.signal.aborted || requestAbort !== controller) return;
      popover.classList.remove("is-loading");
      popover.classList.add("is-error");
      bodyEl.textContent = `Couldn't fetch definition (${error.message}).`;
      positionFloatingBox(popover, data.rect, { preferBelow: true, gap: 10 });
    } finally {
      if (requestAbort === controller) {
        requestAbort = null;
        refreshBtn.disabled = false;
      }
    }
  };

  pill.addEventListener(
    "pointerdown",
    (event) => {
      event.preventDefault();
    },
    { signal }
  );

  pill.addEventListener(
    "click",
    (event) => {
      event.stopPropagation();
      openDefinition();
    },
    { signal }
  );

  refreshBtn.addEventListener(
    "click",
    () => {
      openDefinition({ forceLive: true });
    },
    { signal }
  );

  closeBtn.addEventListener("click", closePopover, { signal });

  owlBtn.addEventListener(
    "click",
    () => {
      if (!popoverSelection) return;
      const data = popoverSelection;
      const seed = lastAnswer;
      const pageCtx = getContext?.() || null;
      const userLabel = data.isCode
        ? `Explain \`${data.text}\` in this code`
        : `What does "${data.text}" mean here?`;
      const userPrompt = `Explain "${data.text}" in the context of ${pageCtx?.title || "this article"} (${data.heading || "intro"}): "${data.snippet}"`;
      closePopover();
      openChatWithContext({ userLabel, userPrompt, seedAnswer: seed });
    },
    { signal }
  );

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (pill.contains(event.target) || popover.contains(event.target)) return;
      if (!popover.hidden) closePopover();
      hidePill();
    },
    { signal }
  );

  document.addEventListener(
    "pointerup",
    (event) => {
      if (pill.contains(event.target) || popover.contains(event.target)) return;
      schedulePillUpdate(20);
    },
    { signal }
  );

  document.addEventListener(
    "keyup",
    (event) => {
      if (event.key === "Escape") {
        if (!popover.hidden) closePopover();
        hidePill();
        return;
      }
      if (
        (event.key === "d" || event.key === "D") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !pill.hidden &&
        !event.target?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        event.preventDefault();
        openDefinition();
        return;
      }
      if (event.shiftKey || event.key.startsWith("Arrow")) {
        schedulePillUpdate(20);
      }
    },
    { signal }
  );

  document.addEventListener(
    "selectionchange",
    () => {
      if (coarsePointer.matches) {
        schedulePillUpdate(180);
      } else if (!pill.hidden) {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) hidePill();
      }
    },
    { signal }
  );

  window.addEventListener("scroll", scheduleReposition, { passive: true, signal });
  window.addEventListener("resize", scheduleReposition, { passive: true, signal });

  activeCleanup = () => {
    clearTimeout(selectionTimer);
    if (positionFrame) cancelAnimationFrame(positionFrame);
    abortFetch();
    ac.abort();
    pill.remove();
    popover.remove();
    activeCleanup = null;
  };

  return activeCleanup;
}
