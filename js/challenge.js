import { escapeHtml } from "./utils.js";
import { renderMarkdown } from "./markdown.js";

const SELECTOR = ".challenge";
const HEADING = /^###\s+(.+?)\s*$/;
const HEADER_KV = /^(title|kind|badge):\s*(.+)$/i;

function parseChallenge(source) {
  const data = {
    title: "",
    kind: "Try it first",
    prompt: "",
    hint: "",
    solution: "",
  };

  let key = null;
  let buffer = [];
  let fence = null;

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!key || !body) return;
    data[key] = data[key] ? `${data[key]}\n\n${body}` : body;
  };

  for (const line of source.replace(/\r\n/g, "\n").split("\n")) {
    const fenceMatch = line.match(/^[ \t]*(`{3,}|~{3,})/);

    if (fence) {
      if (key) buffer.push(line);
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }

    if (fenceMatch) {
      fence = fenceMatch[1];
      if (key) buffer.push(line);
      continue;
    }

    if (!key) {
      const kv = line.match(HEADER_KV);
      if (kv) {
        const field = kv[1].toLowerCase();
        if (field === "title") data.title = kv[2].trim();
        else data.kind = kv[2].trim();
        continue;
      }
    }

    const heading = line.match(HEADING);
    if (heading) {
      flush();
      const label = heading[1].trim().toLowerCase();
      if (/^(prompt|problem|question|task|bug|challenge)$/.test(label)) {
        key = "prompt";
      } else if (/^(hint|clue)$/.test(label)) {
        key = "hint";
      } else if (/^(solution|answer|explanation|fix)$/.test(label)) {
        key = "solution";
      } else {
        key = key || "prompt";
      }
      continue;
    }

    if (key) buffer.push(line);
  }

  flush();
  return data;
}

function buildChallenge(data, index) {
  const hintId = `challenge-hint-${index}`;
  const solId = `challenge-solution-${index}`;

  return `
    <div class="challenge-head">
      <span class="challenge-kicker">${escapeHtml(data.kind || "Try it first")}</span>
      ${data.title ? `<h4 class="challenge-title">${escapeHtml(data.title)}</h4>` : ""}
    </div>
    <div class="challenge-prompt">${renderMarkdown(data.prompt || "")}</div>
    <div class="challenge-controls">
      ${
        data.hint
          ? `<button type="button" class="challenge-btn challenge-hint-btn" aria-expanded="false" aria-controls="${hintId}">Show hint</button>`
          : ""
      }
      <button type="button" class="challenge-btn challenge-reveal-btn" aria-expanded="false" aria-controls="${solId}">Reveal solution</button>
    </div>
    ${
      data.hint
        ? `<div class="challenge-panel challenge-hint" id="${hintId}" hidden>
             <span class="challenge-panel-label">Hint</span>
             <div class="challenge-panel-body">${renderMarkdown(data.hint)}</div>
           </div>`
        : ""
    }
    <div class="challenge-panel challenge-solution" id="${solId}" hidden>
      <span class="challenge-panel-label">Solution</span>
      <div class="challenge-panel-body">${renderMarkdown(data.solution || "")}</div>
    </div>
  `;
}

let seq = 0;

export function initChallenges(container = document) {
  const targets = [...container.querySelectorAll(`${SELECTOR}:not([data-challenge-ready])`)];

  for (const element of targets) {
    const raw = element.dataset.challengeSrc;
    if (raw) {
      seq += 1;
      const data = parseChallenge(decodeURIComponent(raw));
      element.innerHTML = buildChallenge(data, seq);
      element.removeAttribute("data-challenge-src");

      const hintBtn = element.querySelector(".challenge-hint-btn");
      const hintPanel = element.querySelector(".challenge-hint");
      if (hintBtn && hintPanel) {
        hintBtn.addEventListener("click", () => {
          const open = hintPanel.hidden;
          hintPanel.hidden = !open;
          hintBtn.setAttribute("aria-expanded", String(open));
          hintBtn.textContent = open ? "Hide hint" : "Show hint";
        });
      }

      const revealBtn = element.querySelector(".challenge-reveal-btn");
      const solPanel = element.querySelector(".challenge-solution");
      if (revealBtn && solPanel) {
        revealBtn.addEventListener("click", () => {
          const open = solPanel.hidden;
          solPanel.hidden = !open;
          revealBtn.setAttribute("aria-expanded", String(open));
          revealBtn.textContent = open ? "Hide solution" : "Reveal solution";
          element.classList.toggle("is-revealed", open);
        });
      }
    }
    element.setAttribute("data-challenge-ready", "");
  }

  return targets.length;
}
