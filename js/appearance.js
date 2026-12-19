/* Appearance control + autonomous Shapeshifter.
   The user picks only Dark or Light mode via a crisp toggle button.
   Meanwhile the Shapeshifter smoothly drifts colors, subtle background tints,
   surface motif opacity, and corner geometry over random short/average/long
   intervals so transitions happen imperceptibly. */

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

const MOODS = [
  { name: "mint",   hue: 152, chroma: 0.125, bgHue: 162, bgChroma: 0.010, glowX: 44, radius: 1.0,  grid: 0.0   },
  { name: "ash",    hue: 215, chroma: 0.016, bgHue: 225, bgChroma: 0.002, glowX: 56, radius: 0.65, grid: 0.025 },
  { name: "cobalt", hue: 254, chroma: 0.120, bgHue: 262, bgChroma: 0.011, glowX: 60, radius: 1.05, grid: 0.0   },
  { name: "rose",   hue: 345, chroma: 0.110, bgHue: 315, bgChroma: 0.008, glowX: 48, radius: 1.25, grid: 0.0   },
  { name: "coral",  hue: 35,  chroma: 0.130, bgHue: 258, bgChroma: 0.009, glowX: 42, radius: 1.0,  grid: 0.0   },
  { name: "moss",   hue: 92,  chroma: 0.105, bgHue: 185, bgChroma: 0.009, glowX: 52, radius: 0.8,  grid: 0.028 },
  { name: "teal",   hue: 188, chroma: 0.112, bgHue: 202, bgChroma: 0.010, glowX: 58, radius: 1.15, grid: 0.018 },
  { name: "plum",   hue: 295, chroma: 0.100, bgHue: 290, bgChroma: 0.009, glowX: 46, radius: 1.35, grid: 0.0   },
];

let toggleBtn = null;
let observer = null;
let shapeshiftStarted = false;
let themeTransitionSeq = 0;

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

export function setAppearance({ skin, theme } = {}, { persist = true, origin = null } = {}) {
  const current = getAppearance();
  const nextSkin = SKINS.some((item) => item.id === skin) ? skin : current.skin;
  const nextTheme = THEMES.some((item) => item.id === theme) ? theme : current.theme;
  const root = document.documentElement;
  const changed = nextSkin !== current.skin || nextTheme !== current.theme;

  const applyChanges = () => {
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
  };

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (changed && origin && !reducedMotion && typeof document.startViewTransition === "function") {
    const seq = ++themeTransitionSeq;
    root.classList.add("is-theme-transitioning");
    const transition = document.startViewTransition(applyChanges);
    transition.ready
      .then(() => {
        if (seq !== themeTransitionSeq) return;
        const vw = Math.max(window.innerWidth, document.documentElement.clientWidth);
        const vh = Math.max(window.innerHeight, document.documentElement.clientHeight);
        const endRadius = Math.hypot(
          Math.max(origin.x, vw - origin.x),
          Math.max(origin.y, vh - origin.y),
        );
        root.animate(
          {
            clipPath: [
              `circle(0px at ${origin.x}px ${origin.y}px)`,
              `circle(${endRadius}px at ${origin.x}px ${origin.y}px)`,
            ],
          },
          {
            duration: 440,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "forwards",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {});
    transition.finished.finally(() => {
      if (seq === themeTransitionSeq) {
        root.classList.remove("is-theme-transitioning");
      }
    });
  } else {
    applyChanges();
  }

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

function buildToggle() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "theme-toggle";
  button.setAttribute("aria-label", "Switch theme");
  button.innerHTML = `
    <svg data-theme-icon="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <g class="sun-path">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </g>
    </svg>
    <svg data-theme-icon="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path class="moon-path" d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  `;

  button.addEventListener("click", (event) => {
    const next = getAppearance().theme === "dark" ? "light" : "dark";
    const rect = button.getBoundingClientRect();
    const origin = {
      x: event.clientX || rect.left + rect.width / 2,
      y: event.clientY || rect.top + rect.height / 2,
    };
    setAppearance({ theme: next }, { origin });
  });

  return button;
}

function syncControl() {
  if (!toggleBtn) return;
  const { theme } = getAppearance();
  const isDark = theme === "dark";
  toggleBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  toggleBtn.setAttribute("aria-pressed", String(isDark));
}

function watchRoot() {
  if (observer) return;
  observer = new MutationObserver(syncControl);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-skin", "data-theme"],
  });
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function shortestAngleDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
}

function pickRandomHoldDelay() {
  const roll = Math.random();
  if (roll < 0.22) return randomBetween(4500, 11000);   // quick unexpected shift
  if (roll < 0.75) return randomBetween(18000, 42000);  // average calm drift
  return randomBetween(60000, 110000);                  // long quiet settle
}

function initShapeshifter() {
  if (shapeshiftStarted) return;
  shapeshiftStarted = true;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced.matches) return;

  const root = document.documentElement;
  let currentIndex = 0; // Always starts on Black + Light Green ("mint")
  const live = { ...MOODS[0] };
  let holdTimer = null;
  let morphRaf = 0;

  const applyVars = (s) => {
    root.style.setProperty("--dn-accent-hue", s.hue.toFixed(2));
    root.style.setProperty("--dn-accent-chroma", s.chroma.toFixed(4));
    root.style.setProperty("--dn-bg-hue", s.bgHue.toFixed(2));
    root.style.setProperty("--dn-bg-chroma", s.bgChroma.toFixed(4));
    root.style.setProperty("--dn-glow-x", `${s.glowX.toFixed(2)}%`);
    root.style.setProperty("--dn-radius-scale", s.radius.toFixed(3));
    root.style.setProperty("--dn-grid-alpha", s.grid.toFixed(4));
  };

  applyVars(live);

  const scheduleNext = (delay = pickRandomHoldDelay()) => {
    clearTimeout(holdTimer);
    if (document.hidden || reduced.matches) return;
    holdTimer = setTimeout(morphToRandomMood, delay);
  };

  const morphToRandomMood = () => {
    if (document.hidden || reduced.matches) return;

    let nextIndex = Math.floor(Math.random() * MOODS.length);
    if (nextIndex === currentIndex) {
      nextIndex = (nextIndex + 1 + Math.floor(Math.random() * (MOODS.length - 1))) % MOODS.length;
    }
    currentIndex = nextIndex;
    const target = MOODS[nextIndex];

    const start = { ...live };
    const dHue = shortestAngleDelta(start.hue, target.hue);
    const dBgHue = shortestAngleDelta(start.bgHue, target.bgHue);
    const duration = randomBetween(2800, 5600);
    const t0 = performance.now();

    cancelAnimationFrame(morphRaf);

    const frame = (now) => {
      if (reduced.matches) return;
      const linear = Math.min(1, (now - t0) / duration);
      // Smooth sine ease-in-out so color changes never show an edge
      const ease = 0.5 - 0.5 * Math.cos(Math.PI * linear);

      live.hue = (start.hue + dHue * ease + 360) % 360;
      live.bgHue = (start.bgHue + dBgHue * ease + 360) % 360;
      live.chroma = start.chroma + (target.chroma - start.chroma) * ease;
      live.bgChroma = start.bgChroma + (target.bgChroma - start.bgChroma) * ease;
      live.glowX = start.glowX + (target.glowX - start.glowX) * ease;
      live.radius = start.radius + (target.radius - start.radius) * ease;
      live.grid = start.grid + (target.grid - start.grid) * ease;

      applyVars(live);

      if (linear < 1) {
        morphRaf = requestAnimationFrame(frame);
      } else {
        Object.assign(live, target);
        applyVars(live);
        scheduleNext();
      }
    };

    morphRaf = requestAnimationFrame(frame);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(holdTimer);
      cancelAnimationFrame(morphRaf);
    } else {
      scheduleNext(randomBetween(3500, 12000));
    }
  });

  scheduleNext(randomBetween(5000, 14000));
}

export function initAppearance() {
  if (toggleBtn) return getAppearance();

  const nav = document.querySelector(".nav-actions");
  if (!nav) return getAppearance();

  const root = document.documentElement;
  const appearance = getAppearance();
  if (root.dataset.skin !== appearance.skin) root.dataset.skin = appearance.skin;
  if (root.dataset.theme !== appearance.theme) root.dataset.theme = appearance.theme;
  if (appearance.skin === "doodle") ensureFilter();

  toggleBtn = buildToggle();

  const search = nav.querySelector(".search-wrap");
  const ring = nav.querySelector(".level-ring");
  if (search) search.after(toggleBtn);
  else if (ring) ring.before(toggleBtn);
  else nav.appendChild(toggleBtn);

  syncControl();
  watchRoot();
  initShapeshifter();
  return getAppearance();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAppearance);
} else {
  initAppearance();
}
