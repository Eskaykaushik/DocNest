/* Appearance control — one popover for both axes: skin × theme.
   js/theme.js sets the pre-paint attributes; this module owns the UI,
   persistence, the diagram wobble filter, and reconciles the attributes with
   the saved choice if the boot script was stale or blocked. Adding a skin or
   theme = one entry below. */

const SKIN_KEY = "docnest.skin";
const THEME_KEY = "docnest.theme";
const DEFAULT_SKIN = "paper";
const DEFAULT_THEME = "dark";
const FILTER_ID = "dn-wobble";
const DEFS_ID = "dn-skin-defs";

export const SKINS = [
  { id: "paper", label: "Paper" },
  { id: "doodle", label: "Doodle" },
];

export const THEMES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

let controlEl = null;
let triggerBtn = null;
let triggerLabelEl = null;
let popoverEl = null;
let observer = null;

export function getAppearance() {
  return { skin: resolveSkin(), theme: resolveTheme() };
}

function storedValue(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function resolveSkin() {
  const attr = document.documentElement.dataset.skin;
  if (SKINS.some((item) => item.id === attr)) return attr;
  const saved = storedValue(SKIN_KEY);
  if (SKINS.some((item) => item.id === saved)) return saved;
  return DEFAULT_SKIN;
}

function resolveTheme() {
  const attr = document.documentElement.dataset.theme;
  if (THEMES.some((item) => item.id === attr)) return attr;
  const saved = storedValue(THEME_KEY);
  if (THEMES.some((item) => item.id === saved)) return saved;
  return DEFAULT_THEME;
}

export function setAppearance({ skin, theme } = {}, { persist = true } = {}) {
  const current = getAppearance();
  const nextSkin = SKINS.some((item) => item.id === skin) ? skin : current.skin;
  const nextTheme = THEMES.some((item) => item.id === theme) ? theme : current.theme;
  const root = document.documentElement;

  root.dataset.skin = nextSkin;
  root.dataset.theme = nextTheme;

  if (nextSkin === "doodle") ensureFilter();

  if (persist) {
    try {
      localStorage.setItem(SKIN_KEY, nextSkin);
      localStorage.setItem(THEME_KEY, nextTheme);
    } catch {
      /* storage unavailable — the choice still applies for this session */
    }
  }

  syncControl();
  document.dispatchEvent(
    new CustomEvent("docnest:appearancechange", {
      detail: { skin: nextSkin, theme: nextTheme },
    }),
  );
  return { skin: nextSkin, theme: nextTheme };
}

function ensureFilter() {
  if (document.getElementById(DEFS_ID)) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.id = DEFS_ID;
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.innerHTML = `<defs><filter id="${FILTER_ID}" x="-12%" y="-12%" width="124%" height="124%"><feTurbulence type="fractalNoise" baseFrequency="0.022" numOctaves="1" seed="7" result="noise"/><feDisplacementMap in="SourceGraphic" in2="noise" scale="1.6" xChannelSelector="R" yChannelSelector="G"/></filter></defs>`;
  document.body.appendChild(svg);
}

function setOpen(open) {
  if (!triggerBtn || !popoverEl) return;
  triggerBtn.setAttribute("aria-expanded", String(open));
  popoverEl.hidden = !open;
}

function buildControl() {
  const control = document.createElement("span");
  control.className = "appearance-control";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "appearance-trigger";
  trigger.setAttribute("aria-label", "Appearance");
  trigger.setAttribute("aria-haspopup", "true");
  trigger.setAttribute("aria-expanded", "false");
  trigger.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
    </svg>
    <span class="appearance-trigger-label"></span>
    <span class="appearance-trigger-caret" aria-hidden="true"></span>
  `;

  const popover = document.createElement("div");
  popover.className = "appearance-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", "Theme and skin settings");
  popover.hidden = true;

  const themeButtons = THEMES.map(
    (t) => `
      <button type="button" class="appearance-opt" data-set-theme="${t.id}" aria-pressed="false">
        ${t.id === "light"
          ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
          : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'}
        <span>${t.label}</span>
      </button>
    `
  ).join("");

  const skinButtons = SKINS.map(
    (s) => `
      <button type="button" class="appearance-opt" data-set-skin="${s.id}" aria-pressed="false">
        <span class="appearance-swatch" data-skin="${s.id}" aria-hidden="true"></span>
        <span>${s.label}</span>
      </button>
    `
  ).join("");

  popover.innerHTML = `
    <div class="appearance-section">
      <span class="appearance-section-label">Theme</span>
      <div class="appearance-segmented">${themeButtons}</div>
    </div>
    <div class="appearance-section">
      <span class="appearance-section-label">Skin</span>
      <div class="appearance-segmented">${skinButtons}</div>
    </div>
  `;

  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(popover.hidden);
  });

  popover.addEventListener("click", (event) => {
    const themeBtn = event.target.closest("[data-set-theme]");
    if (themeBtn) {
      setAppearance({ theme: themeBtn.dataset.setTheme });
      return;
    }
    const skinBtn = event.target.closest("[data-set-skin]");
    if (skinBtn) {
      setAppearance({ skin: skinBtn.dataset.setSkin });
    }
  });

  document.addEventListener("click", (event) => {
    if (!popover.hidden && !control.contains(event.target)) {
      setOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !popover.hidden) {
      setOpen(false);
      trigger.focus();
    }
  });

  control.append(trigger, popover);
  return control;
}

function syncControl() {
  if (!controlEl) return;
  const { skin, theme } = getAppearance();
  const skinLabel = SKINS.find((s) => s.id === skin)?.label || skin;
  const themeLabel = THEMES.find((t) => t.id === theme)?.label || theme;
  if (triggerLabelEl) triggerLabelEl.textContent = `${skinLabel} · ${themeLabel}`;

  popoverEl?.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.setTheme === theme));
  });
  popoverEl?.querySelectorAll("[data-set-skin]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.setSkin === skin));
  });
}

function watchRoot() {
  if (observer) return;
  observer = new MutationObserver(syncControl);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-skin", "data-theme"],
  });
}

export function initAppearance() {
  if (controlEl) return getAppearance();

  const nav = document.querySelector(".nav-actions");
  if (!nav) return getAppearance();

  const root = document.documentElement;
  const appearance = getAppearance();
  if (root.dataset.skin !== appearance.skin) root.dataset.skin = appearance.skin;
  if (root.dataset.theme !== appearance.theme) root.dataset.theme = appearance.theme;
  if (appearance.skin === "doodle") ensureFilter();

  controlEl = buildControl();
  triggerBtn = controlEl.querySelector(".appearance-trigger");
  triggerLabelEl = controlEl.querySelector(".appearance-trigger-label");
  popoverEl = controlEl.querySelector(".appearance-popover");

  const search = nav.querySelector(".search-wrap");
  const ring = nav.querySelector(".level-ring");
  if (search) search.after(controlEl);
  else if (ring) ring.before(controlEl);
  else nav.appendChild(controlEl);

  syncControl();
  watchRoot();
  return getAppearance();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAppearance);
} else {
  initAppearance();
}
