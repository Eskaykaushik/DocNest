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

const OWL_WISDOM = [
  "All models are wrong, but some are useful.",
  "Computers are useless. They can only give you answers.",
  "Prediction is very difficult, especially about the future.",
  "Experience is simply the name we give our mistakes.",
  "Judge a man by his questions rather than his answers.",
  "The best way to predict the future is to invent it.",
  "I never let my schooling interfere with my education.",
  "It's easier to ask forgiveness than it is to get permission.",
];

const OWL_SNARK = [
  "Stop poking me. Read something.",
  "Five clicks. Wrong bird. Back off.",
  "Not a doorbell. Go study.",
  "My patience has a smaller context window than you.",
  "Quit tapping. Open a tutorial.",
];

const state = {
  tutorials: [],
  tracks: [],
  papers: [],
};

const search = createSearch();

init();
initHeroTextEffects();
initHeroOwlThought();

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

function initHeroOwlThought() {
  const trigger = document.querySelector(".hero-owl-wrap");
  const kicker = document.querySelector(".masthead-kicker");
  const thought = document.getElementById("hero-owl-thought");
  if (!trigger || !kicker || !thought) return;

  const quoteEl = thought.querySelector(".hero-thought-quote");
  let lastIndex = -1;
  let snarkIndex = -1;
  let consecutiveClicks = 0;
  let hideTimer = null;
  let resetTimer = null;
  let idleSweepTimer = null;

  const trigger270Sweep = () => {
    if (REDUCED_MOTION.matches) return;
    kicker.classList.remove("is-turning-270");
    void kicker.offsetWidth;
    kicker.classList.add("is-turning-270");
  };

  const headEl = kicker.querySelector(".owl-head");
  headEl?.addEventListener("animationend", (event) => {
    if (event.animationName === "owl-head-270-sweep") {
      kicker.classList.remove("is-turning-270");
    }
  });

  const scheduleIdleSweep = () => {
    clearTimeout(idleSweepTimer);
    if (REDUCED_MOTION.matches || document.hidden) return;
    idleSweepTimer = setTimeout(() => {
      if (!document.hidden && !kicker.classList.contains("is-thinking")) {
        trigger270Sweep();
      }
      scheduleIdleSweep();
    }, 24000 + Math.random() * 28000);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(idleSweepTimer);
    else scheduleIdleSweep();
  });

  const pickWisdom = () => {
    let idx = Math.floor(Math.random() * OWL_WISDOM.length);
    if (idx === lastIndex) idx = (idx + 1) % OWL_WISDOM.length;
    lastIndex = idx;
    kicker.classList.remove("is-annoyed");
    if (quoteEl) quoteEl.textContent = `“${OWL_WISDOM[idx]}”`;
  };

  const pickSnark = () => {
    let idx = Math.floor(Math.random() * OWL_SNARK.length);
    if (idx === snarkIndex) idx = (idx + 1) % OWL_SNARK.length;
    snarkIndex = idx;
    kicker.classList.remove("is-annoyed");
    void kicker.offsetWidth;
    kicker.classList.add("is-annoyed");
    trigger270Sweep();
    if (quoteEl) quoteEl.textContent = OWL_SNARK[idx];
  };

  scheduleIdleSweep();

  const show = (refresh = true) => {
    clearTimeout(hideTimer);
    if (refresh || !kicker.classList.contains("is-thinking")) pickWisdom();
    kicker.classList.add("is-thinking");
  };

  const hideSoon = () => {
    clearTimeout(hideTimer);
    clearTimeout(resetTimer);
    hideTimer = setTimeout(() => {
      kicker.classList.remove("is-thinking", "is-annoyed");
      consecutiveClicks = 0;
    }, 160);
  };

  const handlePoke = () => {
    clearTimeout(hideTimer);
    clearTimeout(resetTimer);
    consecutiveClicks += 1;
    resetTimer = setTimeout(() => {
      consecutiveClicks = 0;
    }, 4500);

    kicker.classList.add("is-thinking");
    if (consecutiveClicks >= 5) {
      pickSnark();
    } else {
      pickWisdom();
    }
  };

  trigger.addEventListener("pointerenter", () => show(true));
  trigger.addEventListener("pointerleave", hideSoon);
  thought.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  thought.addEventListener("pointerleave", hideSoon);
  trigger.addEventListener("focus", () => show(true));
  trigger.addEventListener("blur", hideSoon);
  trigger.addEventListener("click", handlePoke);
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handlePoke();
    }
  });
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
