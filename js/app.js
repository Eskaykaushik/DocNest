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

const state = {
  tutorials: [],
  tracks: [],
  papers: [],
};

const search = createSearch();

init();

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
    .map((track) => {
      const items = tutorials.filter((t) => t.category === track.name);
      const readCount = items.filter((t) => Boolean(readMap[t.id])).length;
      const countLabel =
        readCount > 0 ? `${readCount}/${items.length} read` : `${items.length}`;
      return moduleRow({
        href: `browse.html?track=${encodeURIComponent(track.id)}`,
        name: track.name,
        count: countLabel,
        hasProgress: readCount > 0,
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
      ([tag, count]) => `
        <a class="topic-chip" href="papers.html?tag=${encodeURIComponent(tag)}">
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

function moduleRow({ href, name, count = "", hasProgress = false }) {
  return `
    <a class="module-row${hasProgress ? " has-progress" : ""}" href="${href}">
      <span class="module-name">${escapeHtml(name)}</span>
      <span class="module-leader" aria-hidden="true"></span>
      <span class="module-count">${escapeHtml(String(count))}</span>
      <span class="module-arrow" aria-hidden="true">→</span>
    </a>
  `;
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
