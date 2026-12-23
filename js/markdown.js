/**
 * markdown.js
 * Wraps marked.js + highlight.js (loaded from CDN as globals) to turn raw
 * Markdown into DocNest-styled HTML, and wires up copy-to-clipboard on
 * every rendered code block.
 */

import { slugify, escapeHtml } from "./utils.js";
import { flowFromCode } from "./code-flow.js";

let renderer = null;
let usedIds = null;
let flowSeq = 0;
let mathExtensionsReady = false;

const CONTENT_LINK = /^(?:\.{0,2}\/)*(tutorials|papers)\/([^/]+?)\.md(#.*)?$/;
const SAFE_URL = /^(?:(?:https?|mailto|tel):|\/(?!\/)|\.\.?\/|#|[A-Za-z0-9._/-]+(?:[?#][^"'\s]*)?$)/;

function safeUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/^[\u0000-\u001f\u007f\s]+/.test(raw)) return "";
  const decoded = raw.replace(/&amp;/g, "&").replace(/&#x?[0-9a-f]+;/gi, "");
  const scheme = decoded.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name !== "http" && name !== "https" && name !== "mailto" && name !== "tel") {
      return "";
    }
  }
  return SAFE_URL.test(raw) || !scheme ? raw : "";
}

function linkArgs(href, title, text) {
  if (href && typeof href === "object") {
    return {
      href: href.href ?? "",
      title: href.title ?? "",
      text: href.text ?? "",
    };
  }
  return { href: href ?? "", title: title ?? "", text: text ?? "" };
}

function headingArgs(text, level, raw) {
  if (text && typeof text === "object") {
    return { text: text.text ?? "", level: text.depth ?? 1, raw: text.raw ?? "" };
  }
  return { text: text ?? "", level: level ?? 1, raw: raw ?? "" };
}

function codeArgs(code, infoString) {
  if (code && typeof code === "object") {
    return { code: code.text ?? "", infoString: code.lang ?? "" };
  }
  return { code: code ?? "", infoString: infoString ?? "" };
}

function looksLikeMath(text) {
  if (!/\s/.test(text)) return true;
  if (/\\[a-zA-Z]+|[=^_+<>]/.test(text)) return true;
  if (/\s[-−/]\s/.test(text)) return true;
  return text.length <= 32 && /[()]/.test(text) && !/[A-Za-z]{2,}/.test(text);
}

function mathToken(text, display) {
  const fence = display ? "$$" : "$";
  return `<span class="math-token${display ? " math-display" : ""}" data-math-display="${display}" data-math="${escapeHtml(text)}">${escapeHtml(`${fence}${text}${fence}`)}</span>`;
}

function installMathExtensions() {
  if (mathExtensionsReady) return;
  mathExtensionsReady = true;

  marked.use({
    extensions: [
      {
        name: "blockDisplayMath",
        level: "block",
        tokenizer(src) {
          const match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
          if (!match) return;
          return { type: "blockDisplayMath", raw: match[0], text: match[1] };
        },
        renderer(token) {
          return `<p>${mathToken(token.text, true)}</p>`;
        },
      },
      {
        name: "inlineDisplayMath",
        level: "inline",
        start(src) {
          return src.indexOf("$");
        },
        tokenizer(src) {
          const match = /^\$\$([\s\S]+?)\$\$/.exec(src);
          if (!match) return;
          return { type: "inlineDisplayMath", raw: match[0], text: match[1] };
        },
        renderer(token) {
          return mathToken(token.text, true);
        },
      },
      {
        name: "inlineMath",
        level: "inline",
        start(src) {
          return src.indexOf("$");
        },
        tokenizer(src) {
          const match = /^\$([^$\n]+?)\$/.exec(src);
          if (!match || !looksLikeMath(match[1])) return;
          return { type: "inlineMath", raw: match[0], text: match[1] };
        },
        renderer(token) {
          return mathToken(token.text, false);
        },
      },
    ],
  });
}

function rewriteContentLink(href) {
  const match = href.match(CONTENT_LINK);
  if (!match) return href;
  const [, collection, id, hash = ""] = match;
  const page = collection === "papers" ? "paper.html" : "tutorial.html";
  return `${page}?id=${encodeURIComponent(id)}${hash}`;
}

/**
 * Build (once) a marked.js renderer customized for DocNest's markup:
 * - code blocks get a header with a language label + copy button
 * - tables are wrapped in a scrollable container
 * - headings get stable, slugified ids for the table of contents
 */
function getRenderer() {
  if (renderer) return renderer;

  renderer = new marked.Renderer();
  usedIds = new Set();

  renderer.html = (html) => {
    const value = html && typeof html === "object" ? (html.text ?? html.raw ?? "") : (html ?? "");
    return escapeHtml(String(value));
  };

  renderer.link = (href, title, text) => {
    const args = linkArgs(href, title, text);
    const target = safeUrl(rewriteContentLink(args.href || ""));
    const titleAttr = args.title ? ` title="${escapeHtml(args.title)}"` : "";
    const hrefAttr = target ? ` href="${escapeHtml(target)}"` : "";
    const external = /^https?:/i.test(target);
    const relAttr = external ? ' rel="noopener noreferrer"' : "";
    return `<a${hrefAttr}${titleAttr}${relAttr}>${args.text}</a>`;
  };

  renderer.image = (href, title, text) => {
    const args = linkArgs(href, title, text);
    const src = safeUrl(args.href || "");
    if (!src) return escapeHtml(args.text || "");
    const alt = escapeHtml(args.text || "");
    const titleAttr = args.title ? ` title="${escapeHtml(args.title)}"` : "";
    return `<img src="${escapeHtml(src)}" alt="${alt}"${titleAttr} loading="lazy" />`;
  };

  renderer.heading = (text, level) => {
    const args = headingArgs(text, level);
    const plainText = String(args.text).replace(/<[^>]+>/g, "").replace(/&#\d+;|&[a-z]+;/gi, "");
    let id = slugify(plainText);
    let unique = id;
    let suffix = 2;
    while (usedIds.has(unique)) {
      unique = `${id}-${suffix++}`;
    }
    usedIds.add(unique);
    return `<h${args.level} id="${unique}">${args.text}</h${args.level}>\n`;
  };

  renderer.code = (code, infoString) => {
    const args = codeArgs(code, infoString);
    const source = String(args.code ?? "");
    const tokens = (args.infoString || "").trim().split(/\s+/);
    if (tokens[0] === "callout") {
      const variant = tokens[1] || "tl-dr";
      return `<div class="callout callout-${escapeHtml(variant)}">
        ${marked.parse(source.trim())}
      </div>\n`;
    }
    if (tokens[0] === "mermaid") {
      const escaped = escapeHtml(source);
      return `<div class="mermaid-diagram" data-mermaid-src="${escaped}"><pre class="mermaid-fallback"><code>${escaped}</code></pre></div>\n`;
    }
    if (tokens[0] === "kg") {
      return `<div class="kg-diagram" data-kg-src="${encodeURIComponent(source.trim())}"><pre class="mermaid-fallback"><code>${escapeHtml(source)}</code></pre></div>\n`;
    }
    if (tokens[0] === "quiz") {
      return `<div class="quiz" data-quiz="${encodeURIComponent(source.trim())}"></div>\n`;
    }
    if (tokens[0] === "worked") {
      return `<div class="worked-example" data-worked-src="${encodeURIComponent(source.trim())}"></div>\n`;
    }
    if (tokens[0] === "challenge") {
      return `<div class="challenge" data-challenge-src="${encodeURIComponent(source.trim())}"></div>\n`;
    }
    if (tokens[0] === "playground") {
      return `<div class="playground" data-playground-src="${encodeURIComponent(source.trim())}"></div>\n`;
    }
    const language = tokens[0] || "text";
    const isTabbed = tokens.includes("tabs");
    const langInfo = hljs.getLanguage(language);
    const validLanguage = langInfo ? language : "plaintext";
    const highlighted = hljs.highlight(source, { language: validLanguage }).value;
    const label = langInfo?.name || (validLanguage === "plaintext" ? "text" : validLanguage);
    const flow = flowFromCode(source, language);
    let flowButton = "";
    let flowDrawer = "";

    if (flow) {
      flowSeq += 1;
      const flowId = `code-flow-${flowSeq}`;
      flowButton = `
          <button type="button" class="flow-btn" data-flow-lang="${escapeHtml(language)}"
            aria-pressed="false" aria-controls="${flowId}" title="Show the execution flow">
            ${flowIconSvg()}
            <span class="flow-label">Flow</span>
            <svg class="flow-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 6.5 8 10l4-3.5"/>
            </svg>
          </button>`;
      flowDrawer = `
        <div class="code-flow" id="${flowId}" aria-hidden="true" inert>
          <div class="code-flow-inner">
            <div class="code-flow-meta">
              <span class="code-flow-kicker">Execution flow</span>
              <span class="code-flow-count">${flow.steps} steps</span>
            </div>
            <div class="code-flow-diagram mermaid-diagram" data-diagram-fit="natural"></div>
          </div>
        </div>`;
    }

    return `
      <div class="code-block${flow ? " has-flow" : ""}"${isTabbed ? ` data-tab="${escapeHtml(label)}"` : ""}>
        <div class="code-block-header">
          <span class="code-lang">${escapeHtml(label)}</span>
          <div class="code-block-actions">
            ${flowButton}
            <button type="button" class="copy-btn" data-code="${encodeURIComponent(source)}">
              ${copyIconSvg()}
              <span class="copy-label">Copy</span>
            </button>
          </div>
        </div>
        <div class="code-stage">
          <div class="code-face"><pre><code class="hljs language-${validLanguage}">${highlighted}</code></pre></div>
          ${flowDrawer}
        </div>
      </div>
    `;
  };

  renderer.table = (header, body) => {
    if (header && typeof header === "object") {
      const token = header;
      const head = token.header
        .map((row) => `<tr>${row.map((cell, i) => `<th${token.align[i] ? ` style="text-align:${token.align[i]}"` : ""}>${renderer.parser.parseInline(cell.tokens)}</th>`).join("")}</tr>`)
        .join("");
      const rows = token.rows
        .map((row) => `<tr>${row.map((cell, i) => `<td${token.align[i] ? ` style="text-align:${token.align[i]}"` : ""}>${renderer.parser.parseInline(cell.tokens)}</td>`).join("")}</tr>`)
        .join("");
      return `<div class="table-wrap"><table><thead>${head}</thead><tbody>${rows}</tbody></table></div>\n`;
    }
    return `
      <div class="table-wrap">
        <table>
          <thead>${header}</thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    `;
  };

  return renderer;
}

function copyIconSvg() {
  return `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
    <rect x="5" y="5" width="9" height="9" rx="1.5"/>
    <path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/>
  </svg>`;
}

function flowIconSvg() {
  return `<svg class="flow-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="4" cy="3.5" r="1.6"/>
    <circle cx="12" cy="3.5" r="1.6"/>
    <circle cx="8" cy="12.5" r="1.6"/>
    <path d="M5.6 3.5h4.8M4 5.1v2.1a2.4 2.4 0 0 0 2.4 2.4h1.2M12 5.1v2.1a2.4 2.4 0 0 1-2.4 2.4H8.4"/>
  </svg>`;
}

/**
 * Render a Markdown string into sanitized-by-construction HTML.
 * @param {string} markdownText
 * @returns {string}
 */
export function renderMarkdown(markdownText) {
  installMathExtensions();
  marked.setOptions({
    gfm: true,
    breaks: false,
    renderer: getRenderer(),
  });
  usedIds = new Set();
  return marked.parse(markdownText);
}

/**
 * Attach click handlers to every "Copy" button inside a container.
 * Safe to call multiple times; each button gets exactly one listener.
 * @param {HTMLElement} container
 */
export function initCopyButtons(container) {
  const buttons = container.querySelectorAll(".copy-btn:not([data-bound])");
  buttons.forEach((button) => {
    button.setAttribute("data-bound", "true");
    button.addEventListener("click", () => handleCopyClick(button));
  });
}

async function handleCopyClick(button) {
  const code = decodeURIComponent(button.dataset.code || "");
  const label = button.querySelector(".copy-label");

  try {
    await navigator.clipboard.writeText(code);
    button.classList.add("copied");
    if (label) label.textContent = "Copied";
  } catch (err) {
    if (label) label.textContent = "Failed";
  }

  setTimeout(() => {
    button.classList.remove("copied");
    if (label) label.textContent = "Copy";
  }, 1800);
}

/**
 * Merge consecutive code fences tagged with the `tabs` keyword into a single
 * tabbed container. Each fence becomes a panel; a language tab bar is built
 * from each block's language label. Safe to call multiple times; already
 * grouped blocks are skipped via a marker attribute.
 *
 * Markdown authoring:
 *   ```python tabs
 *   print("hello")
 *   ```
 *   ```javascript tabs
 *   console.log("hello");
 *   ```
 *
 * @param {HTMLElement} container
 */
export function initCodeTabs(container) {
  const blocks = Array.from(container.querySelectorAll(".code-block[data-tab]:not([data-tabbed])"));
  if (blocks.length === 0) return;

  const groups = groupConsecutive(blocks);

  groups.forEach((run) => {
    if (run.length < 2) {
      // A lone `tabs` fence — render it as a normal code block.
      delete run[0].dataset.tab;
      return;
    }

    const tabs = document.createElement("div");
    tabs.className = "code-tabs";

    const bar = document.createElement("div");
    bar.className = "code-tabs-bar";
    const label = document.createElement("span");
    label.className = "code-tabs-label";
    label.textContent = "Language";
    bar.appendChild(label);

    run.forEach((block, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "code-tab-btn";
      button.textContent = block.dataset.tab;
      if (index === 0) button.classList.add("active");
      button.addEventListener("click", () => activateTab(tabs, index));
      bar.appendChild(button);

      block.setAttribute("data-tabbed", "true");
      delete block.dataset.tab;
      block.hidden = index !== 0;
    });

    run[0].parentNode.insertBefore(tabs, run[0]);
    tabs.appendChild(bar);
    run.forEach((block) => tabs.appendChild(block));
  });
}

/** Split adjacent sibling nodes into maximal consecutive runs. */
function groupConsecutive(nodes) {
  const groups = [];
  let run = [];
  let previous = null;

  for (const node of nodes) {
    if (previous && node.previousElementSibling !== previous) {
      groups.push(run);
      run = [];
    }
    run.push(node);
    previous = node;
  }
  if (run.length) groups.push(run);
  return groups;
}

function activateTab(tabs, index) {
  tabs.querySelectorAll(".code-tab-btn").forEach((button, i) => {
    button.classList.toggle("active", i === index);
  });
  tabs.querySelectorAll(".code-block").forEach((block, i) => {
    block.hidden = i !== index;
  });
}

/**
 * Render the math tokens emitted by the Markdown pipeline with KaTeX, then
 * fall back to auto-rendering explicit `\(…\)` / `\[…\]` spans. Scoped to a
 * single container so chat or other widgets are unaffected.
 * @param {HTMLElement} container
 */
export function initMath(container) {
  const tokens = [...container.querySelectorAll(".math-token:not([data-math-ready])")];

  if (tokens.length && typeof window.katex?.render === "function") {
    for (const token of tokens) {
      try {
        window.katex.render(token.dataset.math || "", token, {
          displayMode: token.dataset.mathDisplay === "true",
          throwOnError: false,
        });
        token.setAttribute("data-math-ready", "");
      } catch (err) {
        token.setAttribute("data-math-ready", "failed");
      }
    }
  }

  if (typeof window.renderMathInElement === "function") {
    window.renderMathInElement(container, {
      delimiters: [
        { left: "\\(", right: "\\)", display: false },
        { left: "\\[", right: "\\]", display: true },
      ],
      throwOnError: false,
    });
  }
}
