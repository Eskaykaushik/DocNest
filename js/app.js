/**
 * app.js
 * Homepage controller: compact masthead, tutorial tracks, paper topics, and
 * a continue row drawn from reading history.
 */

import { fetchJson, escapeHtml } from "./utils.js";
import { createSearch } from "./search.js";
import { getState, syncBadges } from "./progress.js";

const trackIndexEl = document.getElementById("track-index");
const paperTopicsEl = document.getElementById("paper-topics");
const continueModule = document.getElementById("continue-module");
const continueListEl = document.getElementById("continue-list");
const browseAllCount = document.getElementById("browse-all-count");
const searchInputEl = document.getElementById("search-input");
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");

const SEARCH_HINTS = [
  "Search KV cache math…",
  "Search Attention Is All You Need…",
  "Search ontology & SHACL…",
  "Search ASD-STE100 rules…",
  "Search tutorials…",
];

const state = {
  tutorials: [],
  tracks: [],
  papers: [],
};

const search = createSearch();

init();
initHeroTextEffects();

async function init() {
  try {
    const [tracks, tutorials, papers] = await Promise.all([
      fetchJson("data/tracks.json"),
      fetchJson("data/tutorials.json"),
      fetchJson("data/papers.json"),
    ]);

    state.tracks = tracks;
    state.tutorials = tutorials;
    state.papers = papers;

    search.setIndex(tutorials);
    renderTracks(tracks, tutorials);
    renderPaperTopics(papers);
    renderContinue(tutorials, papers);
    renderBrowseAll(tutorials.length);
    syncBadges({ allCategories: [...new Set(tutorials.map((t) => t.category))] });
  } catch (err) {
    renderError(err);
  }
}

function renderTracks(tracks, tutorials) {
  if (!trackIndexEl) return;

  const readMap = getState().read || {};
  trackIndexEl.innerHTML = tracks
    .map((track, index) => {
      const items = tutorials.filter((t) => t.category === track.name);
      const readCount = items.filter((t) => Boolean(readMap[t.id])).length;
      const countLabel =
        readCount > 0 ? `${readCount}/${items.length} read` : `${items.length}`;
      return moduleRow({
        href: `browse.html?track=${encodeURIComponent(track.id)}`,
        name: track.name,
        count: countLabel,
        hasProgress: readCount > 0,
        index,
      });
    })
    .join("");
}

function renderPaperTopics(papers) {
  if (!paperTopicsEl) return;

  const counts = new Map();
  for (const paper of papers) {
    for (const tag of paper.tags || []) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }

  paperTopicsEl.innerHTML = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(
      ([tag, count], idx) => `
        <a class="topic-chip" href="papers.html?tag=${encodeURIComponent(tag)}" style="--chip-i:${idx}">
          ${escapeHtml(tag)}<span>${count}</span>
        </a>
      `
    )
    .join("");
}

function renderContinue(tutorials, papers) {
  if (!continueModule || !continueListEl) return;

  const read = getState().read;
  const latest = Object.entries(read)
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))[0];

  if (!latest) return;

  const [id, entry] = latest;
  const isPaper = entry.kind === "paper";
  const item = isPaper
    ? papers.find((p) => p.id === id)
    : tutorials.find((t) => t.id === id);

  if (!item) return;

  const href = isPaper
    ? `paper.html?id=${encodeURIComponent(id)}`
    : `tutorial.html?id=${encodeURIComponent(id)}`;
  const kindLabel = isPaper ? "Paper" : item.category || "Tutorial";
  const timeLabel = entry.minutes ? `${entry.minutes} min` : "";

  continueListEl.innerHTML = `
    <a class="continue-card" href="${href}">
      <div class="continue-card-meta">
        <span class="continue-kind">${escapeHtml(kindLabel)}</span>
        ${timeLabel ? `<span class="continue-time">${escapeHtml(timeLabel)}</span>` : ""}
      </div>
      <div class="continue-card-row">
        <span class="continue-title">${escapeHtml(item.title)}</span>
        <span class="continue-cta">Resume →</span>
      </div>
    </a>
  `;
  continueModule.hidden = false;
}

function moduleRow({ href, name, count = "", hasProgress = false, index = 0 }) {
  return `
    <a class="module-row${hasProgress ? " has-progress" : ""}" href="${href}" style="--row-i:${index}">
      <span class="module-name">${escapeHtml(name)}</span>
      <span class="module-leader" aria-hidden="true"></span>
      <span class="module-count">${escapeHtml(String(count))}</span>
      <span class="module-arrow" aria-hidden="true">→</span>
    </a>
  `;
}

function initHeroTextEffects() {
  if (REDUCED_MOTION.matches) return;

  const eyebrow = document.querySelector(".masthead-eyebrow");
  if (eyebrow) decodeText(eyebrow, 280);

  document.querySelectorAll(".module-title").forEach((heading, idx) => {
    setTimeout(() => decodeText(heading, 220), 90 + idx * 60);
  });

  if (searchInputEl) initSearchHintCycle(searchInputEl);
}

function decodeText(el, duration = 260) {
  const target = el.dataset.decodeTarget || el.textContent || "";
  if (!target.trim()) return;
  el.dataset.decodeTarget = target;

  const glyphs = "01#/<>_+*:%";
  const start = performance.now();

  const tick = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    const locked = Math.floor(progress * target.length);
    let out = "";
    for (let i = 0; i < target.length; i++) {
      const ch = target[i];
      if (i < locked || /\s|·/.test(ch)) {
        out += ch;
      } else {
        out += glyphs[(i * 7 + Math.floor(now / 28)) % glyphs.length];
      }
    }
    el.textContent = out;
    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      el.textContent = target;
    }
  };

  requestAnimationFrame(tick);
}

function initSearchHintCycle(input) {
  const defaultPlaceholder = input.getAttribute("placeholder") || "Search tutorials…";
  let hintIdx = 0;
  let charIdx = defaultPlaceholder.length;
  let erasing = true;
  let timer = null;

  const schedule = (delay) => {
    clearTimeout(timer);
    timer = setTimeout(step, delay);
  };

  const step = () => {
    if (
      REDUCED_MOTION.matches ||
      document.hidden ||
      document.activeElement === input ||
      input.value
    ) {
      return;
    }

    const target = SEARCH_HINTS[hintIdx];
    if (erasing) {
      charIdx = Math.max(0, charIdx - 1);
      input.placeholder = target.slice(0, charIdx);
      if (charIdx === 0) {
        erasing = false;
        hintIdx = (hintIdx + 1) % SEARCH_HINTS.length;
        schedule(240);
      } else {
        schedule(20);
      }
    } else {
      charIdx = Math.min(target.length, charIdx + 1);
      input.placeholder = target.slice(0, charIdx);
      if (charIdx === target.length) {
        erasing = true;
        schedule(1900);
      } else {
        schedule(40);
      }
    }
  };

  input.addEventListener("focus", () => {
    clearTimeout(timer);
    input.placeholder = defaultPlaceholder;
  });

  input.addEventListener("blur", () => {
    if (input.value) return;
    hintIdx = 0;
    charIdx = 0;
    erasing = false;
    schedule(700);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && document.activeElement !== input && !input.value) {
      schedule(600);
    }
  });

  schedule(1500);
}

function renderBrowseAll(count) {
  if (browseAllCount) browseAllCount.textContent = String(count);
}

function renderError(err) {
  if (trackIndexEl) {
    trackIndexEl.innerHTML = `
      <div class="empty-state">
        <h3>Couldn't load the field guide</h3>
        <p>${escapeHtml(err.message)}</p>
      </div>
    `;
  }
  console.error(err);
}
