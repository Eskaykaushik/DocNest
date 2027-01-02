/**
 * content-page.js
 * Shared reader pipeline for tutorials, papers, and future content types.
 * A page supplies its index, elements, metadata renderers and hooks; this
 * controller owns URL resolution, fetching, article rendering, the table of
 * contents, related items, pagination, feedback and completion tracking.
 */

import {
  fetchJson,
  fetchText,
  getQueryParam,
  calculateReadingTime,
  escapeHtml,
} from "./utils.js";
import { renderMarkdown, initCopyButtons, initCodeTabs } from "./markdown.js";
import { initDiagrams } from "./diagram.js";
import { initKgDiagrams } from "./kg-diagram.js";
import { initCodeFlows } from "./code-flow.js";
import { attachCompletion as trackCompletion, recordQuizPerfect } from "./progress.js";
import { initQuizzes } from "./quiz.js";
import { initWorkedExamples } from "./worked-example.js";
import { initChallenges } from "./challenge.js";
import { initPlaygrounds } from "./playground.js";
import { registerWidget, initWidgets } from "./widget-kit.js";
import { initSelectionDefine } from "./selection-define.js";

registerWidget({ name: "worked-examples", mount: ({ container }) => initWorkedExamples(container) });
registerWidget({ name: "challenges", mount: ({ container }) => initChallenges(container) });
registerWidget({ name: "playgrounds", mount: ({ container }) => initPlaygrounds(container) });
registerWidget({ name: "diagrams", mount: ({ container }) => initDiagrams(container) });
registerWidget({ name: "kg-diagrams", mount: ({ container }) => initKgDiagrams(container) });
registerWidget({ name: "code-tabs", mount: ({ container }) => initCodeTabs(container) });
registerWidget({ name: "copy-buttons", mount: ({ container }) => initCopyButtons(container) });
registerWidget({ name: "code-flows", mount: ({ container }) => initCodeFlows(container) });
registerWidget({
  name: "quizzes",
  mount: ({ container, onPerfect }) => initQuizzes(container, { onPerfect }),
});

export function metaChip(content, className = "") {
  return `<span class="meta-chip${className ? ` ${className}` : ""}">${content}</span>`;
}

export class ContentPageController {
  constructor(options) {
    this.options = options;
    this.elements = options.elements;
    this.index = [];
    this.entry = null;
    this.currentIndex = -1;
    this.totalMinutes = 0;
    this.updateReadingProgress = null;
    this.backToTopBtn = null;
  }

  get contentEl() {
    return this.elements.content;
  }

  async start() {
    const id = getQueryParam(this.options.param || "id");

    this.initReadingProgress();
    this.initBackToTop();
    this.options.prepare?.();

    if (!id) {
      this.renderMissing(this.options.missing.noId);
      return;
    }

    try {
      const index = await fetchJson(this.options.indexUrl);
      this.index = index;
      this.options.search?.setIndex(
        this.options.searchIndex ? this.options.searchIndex(index) : index
      );

      const currentIndex = index.findIndex((entry) => entry.id === id);
      const entry = index[currentIndex];

      if (!entry) {
        this.renderMissing(this.options.missing.notFound(id));
        return;
      }

      this.entry = entry;
      this.currentIndex = currentIndex;
      document.title = this.options.title(entry);
      this.options.sidebar?.(index, entry.id);
      this.options.onEntry?.(entry);

      const markdownText = await fetchText(entry.file);
      this.renderHeader(entry, markdownText);
      this.renderArticle(markdownText);
      this.renderTableOfContents(markdownText);
      this.addHeadingAnchors();
      this.enhanceArticle(entry);
      this.renderRelated(index, entry);
      this.renderFeedback(entry.id);
      this.renderPagination(index, currentIndex);
      this.observeActiveSection();
      this.updateReadingProgress?.();
      this.attachCompletion(entry, markdownText);
    } catch (err) {
      this.renderMissing(err.message);
      console.error(err);
    }
  }

  initReadingProgress() {
    const bar = this.elements.progressBar;

    const update = () => {
      const scrollable = document.documentElement;
      const max = scrollable.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      if (bar) bar.style.width = `${ratio * 100}%`;

      if (this.backToTopBtn) {
        this.backToTopBtn.classList.toggle("visible", window.scrollY > 480);
      }

      const remainingEl = this.elements.toc?.querySelector("#toc-remaining");
      if (remainingEl && this.totalMinutes > 0) {
        const minsLeft = Math.max(1, Math.ceil(this.totalMinutes * (1 - ratio)));
        remainingEl.textContent = ratio >= 0.96 ? "Done" : `~${minsLeft} min left`;
      }
    };

    this.updateReadingProgress = update;

    let ticking = false;
    window.addEventListener(
      "scroll",
      () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          update();
          ticking = false;
        });
      },
      { passive: true }
    );
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  initBackToTop() {
    if (this.backToTopBtn || document.querySelector(".back-to-top")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "back-to-top";
    btn.setAttribute("aria-label", "Back to top");
    btn.innerHTML = `
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" />
      </svg>
      <span>Top</span>
    `;
    btn.addEventListener("click", () => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    });

    document.body.appendChild(btn);
    this.backToTopBtn = btn;
  }

  renderHeader(entry, markdownText) {
    const { breadcrumb, metaChips, headerExtras } = this.options;
    const feedback = this.elements.feedback || this.options.feedback;
    this.elements.breadcrumb.innerHTML = breadcrumb(entry);
    this.elements.title.textContent = entry.title;
    this.elements.metaRow.innerHTML = (metaChips?.(entry, markdownText) || []).join("");
    if (feedback) feedback.hidden = false;
    headerExtras?.(entry, markdownText, this);
  }

  renderArticle(markdownText) {
    this.contentEl.innerHTML = renderMarkdown(markdownText);
  }

  renderTableOfContents(markdownText = "") {
    const tocEl = this.elements.toc;
    const headings = this.contentEl.querySelectorAll("h2, h3");
    this.totalMinutes = markdownText ? calculateReadingTime(markdownText) : 0;

    if (headings.length === 0) {
      tocEl.innerHTML = "";
      return;
    }

    const items = Array.from(headings)
      .map((heading) => {
        const level = heading.tagName === "H3" ? "level-3" : "level-2";
        const label = escapeHtml(heading.textContent || "");
        const id = escapeHtml(heading.id || "");
        return `<li class="${level}"><a href="#${id}" data-target="${id}">${label}</a></li>`;
      })
      .join("");

    const remainingHtml =
      this.totalMinutes > 0
        ? `<span class="toc-remaining" id="toc-remaining">~${this.totalMinutes} min left</span>`
        : "";

    tocEl.innerHTML = `
      <div class="toc-header">
        <button type="button" class="toc-toggle" aria-expanded="false" aria-controls="toc-list">
          <span class="toc-label">On this page</span>
          <span class="toc-toggle-meta">
            ${remainingHtml}
            <svg class="toc-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
        </button>
      </div>
      <ul class="toc-list" id="toc-list">${items}</ul>
    `;

    const toggle = tocEl.querySelector(".toc-toggle");
    const list = tocEl.querySelector(".toc-list");
    if (toggle && list) {
      toggle.addEventListener("click", () => {
        if (!window.matchMedia("(max-width: 900px)").matches) return;
        const isOpen = tocEl.classList.toggle("is-open");
        toggle.setAttribute("aria-expanded", String(isOpen));
      });
      list.addEventListener("click", (event) => {
        if (event.target.closest("a") && window.matchMedia("(max-width: 900px)").matches) {
          tocEl.classList.remove("is-open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
    }
  }

  addHeadingAnchors() {
    const headings = this.contentEl.querySelectorAll("h2[id], h3[id]");
    headings.forEach((heading) => {
      if (heading.closest(".worked-example, .challenge-card, .quiz-card, .playground-card")) {
        return;
      }
      if (heading.querySelector(".heading-anchor")) return;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "heading-anchor";
      btn.setAttribute("aria-label", `Copy link to ${heading.textContent?.trim() || "section"}`);
      btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 3L4.5 13M11.5 3L10 13M2.5 6h11M2 10h11" stroke-linecap="round"/></svg>`;
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        const url = `${window.location.href.split("#")[0]}#${heading.id}`;
        history.replaceState(null, "", `#${heading.id}`);
        navigator.clipboard?.writeText(url).catch(() => {});
        btn.classList.add("copied");
        clearTimeout(btn._copyTimer);
        btn._copyTimer = setTimeout(() => btn.classList.remove("copied"), 1400);
      });
      heading.appendChild(btn);
    });
  }

  enhanceArticle(entry) {
    initWidgets(this.contentEl, {
      entry,
      onPerfect: () => recordQuizPerfect(entry.id),
    });
    initSelectionDefine({
      contentEl: this.contentEl,
      getContext: () => ({ kind: this.options.kind, title: entry.title }),
    });
    this.options.enhance?.(this.contentEl, entry);
  }

  observeActiveSection() {
    const tocEl = this.elements.toc;
    const links = tocEl.querySelectorAll(".toc-list a");
    if (links.length === 0) return;

    const headings = this.contentEl.querySelectorAll("h2, h3");

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((link) => link.classList.remove("active"));
          const activeLink = tocEl.querySelector(`a[data-target="${entry.target.id}"]`);
          activeLink?.classList.add("active");
        });
      },
      { rootMargin: "-15% 0px -75% 0px", threshold: 0 }
    );

    headings.forEach((heading) => observer.observe(heading));
  }

  renderRelated(index, entry) {
    const section = this.elements.related;
    const related = this.options.related?.(index, entry) || [];

    if (related.length === 0) {
      section.hidden = true;
      return;
    }

    section.hidden = false;
    section.innerHTML = `
      <h2 class="related-title">${this.options.relatedTitle(entry)}</h2>
      <div class="related-list">
        ${related
          .map(
            (item, idx) => `
              <a class="related-row" href="${item.href}">
                <span class="related-row-num">${String(idx + 1).padStart(2, "0")}</span>
                <span class="related-row-title">${escapeHtml(item.title)}</span>
                <span class="index-leader" aria-hidden="true"></span>
                <span class="index-end">
                  ${item.meta?.[0] ? `<span class="related-row-meta">${escapeHtml(item.meta[0])}</span>` : ""}
                  <span class="related-row-arrow" aria-hidden="true">→</span>
                </span>
              </a>
            `
          )
          .join("")}
      </div>
    `;
  }

  renderPagination(index, currentIndex) {
    const prev = index[currentIndex - 1];
    const next = index[currentIndex + 1];
    const href = this.options.paginationHref;

    const link = (entry, direction) => `
      <a class="pagination-link ${direction}" href="${href(entry)}">
        <span class="pagination-direction">${direction === "prev" ? "← Previous" : "Next →"}</span>
        <span class="pagination-title">${escapeHtml(entry.title)}</span>
      </a>
    `;

    this.elements.pagination.innerHTML = `
      ${prev ? link(prev, "prev") : `<span class="pagination-link pagination-placeholder"></span>`}
      ${next ? link(next, "next") : `<span class="pagination-link pagination-placeholder"></span>`}
    `;
  }

  renderFeedback(id) {
    const widget = this.elements.feedback || this.options.feedback;
    if (!widget) return;

    const storageKey = `docnest.feedback.${id}`;
    widget.querySelectorAll(".feedback-btn").forEach((button) => {
      button.addEventListener("click", () => {
        widget.classList.add("voted");
        try {
          localStorage.setItem(storageKey, button.dataset.vote);
        } catch {
          /* storage unavailable — vote just won't persist */
        }
      });
    });

    try {
      if (localStorage.getItem(storageKey)) widget.classList.add("voted");
    } catch {
      /* ignore */
    }
  }

  attachCompletion(entry, markdownText) {
    trackCompletion({
      id: entry.id,
      kind: this.options.kind,
      category: entry.category,
      minutes: calculateReadingTime(markdownText),
      ctx: this.options.completionCtx?.(this.index, entry) || {},
    });
  }

  renderMissing(message) {
    const missing = this.options.missing;
    const feedback = this.elements.feedback || this.options.feedback;
    this.elements.title.textContent = missing.title;
    this.elements.breadcrumb.textContent = missing.breadcrumb;
    this.elements.metaRow.innerHTML = "";
    this.elements.toc.innerHTML = "";
    if (feedback) feedback.hidden = true;
    missing.reset?.(this);
    this.contentEl.innerHTML = `
      <div class="empty-state">
        <h3>We couldn't load that ${missing.noun}</h3>
        <p>${escapeHtml(message)}</p>
        <p><a href="${missing.backHref}" style="color: var(--color-accent);">${missing.backLabel}</a></p>
      </div>
    `;
  }
}
