/**
 * papers.js
 * Papers library hub controller: loads data/papers.json, renders hero stats,
 * topic filter chips, a local "search papers" box that filters by
 * title/author, and a responsive paper-card grid with skeleton + empty states.
 */

import { fetchJson, getQueryParam, debounce, escapeHtml } from "./utils.js";
import { createSearch, toPaperIndex } from "./search.js";
import { isRead, syncBadges } from "./progress.js";

const gridEl = document.getElementById("tutorial-grid");
const resultsEl = document.getElementById("grid-results");
const filtersEl = document.getElementById("path-filters");
const searchInput = document.getElementById("papers-search-input");
const heroStatsEl = document.getElementById("hero-stats");

let papers = [];
let activeTags = new Set();
let query = "";

const search = createSearch();
search.setIndex([]);

init();

async function init() {
  const tagParam = getQueryParam("tag");
  if (tagParam) activeTags = new Set([tagParam]);

  showSkeletons(6);

  try {
    papers = await fetchJson("data/papers.json");
    search.setIndex(toPaperIndex(papers));
    renderHeroStats(papers);
    renderFilters(papers);
    applyFilters();
    syncBadges({ allPaperIds: papers.map((p) => p.id) });
  } catch (err) {
    gridEl.innerHTML = `
      <div class="empty-state">
        <h3>We couldn't load the papers library</h3>
        <p>${escapeHtml(err.message)}</p>
      </div>
    `;
    console.error(err);
  }
}

searchInput.addEventListener(
  "input",
  debounce(() => {
    query = searchInput.value.trim().toLowerCase();
    applyFilters();
  }, 120)
);

/* --------------------------------------------------------------------- */
/* Rendering                                                              */
/* --------------------------------------------------------------------- */

function showSkeletons(count) {
  gridEl.innerHTML = `<div class="index-list">${Array.from(
    { length: count },
    () => '<div class="skeleton-row"></div>'
  ).join("")}</div>`;
}

function renderHeroStats(list) {
  if (!heroStatsEl) return;
  const venues = new Set(list.map((p) => p.venue)).size;
  heroStatsEl.innerHTML = `
    <span class="meta-chip">${list.length} papers</span>
    <span class="meta-chip">${venues} venues</span>
    <span class="meta-chip">${new Set(list.flatMap((p) => p.tags || [])).size} topics</span>
  `;
}

function renderFilters(list) {
  const tags = [...new Set(list.flatMap((p) => p.tags || []))].sort();

  filtersEl.innerHTML = `
    <span class="chip-group" role="group" aria-label="Filter by topic">
      <button type="button" class="filter-chip chip-tag active" data-tag="">All topics</button>
      ${tags.map((tag) => `<button type="button" class="filter-chip chip-tag" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("")}
    </span>
  `;

  filtersEl.hidden = false;

  filtersEl.querySelectorAll(".chip-tag").forEach((chip) => {
    chip.addEventListener("click", () => {
      const value = chip.dataset.tag;
      if (!value || activeTags.has(value)) {
        activeTags.clear();
      } else {
        activeTags = new Set([value]);
      }
      syncChips();
      applyFilters();
    });
  });

  syncChips();
}

function syncChips() {
  filtersEl.querySelectorAll(".chip-tag").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.tag
      ? activeTags.has(chip.dataset.tag)
      : activeTags.size === 0);
  });
}

function applyFilters() {
  const filtered = papers.filter((paper) => {
    if (activeTags.size && !(paper.tags || []).some((tag) => activeTags.has(tag))) return false;
    if (query) {
      const haystack = [
        paper.title,
        ...(paper.authors || []),
        paper.venue,
        paper.year,
        ...(paper.tags || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  resultsEl.textContent = `${filtered.length} of ${papers.length} papers`;

  if (filtered.length === 0) {
    gridEl.innerHTML = `
      <div class="empty-state">
        <h3>No papers match your filters</h3>
        <p>Try clearing a filter or searching a different author.</p>
        <button type="button" class="btn btn-ghost" id="clear-filters">Clear filters</button>
      </div>
    `;
    gridEl.querySelector("#clear-filters")?.addEventListener("click", () => {
      activeTags.clear();
      query = "";
      searchInput.value = "";
      syncChips();
      applyFilters();
    });
    return;
  }

  gridEl.innerHTML = `<div class="index-list paper-index-list">${filtered.map((p, i) => renderRow(p, i + 1)).join("")}</div>`;
}

function formatAuthors(authors = []) {
  if (!authors.length) return "";
  if (authors.length <= 2) return authors.join(", ");
  return `${authors[0]} et al.`;
}

function renderRow(paper, num = 1) {
  const idx = String(num).padStart(2, "0");
  const venue = escapeHtml(paper.venue || "Paper");
  const readDone = isRead(paper.id);
  const authors = formatAuthors(paper.authors || []);
  const stagger = Math.min(Math.max(0, num - 1), 12);

  return `
    <a class="index-row paper-row${readDone ? " is-done" : ""}" href="paper.html?id=${encodeURIComponent(paper.id)}" style="--row-i:${stagger}">
      <span class="index-num">${idx}</span>
      <span class="index-title">${escapeHtml(paper.title)}${authors ? ` <span class="paper-row-authors">— ${escapeHtml(authors)}</span>` : ""}</span>
      <span class="index-leader" aria-hidden="true"></span>
      <span class="index-end">
        ${readDone ? '<span class="index-done" title="Completed">✓</span>' : ""}
        <span class="paper-cite-col">${venue} · ${escapeHtml(String(paper.year))}</span>
        <span class="index-arrow" aria-hidden="true">→</span>
      </span>
    </a>
  `;
}