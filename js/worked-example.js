import { escapeHtml } from "./utils.js";
import { renderMarkdown } from "./markdown.js";

const SELECTOR = ".worked-example";
const HEADING = /^###\s+(.+?)\s*$/;
const TITLE = /^title:\s*(.+)$/i;

function parseSource(source) {
  const data = {
    title: "",
    problem: "",
    given: "",
    find: "",
    steps: [],
    answer: "",
    note: "",
    noteLabel: "Takeaway",
  };

  let key = null;
  let stepLabel = "";
  let buffer = [];
  let fence = null;

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!key || !body) return;
    if (key === "step") {
      data.steps.push({ label: stepLabel, body });
    } else {
      data[key] = data[key] ? `${data[key]}\n\n${body}` : body;
    }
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

    const titleMatch = line.match(TITLE);
    if (titleMatch && !key) {
      data.title = titleMatch[1].trim();
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      flush();
      const raw = heading[1].trim();
      const label = raw.toLowerCase();
      stepLabel = "";

      if (/^step\b/.test(label)) {
        key = "step";
        stepLabel = raw.replace(/^step\b\s*:?\s*/i, "").trim();
      } else if (/^(solution|work)$/.test(label)) {
        key = "step";
      } else if (/^(problem|prompt|question)$/.test(label)) {
        key = "problem";
      } else if (/^(given|input|data)$/.test(label)) {
        key = "given";
      } else if (/^(find|output|required|goal)$/.test(label)) {
        key = "find";
      } else if (/^(answer|result)$/.test(label)) {
        key = "answer";
      } else if (/^(note|takeaway|check|why)$/.test(label)) {
        key = "note";
        data.noteLabel = raw;
      } else {
        key = "step";
        stepLabel = raw;
      }
      continue;
    }

    if (key) buffer.push(line);
  }

  flush();
  return data;
}

function section(content, className) {
  if (!content) return "";
  return `<div class="${className}">${renderMarkdown(content)}</div>`;
}

function build(data) {
  const parts = [`<div class="worked-head">
      <span class="worked-kicker">Worked example</span>
      ${data.title ? `<h4 class="worked-title">${escapeHtml(data.title)}</h4>` : ""}
    </div>`];

  parts.push(`<div class="worked-body">`);

  parts.push(section(data.problem, "worked-problem"));

  if (data.given || data.find) {
    parts.push(`<div class="worked-meta">
      ${data.given ? `<div class="worked-meta-item"><span class="worked-meta-label">Given</span>${renderMarkdown(data.given)}</div>` : ""}
      ${data.find ? `<div class="worked-meta-item"><span class="worked-meta-label">Find</span>${renderMarkdown(data.find)}</div>` : ""}
    </div>`);
  }

  if (data.steps.length) {
    const steps = data.steps
      .map(
        ({ label, body }, index) => `
          <li class="worked-step">
            <span class="worked-step-num" aria-hidden="true">${index + 1}</span>
            <div class="worked-step-body">
              ${label ? `<p class="worked-step-label">${escapeHtml(label)}</p>` : ""}
              ${renderMarkdown(body)}
            </div>
          </li>`
      )
      .join("");
    parts.push(`<ol class="worked-steps">${steps}</ol>`);
  }

  if (data.answer) {
    parts.push(`<div class="worked-answer">
      <span class="worked-answer-label">Answer</span>
      <div>${renderMarkdown(data.answer)}</div>
    </div>`);
  }

  if (data.note) {
    parts.push(`<div class="worked-note" data-label="${escapeHtml(data.noteLabel)}">${renderMarkdown(data.note)}</div>`);
  }

  parts.push(`</div>`);
  return parts.join("");
}

export function initWorkedExamples(container = document) {
  const targets = [...container.querySelectorAll(`${SELECTOR}:not([data-worked-ready])`)];

  for (const element of targets) {
    const source = element.dataset.workedSrc;
    if (source) {
      element.innerHTML = build(parseSource(decodeURIComponent(source)));
      element.removeAttribute("data-worked-src");
    }
    element.setAttribute("data-worked-ready", "");
  }

  return targets.length;
}
