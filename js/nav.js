const nav = document.querySelector(".nav-actions");

function initNavMenu() {
  if (!nav || nav.querySelector(".nav-menu")) return;

  const links = [...nav.querySelectorAll("a.nav-link")];
  if (!links.length) return;

  const menu = document.createElement("div");
  menu.className = "nav-menu";
  menu.innerHTML = `
    <button
      type="button"
      class="nav-menu-toggle"
      aria-label="Open navigation"
      aria-expanded="false"
      aria-controls="nav-menu-panel"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </button>
    <div class="nav-menu-panel" id="nav-menu-panel" hidden></div>
  `;

  const toggle = menu.querySelector(".nav-menu-toggle");
  const panel = menu.querySelector(".nav-menu-panel");

  for (const link of links) {
    const item = link.cloneNode(true);
    item.className = "nav-menu-link";
    panel.appendChild(item);
  }

  nav.insertBefore(menu, nav.firstChild);

  function setOpen(open) {
    toggle.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
  }

  const sidebarToggle = document.querySelector(".sidebar-toggle");
  if (sidebarToggle) {
    const contents = document.createElement("button");
    contents.type = "button";
    contents.className = "nav-menu-link nav-menu-contents";
    contents.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <path d="M9 6h11M9 12h11M9 18h11" />
        <circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none" />
        <circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none" />
        <circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none" />
      </svg>
      <span>Tutorial contents</span>
    `;
    contents.addEventListener("click", (event) => {
      event.stopPropagation();
      setOpen(false);
      if (!document.body.classList.contains("sidebar-open")) sidebarToggle.click();
    });
    panel.appendChild(contents);
  }

  function addNestEntry() {
    if (panel.querySelector(".nav-menu-nest")) return true;
    const ring = nav.querySelector(".level-ring");
    if (!ring) return false;

    const nest = document.createElement("button");
    nest.type = "button";
    nest.className = "nav-menu-link nav-menu-nest";
    nest.textContent = "Your nest";
    nest.addEventListener("click", (event) => {
      event.stopPropagation();
      setOpen(false);
      ring.click();
    });
    panel.appendChild(nest);
    return true;
  }

  if (!addNestEntry()) {
    const observer = new MutationObserver(() => {
      if (addNestEntry()) observer.disconnect();
    });
    observer.observe(nav, { childList: true });
  }

  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(panel.hidden);
  });

  panel.addEventListener("click", (event) => {
    if (event.target.closest("a")) setOpen(false);
  });

  document.addEventListener("click", (event) => {
    if (panel.hidden || event.target.closest(".nav-menu")) return;
    setOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });

  const wide = window.matchMedia("(min-width: 561px)");
  wide.addEventListener("change", (event) => {
    if (event.matches) setOpen(false);
  });
}

function initOwlGaze() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let targetX = null;
  let targetY = null;
  let rafId = 0;

  const update = () => {
    rafId = 0;
    const svgs = document.querySelectorAll(".brand-mark svg, .chat-launcher-open, .chat-owl, .hero-owl");
    svgs.forEach((svg) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      let dx = 0;
      let dy = 0;
      if (targetX !== null && targetY !== null) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const vx = targetX - cx;
        const vy = targetY - cy;
        const dist = Math.hypot(vx, vy) || 1;
        const pull = Math.min(1, dist / 240);
        dx = (vx / dist) * 1.1 * pull;
        dy = (vy / dist) * 0.9 * pull;
      }

      const grouped = svg.querySelectorAll(".owl-pupil-l, .owl-pupil-r");
      const pupils = grouped.length
        ? grouped
        : svg.querySelectorAll('circle[stroke="none"]');
      pupils.forEach((node) => {
        node.style.translate = `${dx.toFixed(2)}px ${dy.toFixed(2)}px`;
      });
    });
  };

  const schedule = () => {
    if (!rafId) rafId = requestAnimationFrame(update);
  };

  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType && event.pointerType !== "mouse") return;
      targetX = event.clientX;
      targetY = event.clientY;
      schedule();
    },
    { passive: true },
  );

  document.addEventListener("focusin", (event) => {
    const searchEl = event.target.closest("#search-input, #browse-search-input, #papers-search-input");
    if (!searchEl) return;
    const rect = searchEl.getBoundingClientRect();
    targetX = rect.left + Math.min(rect.width * 0.25, 90);
    targetY = rect.top + rect.height / 2;
    schedule();
  });

  document.addEventListener("mouseleave", () => {
    targetX = null;
    targetY = null;
    schedule();
  });
}

function initNav() {
  initNavMenu();
  initOwlGaze();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initNav);
} else {
  initNav();
}
