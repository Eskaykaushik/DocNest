/**
 * widget-kit.js
 * Lightweight, scalable plugin registry for interactive markdown/article widgets.
 * Any component registers a declarative plugin ({ name, selector, mount, destroy })
 * and receives an AbortSignal scoped to its root container for leak-free cleanup.
 */

const registry = [];
const activeScopes = new WeakMap();

/**
 * Register a widget plugin once. Subsequent calls with the same name replace the plugin.
 */
export function registerWidget(plugin) {
  if (!plugin || typeof plugin.mount !== "function" || !plugin.name) {
    throw new TypeError("Widget plugin requires a name and mount(ctx) function.");
  }
  const idx = registry.findIndex((item) => item.name === plugin.name);
  if (idx >= 0) {
    registry[idx] = plugin;
  } else {
    registry.push(plugin);
  }
  return plugin;
}

/**
 * Mount all registered widgets matching inside container, aborting any previous
 * mount scope attached to the same container.
 */
export function initWidgets(container = document, context = {}) {
  destroyWidgets(container);

  const controller = new AbortController();
  const cleanups = [];
  activeScopes.set(container, { controller, cleanups });

  for (const plugin of registry) {
    if (plugin.selector && container !== document && !container.querySelector(plugin.selector)) {
      continue;
    }
    const teardown = plugin.mount({
      container,
      signal: controller.signal,
      ...context,
    });
    if (typeof teardown === "function") {
      cleanups.push(teardown);
    }
  }

  return () => destroyWidgets(container);
}

/**
 * Abort event listeners and invoke widget teardowns attached to container.
 */
export function destroyWidgets(container = document) {
  const scope = activeScopes.get(container);
  if (!scope) return;
  scope.controller.abort();
  scope.cleanups.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore teardown errors */
    }
  });
  activeScopes.delete(container);
}

export function registeredWidgets() {
  return registry.map((item) => item.name);
}
