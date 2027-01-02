/**
 * chat.js
 * Floating AI-teacher chat widget (Mr. Owl), used on every page. Streams
 * answers from the /api/teacher endpoint on Kaushix API and keeps a short
 * conversation history so Mr. Owl stays context-aware between turns.
 */

import { renderMarkdown, initCopyButtons } from "./markdown.js";
import { initCodeFlows } from "./code-flow.js";
import { showToast } from "./effects.js";

const API_URL = "https://kaushix-api-service.onrender.com";
const ENDPOINT = "/api/teacher";
const HEALTH_ENDPOINT = "/api/health";
const REQUEST_TIMEOUT_MS = 15000;
const SLOW_HINT_MS = 2000;
const MAX_HISTORY_MESSAGES = 8;
const ANSWER_CACHE_KEY = "docnest.chat.answers.v1";
const EXPANDED_KEY = "docnest.chat.expanded";
const MAX_CACHED_ANSWERS = 24;
const MAX_CACHED_LENGTH = 6000;

const TEACHER_NAME = "Mr. Owl";
const USER_NAME = "you";

const WELCOME =
  "I'm **Mr. Owl** — ask me anything about AI, from attention math to building agents.";

const OWL_STATUS = {
  idle: "perched · ready",
  curious: "all ears…",
  thinking: "connecting the dots…",
  sleepy: "dozing on the branch",
  happy: "sharp question",
  celebrate: "hooting with clarity",
  error: "ruffled feathers",
};

const OWL_BOOPS = [
  "feathers preened",
  "yes, I turn 270° too",
  "still sharper than autocomplete",
  "owl eyes on the math",
];

const SUGGESTIONS = [
  "Explain attention like I'm new to ML",
  "What's the difference between RAG and fine-tuning?",
  "Why do LLMs hallucinate?",
  "How do I start learning AI?",
];

const PERSONA_KEY = "docnest.persona";

const PERSONAS = {
  default: {
    label: "Balanced",
    desc: "Clear, crisp explanations",
    prefix: "",
    suggestions: SUGGESTIONS,
  },
  eli5: {
    label: "ELI5",
    desc: "Simple everyday analogies",
    prefix: "Explain your answer as if I'm five, with a simple everyday analogy.",
    suggestions: [
      "What is a neural network, simply?",
      "Why does an LLM need so much data?",
      "What is a token?",
    ],
  },
  engineer: {
    label: "Engineer",
    desc: "Tradeoffs & system internals",
    prefix: "Answer with precise technical detail, including tradeoffs and concrete examples.",
    suggestions: [
      "Compare RAG vs fine-tuning tradeoffs",
      "How does KV-cache work?",
      "When should I use an agent vs a chain?",
    ],
  },
  pirate: {
    label: "Pirate",
    desc: "Nautical banter, real facts",
    prefix: "Answer in the voice of a friendly pirate, but keep the technical facts accurate.",
    suggestions: [
      "Explain transformers, matey",
      "What be retrieval-augmented generation?",
      "Why do LLMs make things up?",
    ],
  },
};

const BUILTIN_ANSWERS = {
  default: [
    "**Attention is how a model decides which words matter most.**\n\n" +
      "Imagine reading *\"The cat sat on the mat because it was tired.\"* " +
      "To understand **\"it\"**, you look back at **\"cat\"**, not \"mat\". " +
      "Attention does that for every word, all at once.\n\n" +
      "- Each word asks: *which other words should I pay attention to?*\n" +
      "- It gets back a weighted mix of their meanings.\n" +
      "- Those weights are learned from lots of examples.\n\n" +
      "That's the whole move — a soft, learned *look here* signal. " +
      "Everything fancy in transformers is built on it.",
    "**RAG** gives the model fresh facts at question time. " +
      "**Fine-tuning** changes the model so it behaves differently all the time.\n\n" +
      "| | RAG | Fine-tuning |\n| --- | --- | --- |\n" +
      "| What changes | the context you pass in | the model's weights |\n" +
      "| Good for | facts, documents, recency | style, format, behaviour |\n" +
      "| Update cost | cheap — edit the docs | expensive — retrain |\n\n" +
      "**Rule of thumb:** if the answer depends on information that changes, " +
      "use RAG. If it depends on *how* the model answers, fine-tune. " +
      "Many real systems use both.",
    "Because language models are trained to produce **plausible next tokens**, " +
      "not to check facts.\n\n" +
      "- They have no built-in database of truth.\n" +
      "- Their knowledge is compressed into weights, so details get blurry.\n" +
      "- Nothing in the basic training loop says *\"I don't know.\"*\n\n" +
      "So when a question lands in a fuzzy corner, the model still completes " +
      "the pattern — fluently and confidently.\n\n" +
      "**To reduce it:** use retrieval (RAG), ask for citations and uncertainty, " +
      "lower the temperature, and verify anything high-stakes.",
    "A practical path, in order:\n\n" +
      "1. **Python + a little linear algebra** — vectors, matrices, dot products.\n" +
      "2. **How models learn** — loss, gradient descent, train/test split. " +
      "Scikit-learn is a great first stop.\n" +
      "3. **Neural networks** — backprop, then PyTorch or TensorFlow.\n" +
      "4. **Transformers** — attention, tokenization, then the original " +
      "*Attention Is All You Need* paper.\n" +
      "5. **Build something small end to end** — a classifier, a RAG bot, " +
      "a tiny fine-tune.\n\n" +
      "Don't collect courses. Ship one small project per topic and the pieces click.",
  ],
  eli5: [
    "It's a team of tiny helpers passing notes.\n\n" +
      "Each helper looks at one little bit of the problem, taps the next helper " +
      "on the shoulder, and says *\"I think this part matters.\"*<br>\n" +
      "The last helper gives the final answer.<br>\n" +
      "The team gets better by practising — every time it's wrong, everyone " +
      "turns their note up or down a little.\n\n" +
      "That's it: lots of tiny helpers, lots of practice.",
    "Think of learning to recognise dogs.\n\n" +
      "If you only see three dogs, you might decide *\"dogs are brown.\"* " +
      "See a million and you learn what makes a dog a dog — whatever its " +
      "colour, size, or pose.<br>\n" +
      "An LLM is doing that trick for **all of language**, so it needs a " +
      "huge pile of examples to spot every pattern.",
    "A token is a tiny Lego brick of text.\n\n" +
      "The word \"cat\" might be one brick. \"Unbelievable\" might be three: " +
      "\"un\", \"believ\", \"able\".<br>\n" +
      "The AI doesn't read words — it reads bricks, one at a time, and " +
      "guesses which brick comes next.",
  ],
  engineer: [
    "**RAG** and **fine-tuning** solve different problems.\n\n" +
      "- **RAG** externalizes knowledge: index documents, retrieve top-k at " +
      "query time, inject into context. Fresh data, citations, cheap updates. " +
      "Retrieval quality becomes your bottleneck, plus extra latency.\n" +
      "- **Fine-tuning** changes weights: durable behaviour and smaller " +
      "inference prompts. But it costs retraining, has no source attribution, " +
      "and can forget old skills.\n\n" +
      "**Decision rule:** knowledge changes → RAG. Behaviour or output shape " +
      "changes → fine-tuning. Most production systems use both — fine-tune " +
      "the style, retrieve the facts.",
    "During autoregressive decoding, each new token would otherwise recompute " +
      "attention over every previous token. The **KV-cache** stores each " +
      "layer's key and value projections so they are computed once.\n\n" +
      "- Without cache: O(n²) work per sequence, repeated every step.\n" +
      "- With cache: O(n) work per new token; memory grows with " +
      "n × layers × heads × d_head.\n\n" +
      "The tradeoff is memory: batch × sequence length drives cache size, " +
      "which is why long contexts need quantization, paging (PagedAttention), " +
      "or offloading. Prefix caching only helps when prompts share an exact prefix.",
    "A **chain** is a fixed graph: A → B → C. An **agent** picks the next step " +
      "at runtime.\n\n" +
      "Use a **chain** when the path is known, latency matters, and you want " +
      "determinism. Use an **agent** when the next action depends on " +
      "intermediate results — variable tool use, search, retries, branching.\n\n" +
      "Agents cost more tokens and are harder to debug. Mitigate with step " +
      "limits, tool allowlists, structured outputs, and traces.\n\n" +
      "**Default to a chain.** Promote to an agent only when you can name the " +
      "specific uncertainty it resolves.",
  ],
  pirate: [
    "Ahoy! A transformer be a ship that reads a whole sentence at once, " +
      "not one word at a time like them old recitation engines.<br>\n" +
      "Every word sends out a wee spyglass called a **query**, and every " +
      "other word holds up a lantern called a **key**. The query finds the " +
      "brightest lanterns — that be **attention**, savvy?<br>\n" +
      "Then it hauls aboard the matching cargo, the **values**, and charts " +
      "the next word. Stack a few decks o' that and ye have a proper " +
      "language vessel.",
    "RAG be like sendin' yer deckhand to the library before ye answer.<br>\n" +
      "First ye stow the documents in the hold — that's the index. When a " +
      "question arrives, yer deckhand fetches the few scrolls that match, " +
      "and the teacher reads those while craftin' the reply.<br>\n" +
      "Fresh facts, no guesswork, and ye can name the very page ye stole " +
      "'em from. Arrr.",
    "Because a language model be a storyteller, not a librarian, me hearty.<br>\n" +
      "It be trained to guess the next word — not to check the logbooks. " +
      "When it can't recall a fact, it still hoists a tale with a confident " +
      "flag, since smooth-sailin' words score well in trainin'.<br>\n" +
      "So trust but verify, Cap'n. Demand citations and keep a lantern handy.",
  ],
};

const TYPING_HTML =
  '<span class="chat-thinking">' +
  '<span class="typing"><span></span><span></span><span></span></span>' +
  '<span class="typing-text">thinking</span>' +
  "</span>";
const TIMING_MARKS = ["send", "firstChunk", "done"];

function readPersona() {
  try {
    const stored = localStorage.getItem(PERSONA_KEY);
    return PERSONAS[stored] ? stored : "default";
  } catch {
    return "default";
  }
}

function writePersona(id) {
  try {
    localStorage.setItem(PERSONA_KEY, id);
  } catch {
    /* storage unavailable — persona stays for this session */
  }
}

let persona = readPersona();

function getPageContext() {
  const path = window.location.pathname;
  if (path.endsWith("/tutorial.html") || path.endsWith("tutorial.html")) {
    const title = document.querySelector(".tutorial-header h1, main h1")?.textContent?.trim();
    return title ? { kind: "tutorial", title } : { kind: "tutorial", title: "" };
  }
  if (path.endsWith("/paper.html") || path.endsWith("paper.html")) {
    const title = document.querySelector(".paper-hero h1, .paper-title, main h1")?.textContent?.trim();
    return title ? { kind: "paper", title } : { kind: "paper", title: "" };
  }
  return null;
}

function emptySuggestions() {
  if (persona === "default") {
    const ctx = getPageContext();
    if (ctx?.kind === "tutorial") {
      return [
        "Summarize this tutorial",
        "Quiz me on the key ideas",
        ...SUGGESTIONS.slice(0, 2),
      ];
    }
    if (ctx?.kind === "paper") {
      return [
        "Summarize this paper",
        "Explain the key architecture here",
        ...SUGGESTIONS.slice(0, 2),
      ];
    }
  }
  return PERSONAS[persona].suggestions;
}

function answerKey(id, question) {
  return `${id}\u0000${question}`;
}

function loadAnswerCache() {
  try {
    const raw = localStorage.getItem(ANSWER_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

let answerCache = loadAnswerCache();

function persistAnswerCache() {
  try {
    localStorage.setItem(ANSWER_CACHE_KEY, JSON.stringify(answerCache));
  } catch {
  }
}

function builtInAnswer(id, question) {
  const list = BUILTIN_ANSWERS[id];
  if (!list) return null;
  const index = PERSONAS[id].suggestions.indexOf(question);
  return index >= 0 && list[index] ? list[index] : null;
}

function getCachedAnswer(id, question) {
  const stored = answerCache[answerKey(id, question)];
  if (typeof stored === "string" && stored.trim()) return stored;
  return builtInAnswer(id, question);
}

function setCachedAnswer(id, question, text) {
  if (!text || !text.trim()) return;
  answerCache[answerKey(id, question)] = text.slice(0, MAX_CACHED_LENGTH);
  const keys = Object.keys(answerCache);
  if (keys.length > MAX_CACHED_ANSWERS) {
    keys.slice(0, keys.length - MAX_CACHED_ANSWERS).forEach((key) => {
      delete answerCache[key];
    });
  }
  persistAnswerCache();
}

const el = {
  launcher: document.getElementById("chat-launcher"),
  badge: document.getElementById("chat-badge"),
  panel: document.getElementById("chat-panel"),
  clear: document.getElementById("chat-clear"),
  close: document.getElementById("chat-close"),
  body: document.getElementById("chat-body"),
  input: document.getElementById("chat-input"),
  send: document.getElementById("chat-send"),
};

let history = [];
let firstOpen = true;
let warmupSent = false;
let slowHintTimer = null;
let activeAbort = null;
let requestCancelled = false;
let isGenerating = false;

const NEAR_BOTTOM_PX = 90;
const OWL_IDLE_SLEEP_MS = 20000;
const OWL_PRIORITY = {
  sleepy: 0,
  idle: 1,
  curious: 2,
  thinking: 3,
  happy: 4,
  celebrate: 5,
  error: 5,
};
const mobileChatQuery = window.matchMedia("(max-width: 640px)");
const coarsePointerQuery = window.matchMedia("(pointer: coarse)");
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let viewportSyncFrame = 0;
let owlMood = "idle";
let owlMoodTimer = null;
let owlSleepTimer = null;
let boopTimer = null;
let boopIndex = 0;
let clearTimer = null;
let suppressFocusCurious = false;
let personaWrap = null;
let personaBtn = null;
let personaMenu = null;

function syncSubtitle(overrideText = null) {
  const subtitle = el.panel?.querySelector(".chat-subtitle");
  if (!subtitle) return;
  subtitle.textContent = overrideText || OWL_STATUS[owlMood] || OWL_STATUS.idle;
}

function clearBoopTimer() {
  if (boopTimer) {
    clearTimeout(boopTimer);
    boopTimer = null;
  }
}

function boopOwl() {
  clearBoopTimer();
  const quip = OWL_BOOPS[boopIndex % OWL_BOOPS.length];
  boopIndex += 1;
  setOwlMood("celebrate", { holdMs: 1100, force: true });
  syncSubtitle(quip);
  boopTimer = setTimeout(() => {
    boopTimer = null;
    syncSubtitle();
  }, 1600);
}

function clearOwlHoldTimer() {
  if (owlMoodTimer) {
    clearTimeout(owlMoodTimer);
    owlMoodTimer = null;
  }
}

function clearOwlSleepTimer() {
  if (owlSleepTimer) {
    clearTimeout(owlSleepTimer);
    owlSleepTimer = null;
  }
}

function armOwlSleepTimer() {
  clearOwlSleepTimer();
  if (!el.panel || el.panel.getAttribute("aria-hidden") !== "false") return;
  if (OWL_PRIORITY[owlMood] > OWL_PRIORITY.curious) return;

  owlSleepTimer = setTimeout(() => {
    owlSleepTimer = null;
    if (
      el.panel?.getAttribute("aria-hidden") === "false" &&
      OWL_PRIORITY[owlMood] <= OWL_PRIORITY.curious
    ) {
      setOwlMood("sleepy", { force: true });
    }
  }, OWL_IDLE_SLEEP_MS);
}

function wakeOwlFromSleep({ to = "idle" } = {}) {
  if (!el.panel || el.panel.getAttribute("aria-hidden") !== "false") return;
  if (owlMood === "sleepy" || OWL_PRIORITY[to] >= OWL_PRIORITY[owlMood]) {
    setOwlMood(to, { force: owlMood === "sleepy" });
  } else {
    armOwlSleepTimer();
  }
}

function setOwlMood(nextMood, { holdMs = 0, force = false } = {}) {
  if (!el.panel) return;
  const mood = nextMood in OWL_PRIORITY ? nextMood : "idle";
  if (!force && OWL_PRIORITY[mood] < OWL_PRIORITY[owlMood]) return;

  clearOwlHoldTimer();
  if (
    mood !== owlMood ||
    el.panel.dataset.owl !== mood ||
    document.body.dataset.owl !== mood
  ) {
    owlMood = mood;
    el.panel.dataset.owl = mood;
    document.body.dataset.owl = mood;
    if (!boopTimer) syncSubtitle();
  }

  if (mood === "thinking" || mood === "error") {
    clearBoopTimer();
    syncSubtitle();
  }

  if (holdMs > 0) {
    owlMoodTimer = setTimeout(() => {
      owlMoodTimer = null;
      const keepCurious =
        document.activeElement === el.input && Boolean(el.input?.value.trim());
      setOwlMood(keepCurious ? "curious" : "idle", { force: true });
    }, holdMs);
  }

  if (mood === "idle" || mood === "curious") {
    armOwlSleepTimer();
  } else {
    clearOwlSleepTimer();
  }
}

function parseSvgElement(markup) {
  const host = document.createElement("div");
  host.innerHTML = markup.trim();
  return host.firstElementChild;
}

function syncOwlAvatar() {
  const headerAvatar = el.panel?.querySelector(".chat-panel-heading .chat-avatar");
  if (headerAvatar) {
    const next = parseSvgElement(avatarSvg({ interactive: true }));
    if (next) headerAvatar.replaceWith(next);
  }

  document.querySelectorAll(".brand-mark svg").forEach((svg) => {
    const next = parseSvgElement(owlSvgMarkup());
    if (next) svg.replaceWith(next);
  });

  const launcherOpen = el.launcher?.querySelector(".chat-launcher-open");
  if (launcherOpen) {
    const next = parseSvgElement(owlSvgMarkup("chat-launcher-open"));
    if (next) launcherOpen.replaceWith(next);
  }
}

/* --------------------------------------------------------------------- */
/* Helpers                                                                */
/* --------------------------------------------------------------------- */

function resizeChatInput() {
  if (!el.input) return;
  el.input.style.height = "auto";
  const nextHeight = Math.min(112, Math.max(24, el.input.scrollHeight));
  el.input.style.height = `${nextHeight}px`;
}

function initComposerCard() {
  const row = el.panel.querySelector(".chat-input-row");
  if (!row || row.querySelector(".chat-composer-bar")) return null;

  row.classList.add("chat-composer");

  const bar = document.createElement("div");
  bar.className = "chat-composer-bar";

  const left = document.createElement("div");
  left.className = "chat-composer-tools";

  const right = document.createElement("div");
  right.className = "chat-composer-submit";

  const hint = document.createElement("span");
  hint.className = "chat-composer-hint";
  hint.textContent = "⏎ send";

  right.append(hint);
  if (el.send) right.appendChild(el.send);

  bar.append(left, right);
  row.appendChild(bar);
  return left;
}

function setGeneratingState(active) {
  isGenerating = active;
  if (!el.send) return;
  el.send.classList.toggle("is-stop", active);
  el.send.setAttribute("aria-label", active ? "Stop generating" : "Send message");
  el.send.title = active ? "Stop generating" : "Send message";
}

function initMobileBackdrop() {
  const widget = document.getElementById("chat-widget");
  if (!widget || widget.querySelector(".chat-backdrop")) return;
  const backdrop = document.createElement("div");
  backdrop.className = "chat-backdrop";
  backdrop.id = "chat-backdrop";
  backdrop.setAttribute("aria-hidden", "true");
  backdrop.addEventListener("click", closeChat);
  widget.insertBefore(backdrop, el.panel);
}

function initExpandButton() {
  const actions = el.panel.querySelector(".chat-header-actions");
  if (!actions || actions.querySelector(".chat-expand")) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "chat-expand";
  btn.id = "chat-expand";
  btn.setAttribute("aria-label", "Toggle wide reading view");
  btn.setAttribute("aria-pressed", "false");
  btn.title = "Toggle wide reading view";
  btn.innerHTML =
    '<svg class="chat-expand-grow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>' +
    "</svg>" +
    '<svg class="chat-expand-shrink" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7"/>' +
    "</svg>";

  const applyExpanded = (expanded) => {
    el.panel.classList.toggle("is-expanded", expanded);
    btn.setAttribute("aria-pressed", expanded ? "true" : "false");
  };

  try {
    if (localStorage.getItem(EXPANDED_KEY) === "1") applyExpanded(true);
  } catch {
    /* storage unavailable */
  }

  btn.addEventListener("click", () => {
    const next = !el.panel.classList.contains("is-expanded");
    applyExpanded(next);
    try {
      localStorage.setItem(EXPANDED_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  });

  if (el.clear && el.clear.parentNode === actions) {
    actions.insertBefore(btn, el.clear);
  } else {
    actions.prepend(btn);
  }
}

function initJumpButton() {
  if (el.panel.querySelector(".chat-jump")) return;
  const jump = document.createElement("button");
  jump.type = "button";
  jump.className = "chat-jump";
  jump.id = "chat-jump";
  jump.hidden = true;
  jump.setAttribute("aria-label", "Scroll to latest message");
  jump.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12l7 7 7-7"/></svg>' +
    "<span>Latest</span>";

  jump.addEventListener("click", () => {
    scrollToBottom({ force: true });
    jump.hidden = true;
  });

  const inputRow = el.panel.querySelector(".chat-input-row");
  if (inputRow) el.panel.insertBefore(jump, inputRow);
  else el.panel.appendChild(jump);
  el.jump = jump;

  el.body.addEventListener("scroll", updateJumpVisibility, { passive: true });
}

function updateJumpVisibility() {
  if (!el.jump) return;
  const distFromBottom =
    el.body.scrollHeight - el.body.scrollTop - el.body.clientHeight;
  el.jump.hidden = distFromBottom <= 120;
}

function init() {
  setOwlMood("idle");
  syncSubtitle();
  syncOwlAvatar();

  try {
    if (localStorage.getItem("docnest.chat.seen") === "1") {
      hideBadge();
    }
  } catch {
    /* storage unavailable */
  }

  initMobileBackdrop();
  initComposerCard();
  initExpandButton();
  initPersonaSelect();
  initJumpButton();

  el.launcher.addEventListener("click", () => {
    const isOpen = el.panel.getAttribute("aria-hidden") === "false";
    isOpen ? closeChat() : openChat();
  });

  el.launcher.addEventListener("pointerenter", warmApi);
  el.launcher.addEventListener("focus", warmApi);

  el.close.addEventListener("click", closeChat);

  el.clear.addEventListener("click", resetConversation);

  el.panel.querySelector(".chat-panel-heading")?.addEventListener("click", (event) => {
    if (event.target.closest(".chat-avatar")) {
      boopOwl();
    }
  });

  el.send.addEventListener("click", () => {
    if (isGenerating) {
      abortActiveRequest();
      return;
    }
    sendMessage();
  });

  el.input.addEventListener("focus", () => {
    if (suppressFocusCurious) return;
    setOwlMood("curious", { force: owlMood === "sleepy" });
  });

  el.input.addEventListener("input", () => {
    resizeChatInput();
    setOwlMood("curious", { force: owlMood === "sleepy" });
  });

  el.input.addEventListener("blur", () => {
    if (owlMood === "curious") {
      setOwlMood("idle", { force: true });
    }
  });

  el.panel.addEventListener("pointerdown", (event) => {
    if (event.target === el.input) return;
    if (owlMood === "sleepy") {
      wakeOwlFromSleep({ to: "idle" });
    } else if (owlMood === "idle" || owlMood === "curious") {
      armOwlSleepTimer();
    }
  });

  el.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!isGenerating) sendMessage();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const personaWrap = el.panel.querySelector(".chat-persona-wrap.is-open");
      if (personaWrap) {
        closePersonaMenu();
        return;
      }
      if (el.panel.getAttribute("aria-hidden") === "false") {
        closeChat();
        el.launcher.focus();
      }
    }
  });

  // "Ask Mr. Owl" calls-to-action elsewhere on the page open the widget.
  document.querySelectorAll("[data-chat-scroll]").forEach((trigger) => {
    trigger.addEventListener("click", (event) => {
      event.preventDefault();
      if (el.panel.getAttribute("aria-hidden") !== "false") {
        openChat();
      }
    });
  });

  window.addEventListener("resize", scheduleViewportSync);
  mobileChatQuery.addEventListener?.("change", scheduleViewportSync);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleViewportSync);
    window.visualViewport.addEventListener("scroll", scheduleViewportSync);
  }
}

function syncChatViewport() {
  if (!el.panel) return;
  const isOpen = el.panel.getAttribute("aria-hidden") === "false";
  if (!isOpen || !mobileChatQuery.matches || !window.visualViewport) {
    el.panel.style.removeProperty("--chat-vv-top");
    el.panel.style.removeProperty("--chat-vv-left");
    el.panel.style.removeProperty("--chat-vv-width");
    el.panel.style.removeProperty("--chat-vv-height");
    return;
  }
  const viewport = window.visualViewport;
  el.panel.style.setProperty("--chat-vv-top", `${Math.round(viewport.offsetTop)}px`);
  el.panel.style.setProperty("--chat-vv-left", `${Math.round(viewport.offsetLeft)}px`);
  el.panel.style.setProperty("--chat-vv-width", `${Math.round(viewport.width)}px`);
  el.panel.style.setProperty("--chat-vv-height", `${Math.round(viewport.height)}px`);
}

function scheduleViewportSync() {
  if (viewportSyncFrame) return;
  viewportSyncFrame = requestAnimationFrame(() => {
    viewportSyncFrame = 0;
    syncChatViewport();
  });
}

function focusChatInput({ triggerCurious = true } = {}) {
  if (mobileChatQuery.matches || coarsePointerQuery.matches) return;
  if (!triggerCurious) suppressFocusCurious = true;
  el.input.focus({ preventScroll: true });
  suppressFocusCurious = false;
}

/* --------------------------------------------------------------------- */
/* Warm-up and timing                                                     */
/* --------------------------------------------------------------------- */

function apiBase() {
  return API_URL.replace(/\/+$/, "");
}

function warmApi() {
  if (warmupSent) return;
  warmupSent = true;
  fetch(`${apiBase()}${HEALTH_ENDPOINT}`, { mode: "no-cors", keepalive: true }).catch(
    () => {}
  );
}

function mark(name) {
  try {
    performance.mark(`docnest.chat.${name}`);
  } catch {
    /* timing unavailable */
  }
}

function resetMarks() {
  try {
    TIMING_MARKS.forEach((name) => performance.clearMarks(`docnest.chat.${name}`));
  } catch {
    /* timing unavailable */
  }
}

function logTiming() {
  try {
    const marks = TIMING_MARKS.map((name) =>
      performance.getEntriesByName(`docnest.chat.${name}`).pop()
    );
    if (!marks[0] || !marks[2]) return;
    console.debug("Mr. Owl timing", {
      firstChunkMs: marks[1]
        ? Math.round(marks[1].startTime - marks[0].startTime)
        : null,
      totalMs: Math.round(marks[2].startTime - marks[0].startTime),
    });
  } catch {
    /* timing unavailable */
  }
}

function showSlowHint(bot) {
  clearSlowHint();
  slowHintTimer = setTimeout(() => {
    if (bot.wrap.classList.contains("streaming")) {
      const hint = bot.content.querySelector(".typing-text");
      if (hint) hint.textContent = "waking up Mr. Owl…";
    }
  }, SLOW_HINT_MS);
}

function clearSlowHint() {
  if (slowHintTimer) clearTimeout(slowHintTimer);
  slowHintTimer = null;
}

function abortActiveRequest() {
  requestCancelled = true;
  if (activeAbort) activeAbort.abort();
  activeAbort = null;
  clearSlowHint();
}

function pushHistory(entry) {
  history.push(entry);
  if (history.length > MAX_HISTORY_MESSAGES) {
    history.splice(0, history.length - MAX_HISTORY_MESSAGES);
  }
}

async function withRetry(task, reset) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    reset();
    const controller = new AbortController();
    activeAbort = controller;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      return await task(controller.signal);
    } catch (error) {
      const retryable =
        !requestCancelled &&
        attempt === 0 &&
        (error.name === "AbortError" || /API error 5\d\d/.test(error.message));
      if (!retryable) throw error;
    } finally {
      clearTimeout(timeout);
      if (activeAbort === controller) activeAbort = null;
    }
  }
  throw new Error("Request failed");
}

/* --------------------------------------------------------------------- */
/* Persona                                                                */
/* --------------------------------------------------------------------- */

function closePersonaMenu() {
  if (!personaWrap || !personaBtn || !personaMenu) return;
  personaWrap.classList.remove("is-open");
  personaBtn.setAttribute("aria-expanded", "false");
  personaMenu.hidden = true;
}

function initPersonaSelect() {
  const composerTools = el.panel.querySelector(".chat-composer-tools");
  const header = el.panel.querySelector(".chat-panel-header");
  const mount = composerTools || header;
  if (!mount || el.panel.querySelector(".chat-persona-wrap")) return;

  const wrap = document.createElement("div");
  wrap.className = "chat-persona-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "chat-persona-btn";
  btn.setAttribute("aria-haspopup", "listbox");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-label", "Choose Mr. Owl voice");

  const dot = document.createElement("span");
  dot.className = "chat-persona-dot";
  dot.setAttribute("aria-hidden", "true");

  const labelSpan = document.createElement("span");
  labelSpan.className = "chat-persona-btn-label";
  labelSpan.textContent = PERSONAS[persona].label;

  const chevron = parseSvgElement(
    '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>'
  );
  btn.append(dot, labelSpan, chevron);

  const menu = document.createElement("div");
  menu.className = "chat-persona-menu";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Mr. Owl voices");
  menu.hidden = true;

  const updateSelected = () => {
    labelSpan.textContent = PERSONAS[persona].label;
    menu.querySelectorAll(".chat-persona-option").forEach((item) => {
      const active = item.dataset.persona === persona;
      item.setAttribute("aria-selected", active ? "true" : "false");
      item.classList.toggle("is-active", active);
    });
  };

  Object.entries(PERSONAS).forEach(([id, p]) => {
    const opt = document.createElement("button");
    opt.type = "button";
    opt.className = "chat-persona-option";
    opt.setAttribute("role", "option");
    opt.dataset.persona = id;

    const title = document.createElement("span");
    title.className = "chat-persona-option-title";
    title.textContent = p.label;

    const desc = document.createElement("span");
    desc.className = "chat-persona-option-desc";
    desc.textContent = p.desc || "";

    opt.append(title, desc);
    opt.addEventListener("click", () => {
      persona = PERSONAS[id] ? id : "default";
      writePersona(persona);
      updateSelected();
      closePersonaMenu();
      renderChips();
      showToast(`Mr. Owl voice — ${PERSONAS[persona].label}`);
    });
    menu.appendChild(opt);
  });

  updateSelected();

  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    const nextOpen = menu.hidden;
    wrap.classList.toggle("is-open", nextOpen);
    btn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
    menu.hidden = !nextOpen;
  });

  document.addEventListener("click", (event) => {
    if (!menu.hidden && !wrap.contains(event.target)) {
      closePersonaMenu();
    }
  });

  wrap.append(btn, menu);
  personaWrap = wrap;
  personaBtn = btn;
  personaMenu = menu;

  if (composerTools) {
    composerTools.prepend(wrap);
  } else {
    const actions = header.querySelector(".chat-header-actions");
    if (actions) header.insertBefore(wrap, actions);
    else header.appendChild(wrap);
  }
}

/* --------------------------------------------------------------------- */
/* Open / close                                                           */
/* --------------------------------------------------------------------- */

function openChat() {
  warmApi();
  el.panel.setAttribute("aria-hidden", "false");
  el.launcher.setAttribute("aria-expanded", "true");
  el.launcher.classList.add("active");
  document.getElementById("chat-backdrop")?.classList.add("is-open");
  syncChatViewport();

  if (firstOpen) {
    firstOpen = false;
    hideBadge();
    addMessage(TEACHER_NAME, WELCOME, "bot", { allowFollowups: false });
    renderChips();
  }

  if (owlMood === "sleepy") {
    setOwlMood("idle", { force: true });
  } else {
    armOwlSleepTimer();
  }

  resizeChatInput();
  focusChatInput({ triggerCurious: false });
  scheduleViewportSync();
  updateJumpVisibility();
}

function closeChat() {
  clearOwlSleepTimer();
  closePersonaMenu();
  if (owlMood === "curious" || owlMood === "sleepy") {
    setOwlMood("idle", { force: true });
  }
  el.panel.setAttribute("aria-hidden", "true");
  el.launcher.setAttribute("aria-expanded", "false");
  el.launcher.classList.remove("active");
  document.getElementById("chat-backdrop")?.classList.remove("is-open");
  el.input.blur();
  syncChatViewport();
}

function resetConversation() {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  abortActiveRequest();
  setGeneratingState(false);

  const performReset = () => {
    clearTimer = null;
    history = [];
    el.body.classList.remove("is-clearing");
    el.body.innerHTML = "";
    addMessage(TEACHER_NAME, WELCOME, "bot", { allowFollowups: false });
    renderChips();
    el.input.value = "";
    resizeChatInput();
    updateJumpVisibility();
    setOwlMood("idle", { force: true });
    focusChatInput({ triggerCurious: false });
  };

  if (reducedMotionQuery.matches || !el.body.children.length) {
    performReset();
    return;
  }

  el.body.classList.add("is-clearing");
  clearTimer = setTimeout(performReset, 170);
}

function hideBadge() {
  if (el.badge) el.badge.hidden = true;
  el.launcher?.classList.remove("attention");
  try {
    localStorage.setItem("docnest.chat.seen", "1");
  } catch {
    /* storage unavailable */
  }
}

/* --------------------------------------------------------------------- */
/* Rendering                                                              */
/* --------------------------------------------------------------------- */

function owlSvgMarkup(extraClass = "") {
  const classes = extraClass ? `chat-owl ${extraClass}` : "chat-owl";
  return `
      <svg class="${classes}" viewBox="2 1.5 20 21" fill="none" stroke="currentColor" stroke-width="1.05" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path class="owl-body" d="M7.2 4.7C6.1 3.2 5.4 3.6 5.8 5.8 5.0 7.5 4.7 9.9 4.9 12.6 5.2 17.0 8.0 19.7 12 19.7c4.0 0 6.8-2.7 7.1-7.1.2-2.7-.1-5.1-.9-6.8.4-2.2-.3-2.6-1.4-1.1-1.4-.7-3-.9-4.8-.9-1.8 0-3.4.2-4.8.9Z" fill="currentColor" fill-opacity=".14"/>
        <path class="owl-wing owl-wing-l" d="M5.1 11.4c-1.3 1.7-1.1 4.7 1.2 6.2"/>
        <path class="owl-wing owl-wing-r" d="M18.9 11.4c1.3 1.7 1.1 4.7-1.2 6.2"/>
        <path d="M9.6 16.4c1.5.9 3.3.9 4.8 0" opacity=".7"/>
        <path d="M8.8 21.1 9.6 19.7l.8 1.4M13.6 21.1l.8-1.4.8 1.4"/>
        <path class="owl-brow owl-brow-l" d="M6.7 6.9c1.5-.8 3.1-.5 4.3.5"/>
        <path class="owl-brow owl-brow-r" d="M17.3 6.9c-1.5-.8-3.1-.5-4.3.5"/>
        <g class="owl-eye owl-eye-l">
          <circle cx="9.1" cy="9.6" r="2.6"/>
          <g class="owl-pupil owl-pupil-l">
            <circle cx="9.3" cy="9.7" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="9.8" cy="9.1" r=".42" fill="#fff" fill-opacity=".9" stroke="none"/>
          </g>
          <path class="owl-lid owl-lid-l" d="M6.7 9.4c1.5 1.1 3.3 1.1 4.8 0"/>
        </g>
        <g class="owl-eye owl-eye-r">
          <circle cx="14.9" cy="9.6" r="2.6"/>
          <g class="owl-pupil owl-pupil-r">
            <circle cx="15.1" cy="9.7" r="1.2" fill="currentColor" stroke="none"/>
            <circle cx="15.6" cy="9.1" r=".42" fill="#fff" fill-opacity=".9" stroke="none"/>
          </g>
          <path class="owl-lid owl-lid-r" d="M12.5 9.4c1.5 1.1 3.3 1.1 4.8 0"/>
        </g>
        <path class="owl-beak" d="M11.1 11.4 12 13.1l.9-1.7a1.5 1.5 0 0 0-1.8 0Z" fill="currentColor"/>
        <g class="owl-sparkles">
          <path d="M2.8 5.2v1.8M1.9 6.1h1.8M21.2 5.2v1.8M20.3 6.1h1.8M12 1.8v1.4M11.3 2.5h1.4"/>
        </g>
      </svg>`;
}

function avatarSvg({ interactive = false } = {}) {
  if (interactive) {
    return `
    <button type="button" class="chat-avatar" aria-label="Boop Mr. Owl" title="Mr. Owl">
      ${owlSvgMarkup()}
    </button>`;
  }
  return `
    <span class="chat-avatar" aria-hidden="true">
      ${owlSvgMarkup()}
    </span>`;
}

function revealMessage(wrap) {
  const content = wrap.querySelector(".chat-msg-content");
  if (!content || !content.children.length) return;
  Array.from(content.children).forEach((child, index) => {
    child.style.setProperty("--i", index);
  });
  wrap.classList.add("reveal");
}

function revealLetters(wrap) {
  const content = wrap.querySelector(".chat-msg-content");
  if (!content) return 0;

  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement.closest("pre, code, table, .code-block, .copy-btn")) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  let count = 0;
  nodes.forEach((node) => {
    const fragment = document.createDocumentFragment();
    node.nodeValue.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        fragment.appendChild(document.createTextNode(part));
        return;
      }
      const word = document.createElement("span");
      word.className = "chat-word";
      splitGraphemes(part).forEach((grapheme) => {
        const char = document.createElement("span");
        char.className = "chat-char";
        char.style.setProperty("--i", count++);
        char.textContent = grapheme;
        word.appendChild(char);
      });
      fragment.appendChild(word);
    });
    node.parentNode.replaceChild(fragment, node);
  });

  if (!count) return 0;
  const step = Math.max(1, Math.min(18, Math.round(2000 / count)));
  content.style.setProperty("--step", `${step}ms`);
  wrap.classList.remove("reveal-letters");
  void content.offsetWidth;
  wrap.classList.add("reveal-letters");
  return count * step + 680;
}

function revealBotContent(wrap) {
  const duration = revealLetters(wrap);
  if (duration) {
    wrap.classList.remove("reveal");
  } else {
    wrap.classList.remove("reveal-letters");
    revealMessage(wrap);
  }
  return duration;
}

let graphemeSegmenter;

function splitGraphemes(text) {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    graphemeSegmenter ||= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(graphemeSegmenter.segment(text), (entry) => entry.segment);
  }
  return Array.from(text);
}

function scrollToMessage(wrap) {
  if (!wrap) return;
  const bodyTop = el.body.getBoundingClientRect().top;
  const nodeTop = wrap.getBoundingClientRect().top;
  const target = el.body.scrollTop + (nodeTop - bodyTop) - 10;
  const max = el.body.scrollHeight - el.body.clientHeight;
  el.body.scrollTo({
    top: Math.max(0, Math.min(target, max)),
    behavior: "smooth",
  });
}

function attachMessageActions(wrap, rawText, { allowFollowups = true } = {}) {
  const stack = wrap.querySelector(".chat-msg-stack");
  if (!stack) return;
  stack.querySelector(".chat-msg-actions")?.remove();

  const bar = document.createElement("div");
  bar.className = "chat-msg-actions";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "chat-msg-action";
  copyBtn.textContent = "Copy";
  copyBtn.addEventListener("click", async () => {
    const text = rawText || wrap.querySelector(".chat-msg-content")?.innerText || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "Copied";
      copyBtn.classList.add("is-done");
      setTimeout(() => {
        copyBtn.textContent = "Copy";
        copyBtn.classList.remove("is-done");
      }, 1400);
    } catch {
      showToast("Copy unavailable");
    }
  });
  bar.appendChild(copyBtn);

  if (allowFollowups) {
    const simplerBtn = document.createElement("button");
    simplerBtn.type = "button";
    simplerBtn.className = "chat-msg-action";
    simplerBtn.textContent = "Simpler";
    simplerBtn.addEventListener("click", () => {
      if (isGenerating) return;
      sendMessage(
        "Explain your previous answer more simply with a concrete everyday analogy.",
        { displayText: "Explain more simply" }
      );
    });

    const deeperBtn = document.createElement("button");
    deeperBtn.type = "button";
    deeperBtn.className = "chat-msg-action";
    deeperBtn.textContent = "Deeper";
    deeperBtn.addEventListener("click", () => {
      if (isGenerating) return;
      sendMessage(
        "Go deeper into the technical mechanics and tradeoffs of your previous answer.",
        { displayText: "Go deeper" }
      );
    });

    bar.append(simplerBtn, deeperBtn);
  }

  const cachedNote = stack.querySelector(".chat-cached-note");
  if (cachedNote) stack.insertBefore(bar, cachedNote);
  else stack.appendChild(bar);
}

function addMessage(
  author,
  text,
  type,
  { scroll = true, allowFollowups = true } = {}
) {
  const wrap = document.createElement("div");
  wrap.className = `chat-msg ${type}`;

  const stack = document.createElement("div");
  stack.className = "chat-msg-stack";

  const content = document.createElement("div");
  content.className = "chat-msg-content";

  if (type === "bot") {
    content.innerHTML = renderMarkdown(text);
    initCopyButtons(wrap);
    initCodeFlows(wrap);
  } else {
    content.textContent = text;
  }
  stack.appendChild(content);
  wrap.appendChild(stack);

  el.body.appendChild(wrap);
  if (type === "bot") {
    revealBotContent(wrap);
    attachMessageActions(wrap, text, { allowFollowups });
  }
  if (scroll) scrollToBottom();
  updateJumpVisibility();
  return wrap;
}

function addStreamingMessage({ scroll = true } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "chat-msg bot streaming";

  const stack = document.createElement("div");
  stack.className = "chat-msg-stack";

  const content = document.createElement("div");
  content.className = "chat-msg-content";
  content.innerHTML = TYPING_HTML;
  stack.appendChild(content);
  wrap.appendChild(stack);

  el.body.appendChild(wrap);
  if (scroll) scrollToBottom();
  updateJumpVisibility();
  return { wrap, content };
}

function finishStream(bot, answer, { streamed = false, allowFollowups = true } = {}) {
  bot.content.innerHTML = renderMarkdown(answer);
  initCopyButtons(bot.wrap);
  initCodeFlows(bot.wrap);
  bot.wrap.classList.remove("streaming");
  attachMessageActions(bot.wrap, answer, { allowFollowups });
  if (streamed) {
    bot.wrap.classList.remove("reveal-letters");
    bot.wrap.classList.add("reveal-stream-done");
  } else {
    revealBotContent(bot.wrap);
  }
  scrollToBottom();
  updateJumpVisibility();
}

function addCachedMessage(text, onRefresh) {
  const wrap = document.createElement("div");
  wrap.className = "chat-msg bot cached";

  const stack = document.createElement("div");
  stack.className = "chat-msg-stack";

  const content = document.createElement("div");
  content.className = "chat-msg-content";
  content.innerHTML = renderMarkdown(text);
  stack.appendChild(content);

  const note = document.createElement("div");
  note.className = "chat-cached-note";

  const tag = document.createElement("span");
  tag.className = "chat-cached-label";
  tag.textContent = "Cached answer";

  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "chat-cached-refresh";
  refresh.textContent = "Refresh";
  refresh.addEventListener("click", onRefresh);

  note.append(tag, refresh);
  stack.appendChild(note);

  wrap.appendChild(stack);
  el.body.appendChild(wrap);
  initCopyButtons(wrap);
  initCodeFlows(wrap);
  const duration = revealBotContent(wrap);
  attachMessageActions(wrap, text, { allowFollowups: true });
  note.style.setProperty("--note-delay", `${Math.min(3600, duration + 120)}ms`);
  updateJumpVisibility();
  return { wrap, content, note, tag, refresh };
}

function renderChips() {
  el.body.querySelectorAll(".chat-chips").forEach((node) => node.remove());
  if (history.length > 0) return;

  const wrap = document.createElement("div");
  wrap.className = "chat-chips";

  const ctx = getPageContext();
  const heading = document.createElement("span");
  heading.className = "chat-chips-heading";
  heading.textContent =
    ctx?.kind === "tutorial"
      ? "On this guide"
      : ctx?.kind === "paper"
        ? "On this paper"
        : "Suggested";
  wrap.appendChild(heading);

  emptySuggestions().forEach((suggestion, index) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chat-chip";
    chip.style.setProperty("--i", index);

    const text = document.createElement("span");
    text.className = "chat-chip-text";
    text.textContent = suggestion;

    const arrow = document.createElement("span");
    arrow.className = "chat-chip-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";

    chip.append(text, arrow);
    chip.addEventListener("click", () => sendMessage(suggestion));
    wrap.appendChild(chip);
  });

  el.body.appendChild(wrap);
  scrollToBottom();
}

function scrollToBottom({ force = false, smooth = true } = {}) {
  if (!force && !isNearBottom()) return;
  el.body.scrollTo({
    top: el.body.scrollHeight,
    behavior: smooth ? "smooth" : "instant",
  });
}

function isNearBottom() {
  return (
    el.body.scrollHeight - el.body.scrollTop - el.body.clientHeight <=
    NEAR_BOTTOM_PX
  );
}

/* --------------------------------------------------------------------- */
/* API + send                                                             */
/* --------------------------------------------------------------------- */

async function askTeacher(
  message,
  signal,
  uiState = null,
  { endpoint = ENDPOINT, historyPayload = history } = {}
) {
  const response = await fetch(`${apiBase()}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      history: historyPayload,
      ...(uiState ? { ui_state: uiState } : {}),
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(`API error ${response.status}`);
  }

  const data = await response.json();
  return data.response;
}

async function openTeacherStream(
  message,
  signal,
  uiState = null,
  { endpoint = ENDPOINT, historyPayload = history } = {}
) {
  const response = await fetch(`${apiBase()}${endpoint}?stream=1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      history: historyPayload,
      ...(uiState ? { ui_state: uiState } : {}),
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(`API error ${response.status}`);
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    throw new Error("Streaming unavailable");
  }
  return response;
}

async function readEventStream(response, onDelta) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let finished = false;

  while (!finished) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    while (!finished) {
      const boundary = buffer.match(/\r?\n\r?\n/);
      if (!boundary) break;

      const raw = buffer.slice(0, boundary.index);
      buffer = buffer.slice(boundary.index + boundary[0].length);

      for (const line of raw.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;

        if (payload === "[DONE]") {
          finished = true;
          break;
        }

        let frame;
        try {
          frame = JSON.parse(payload);
        } catch {
          continue;
        }

        if (frame.error) {
          throw new Error(String(frame.error));
        }
        if (typeof frame.content === "string" && frame.content) {
          fullText += frame.content;
          onDelta(fullText);
        }
      }
    }
  }

  return fullText;
}

async function streamTeacher(
  message,
  signal,
  onDelta,
  uiState = null,
  options = {}
) {
  const response = await openTeacherStream(message, signal, uiState, options);
  return readEventStream(response, onDelta);
}

export function warmTeacherApi() {
  warmApi();
}

export async function streamQuickAnswer({
  message,
  uiState = null,
  signal,
  onDelta,
  endpoint = "/api/teacher",
  fallbackEndpoint = "/api/assistant",
  stream = false,
}) {
  const runEndpoint = async (targetEndpoint, attemptSignal) => {
    const options = { endpoint: targetEndpoint, historyPayload: [] };
    if (stream && typeof onDelta === "function") {
      try {
        const streamed = await streamTeacher(message, attemptSignal, onDelta, uiState, options);
        if (streamed && streamed.trim()) return streamed;
      } catch (err) {
        if (attemptSignal.aborted) throw err;
      }
    }
    return askTeacher(message, attemptSignal, uiState, options);
  };

  const candidates =
    fallbackEndpoint && fallbackEndpoint !== endpoint
      ? [endpoint, fallbackEndpoint]
      : [endpoint];

  let lastError;
  for (const targetEndpoint of candidates) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        return await runEndpoint(targetEndpoint, controller.signal);
      } catch (error) {
        lastError = error;
        const retryable =
          !signal?.aborted &&
          attempt === 0 &&
          (error.name === "AbortError" || /API error 5\d\d/.test(error.message));
        if (!retryable) break;
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", onAbort);
      }
    }
    if (signal?.aborted) break;
  }
  throw lastError || new Error("Quick answer request failed");
}

export function openChatWithContext({ userLabel, userPrompt, seedAnswer = "" }) {
  if (!el.launcher || !el.panel) return;
  openChat();
  if (!seedAnswer) {
    sendMessage(userPrompt, { displayText: userLabel });
    return;
  }
  el.body.querySelectorAll(".chat-chips").forEach((node) => node.remove());
  addMessage(USER_NAME, userLabel, "user", { scroll: false });
  pushHistory({ role: "user", content: userPrompt });
  addMessage(TEACHER_NAME, seedAnswer, "bot", { scroll: true });
  pushHistory({ role: "assistant", content: seedAnswer });
  setOwlMood("happy", { holdMs: 1800, force: true });
  focusChatInput({ triggerCurious: false });
}

async function sendMessage(
  preset,
  { forceLive = false, target = null, displayText = null } = {}
) {
  const message = (typeof preset === "string" ? preset : el.input.value).trim();

  if (!message || isGenerating) return;

  el.body.querySelectorAll(".chat-chips").forEach((node) => node.remove());

  const userVisible = displayText || message;
  const isSuggestion = PERSONAS[persona].suggestions.includes(message);
  const cached = forceLive ? null : getCachedAnswer(persona, message);

  el.input.value = "";
  resizeChatInput();

  if (cached) {
    addMessage(USER_NAME, userVisible, "user", { scroll: false });
    pushHistory({ role: "user", content: message });
    const bubble = addCachedMessage(cached, () => {
      sendMessage(message, { forceLive: true, target: bubble });
    });
    pushHistory({ role: "assistant", content: cached });
    setOwlMood("happy", { holdMs: 1800, force: true });
    requestAnimationFrame(() => scrollToMessage(bubble.wrap));
    return;
  }

  if (!target) {
    addMessage(USER_NAME, userVisible, "user", { scroll: false });
    pushHistory({ role: "user", content: message });
  }

  const pageCtx = getPageContext();
  const uiState = pageCtx ? { page: pageCtx } : null;
  const contextLine = pageCtx?.title
    ? `[Context: user is reading the DocNest ${pageCtx.kind} "${pageCtx.title}"]`
    : "";
  const identityLine = "Answer as Mr. Owl, DocNest's AI teacher.";
  const prefix = PERSONAS[persona].prefix;
  const outgoing = [identityLine, prefix, contextLine, message].filter(Boolean).join("\n\n");

  requestCancelled = false;
  resetMarks();
  mark("send");

  setGeneratingState(true);
  const bot = target || addStreamingMessage({ scroll: false });
  if (!target) scrollToBottom({ force: true, smooth: false });
  if (target) {
    bot.wrap.classList.add("streaming");
    bot.wrap.classList.remove("error", "reveal-stream-done");
    bot.tag.textContent = "Fetching a fresh answer…";
    bot.refresh.disabled = true;
  }
  setOwlMood("thinking", { force: true });
  showSlowHint(bot);

  let firstDelta = false;
  let latestStreamText = "";
  let deltaFrame = 0;

  const flushStreamRender = () => {
    deltaFrame = 0;
    if (!latestStreamText || !bot.wrap.classList.contains("streaming")) return;
    bot.content.innerHTML = renderMarkdown(latestStreamText);
    scrollToBottom();
    updateJumpVisibility();
  };

  const cancelDeltaFrame = () => {
    if (deltaFrame) {
      cancelAnimationFrame(deltaFrame);
      deltaFrame = 0;
    }
  };

  const resetBot = () => {
    cancelDeltaFrame();
    firstDelta = false;
    latestStreamText = "";
    bot.wrap.classList.add("streaming");
    bot.content.innerHTML = TYPING_HTML;
    clearSlowHint();
    showSlowHint(bot);
  };

  const onDelta = (partialText) => {
    latestStreamText = partialText || "";
    if (!firstDelta) {
      firstDelta = true;
      mark("firstChunk");
      clearSlowHint();
    }
    if (!deltaFrame && latestStreamText) {
      deltaFrame = requestAnimationFrame(flushStreamRender);
    }
  };

  try {
    let answer;
    let streamed = false;
    try {
      answer = await withRetry(
        (signal) => streamTeacher(outgoing, signal, onDelta, uiState),
        resetBot
      );
      if (!answer || !answer.trim()) throw new Error("Empty stream response");
      streamed = true;
    } catch (streamError) {
      if (requestCancelled) throw streamError;
      resetBot();
      answer = await withRetry(
        (signal) => askTeacher(outgoing, signal, uiState),
        resetBot
      );
    }

    cancelDeltaFrame();
    if (isSuggestion) setCachedAnswer(persona, message, answer);
    if (!target) pushHistory({ role: "assistant", content: answer });
    finishStream(bot, answer, { streamed });
    if (target) {
      bot.tag.textContent = "Live answer · cached";
      bot.refresh.disabled = false;
    }
    setOwlMood("celebrate", { holdMs: 2200, force: true });
    mark("done");
    logTiming();
  } catch (error) {
    cancelDeltaFrame();
    if (requestCancelled) {
      bot.wrap.classList.remove("streaming");
      if (latestStreamText.trim()) {
        finishStream(bot, latestStreamText, { streamed: true });
        if (!target) pushHistory({ role: "assistant", content: latestStreamText });
      } else {
        bot.content.innerHTML = '<p class="chat-stopped-note">Stopped.</p>';
      }
      if (target) {
        bot.tag.textContent = "Cached answer";
        bot.refresh.disabled = false;
      }
      setOwlMood("idle", { force: true });
      return;
    }
    console.error("Teacher chat error:", error);
    clearSlowHint();
    bot.wrap.classList.remove("streaming");
    const fallback = target ? getCachedAnswer(persona, message) : null;
    if (fallback) {
      bot.content.innerHTML = renderMarkdown(fallback);
      revealBotContent(bot.wrap);
      attachMessageActions(bot.wrap, fallback);
      bot.tag.textContent = "Cached answer";
      setOwlMood("happy", { holdMs: 1800, force: true });
    } else {
      bot.wrap.classList.add("error");
      bot.content.textContent =
        `! Couldn't reach Mr. Owl — ${error.message}. ` +
        "Check your connection and try again in a moment.";
      revealBotContent(bot.wrap);
      setOwlMood("error", { holdMs: 2400, force: true });
    }
    if (target) bot.refresh.disabled = false;
    scrollToBottom();
    updateJumpVisibility();
  } finally {
    clearSlowHint();
    setGeneratingState(false);
    focusChatInput({ triggerCurious: false });
  }
}

if (el.launcher && el.panel) {
  init();
}
