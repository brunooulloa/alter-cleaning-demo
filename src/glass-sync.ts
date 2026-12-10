/** Opt-in geometry sampling. Native rendering remains the sole owner of publication. */
export const GLASS_SYNC_SETTLE_MS = 250;

export interface GlassHost { readonly isConnected: boolean }
export interface GlassGeometry {
  /** Source identity matters even when a replacement has identical dimensions. */
  readonly source: object | null;
  readonly values: readonly number[];
}
export interface PublicGlassRenderer<Host> {
  add(element: Host): unknown;
  remove(element: Host): void;
  refresh(element?: Host): void;
}
export interface GlassSyncEnvironment<Host> {
  now(): number;
  requestFrame(callback: () => void): number;
  cancelFrame(token: number): void;
  hidden(): boolean;
  /** One read-only batch; absent entries are offscreen or not currently measurable. */
  measure(hosts: readonly Host[]): ReadonlyMap<Host, GlassGeometry>;
  onActivity(callback: () => void): () => void;
  onVisibility(callback: () => void): () => void;
  onPageHide(callback: (persisted: boolean) => void): () => void;
  onPageShow(callback: () => void): () => void;
}
export interface GlassSyncController<Host> extends PublicGlassRenderer<Host> { dispose(): void }

function sameGeometry(previous: GlassGeometry | undefined, next: GlassGeometry): boolean {
  return previous?.source === next.source && previous.values.length === next.values.length
    && previous.values.every((value, index) => value === next.values[index]);
}

/** Environment injection keeps sparse-notification correctness testable without a renderer. */
export function createGlassSyncController<Host extends GlassHost>(
  renderer: PublicGlassRenderer<Host>, environment: GlassSyncEnvironment<Host>,
): GlassSyncController<Host> {
  const hosts = new Set<Host>();
  const signatures = new Map<Host, GlassGeometry>();
  let frame: number | null = null;
  let deadline = 0;
  let generation = 0;
  let disposed = false;
  let suspended = false;
  let listeners: (() => void)[] = [];
  let resumeListener: (() => void) | null = null;

  function stop() {
    generation++;
    if (frame !== null) environment.cancelFrame(frame);
    frame = null;
    deadline = 0;
  }
  function removeListeners() {
    for (const unsubscribe of listeners) unsubscribe();
    listeners = [];
    resumeListener?.();
    resumeListener = null;
  }
  function release() {
    stop();
    removeListeners();
    signatures.clear();
    suspended = false;
  }
  function arm() {
    if (frame !== null || disposed || suspended || environment.hidden() || !hosts.size) return;
    const currentGeneration = generation;
    frame = environment.requestFrame(() => {
      if (currentGeneration !== generation) return;
      frame = null;
      probe();
    });
  }
  function activity() {
    if (disposed || suspended || environment.hidden() || !hosts.size) return;
    deadline = environment.now() + GLASS_SYNC_SETTLE_MS;
    arm();
  }
  function probe() {
    if (disposed || suspended || environment.hidden() || environment.now() >= deadline) { stop(); return; }
    // Prune disconnected application references; normal remove remains the native cleanup owner.
    for (const host of hosts) if (!host.isConnected) { hosts.delete(host); signatures.delete(host); }
    if (!hosts.size) { release(); return; }
    const measured = environment.measure([...hosts]);
    const changed: Host[] = [];
    for (const host of hosts) {
      const geometry = measured.get(host);
      if (!geometry) { signatures.delete(host); continue; }
      if (!sameGeometry(signatures.get(host), geometry)) {
        signatures.set(host, geometry);
        changed.push(host);
      }
    }
    if (changed.length) deadline = environment.now() + GLASS_SYNC_SETTLE_MS;
    // Schedule the following probe before public refresh schedules native work.
    // This is an ordering choice, not a same-frame presentation guarantee.
    if (environment.now() < deadline) arm();
    for (const host of changed) if (host.isConnected) renderer.refresh(host);
  }
  function visibilityChanged() {
    stop();
    signatures.clear();
    // Returning to visible invalidates once and waits for real activity.
  }
  function attachListeners() {
    if (listeners.length || disposed || suspended || !hosts.size) return;
    listeners = [
      environment.onActivity(activity),
      environment.onVisibility(visibilityChanged),
      environment.onPageHide(persisted => {
        if (!persisted) { dispose(); return; }
        stop();
        removeListeners();
        signatures.clear();
        suspended = true;
        // A BFCache page can return without React mounting again.
        resumeListener = environment.onPageShow(() => {
          resumeListener?.(); resumeListener = null;
          if (disposed || !hosts.size) return;
          suspended = false;
          attachListeners();
          // As on visibility return, restore listeners without starting a clock.
        });
      }),
    ];
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    release();
    hosts.clear();
  }
  return {
    add(host) {
      if (disposed) return;
      const result = renderer.add(host);
      if (host.isConnected) {
        hosts.add(host);
        signatures.delete(host);
        attachListeners();
        activity();
      }
      return result;
    },
    remove(host) {
      hosts.delete(host);
      signatures.delete(host);
      if (!hosts.size) release();
      // Unconditional: preserve cleanup before detach, including effect replays.
      renderer.remove(host);
    },
    refresh(host) {
      if (disposed) return;
      if (host) signatures.delete(host); else signatures.clear();
      activity();
      renderer.refresh(host);
    },
    dispose,
  };
}

function sourceSize(source: Element | null, key: 'width' | 'height' | 'videoWidth' | 'videoHeight' | 'naturalWidth' | 'naturalHeight'): number {
  const value = source && key in source ? (source as unknown as Record<string, unknown>)[key] : 0;
  return typeof value === 'number' ? value : 0;
}

/** Reads only. Keep all public refresh calls outside this batch. */
export function measureGlassGeometry(hosts: readonly HTMLElement[]): ReadonlyMap<HTMLElement, GlassGeometry> {
  const result = new Map<HTMLElement, GlassGeometry>();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  const dpr = window.devicePixelRatio;
  const sources = new Map<Element, { bounds: DOMRect; values: number[] }>();
  for (const host of hosts) {
    if (!host.isConnected) continue;
    const bounds = host.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || bounds.right <= left || bounds.bottom <= top
      || bounds.left >= left + width || bounds.top >= top + height) continue;
    const visibility = getComputedStyle(host).visibility;
    if (visibility === 'hidden' || visibility === 'collapse') continue;
    const selector = host.getAttribute('data-glass-source');
    let source: Element | null = null;
    if (selector) {
      try { source = host.ownerDocument.querySelector(selector); } catch { /* Invalid explicit sources retain the normal renderer fallback. */ }
    }
    let sourceGeometry = source ? sources.get(source) : undefined;
    if (source && !sourceGeometry) {
      const sourceBounds = source.getBoundingClientRect();
      const style = getComputedStyle(source);
      sourceGeometry = { bounds: sourceBounds, values: [sourceBounds.left, sourceBounds.top, sourceBounds.width, sourceBounds.height,
        Number.parseFloat(style.width) || 0, Number.parseFloat(style.height) || 0, source.clientWidth, source.clientHeight,
        sourceSize(source, 'width'), sourceSize(source, 'height'), sourceSize(source, 'videoWidth'), sourceSize(source, 'videoHeight'), sourceSize(source, 'naturalWidth'), sourceSize(source, 'naturalHeight')] };
      sources.set(source, sourceGeometry);
    }
    const sourceLeft = sourceGeometry?.bounds.left ?? 0;
    const sourceTop = sourceGeometry?.bounds.top ?? 0;
    result.set(host, { source, values: [
      bounds.left - sourceLeft, bounds.top - sourceTop, bounds.right - sourceLeft, bounds.bottom - sourceTop,
      bounds.width, bounds.height, host.offsetWidth, host.offsetHeight, bounds.left, bounds.top,
      ...(sourceGeometry?.values ?? []), dpr, left, top, width, height,
    ] });
  }
  return result;
}

function browserEnvironment(): GlassSyncEnvironment<HTMLElement> {
  return {
    now: () => performance.now(),
    requestFrame: callback => requestAnimationFrame(callback),
    cancelFrame: token => cancelAnimationFrame(token),
    hidden: () => document.hidden,
    measure: measureGlassGeometry,
    onActivity(callback) {
      const events: [EventTarget, string, boolean][] = [
        [window, 'scroll', true], [window, 'wheel', false], [window, 'touchstart', false],
        [window, 'touchmove', false], [window, 'touchend', false], [window, 'resize', false],
      ];
      if (window.visualViewport) events.push([window.visualViewport, 'resize', false]);
      for (const [target, event, capture] of events) target.addEventListener(event, callback, { passive: true, capture });
      return () => { for (const [target, event, capture] of events) target.removeEventListener(event, callback, capture); };
    },
    onVisibility(callback) {
      document.addEventListener('visibilitychange', callback);
      return () => document.removeEventListener('visibilitychange', callback);
    },
    onPageHide(callback) {
      const listener = (event: PageTransitionEvent) => callback(event.persisted);
      window.addEventListener('pagehide', listener);
      return () => window.removeEventListener('pagehide', listener);
    },
    onPageShow(callback) {
      window.addEventListener('pageshow', callback);
      return () => window.removeEventListener('pageshow', callback);
    },
  };
}

export function glassSyncEnabled(search: string): boolean {
  return new URLSearchParams(search).get('glass') === 'sync';
}

/** Delegate all other public members to their original receiver, including bereit. */
export function createSynchronizedGlass<T extends PublicGlassRenderer<HTMLElement>>(renderer: T): T {
  const controller = createGlassSyncController(renderer, browserEnvironment());
  return new Proxy(renderer, {
    get(target, property) {
      if (property === 'add') return controller.add;
      if (property === 'remove') return controller.remove;
      if (property === 'refresh') return controller.refresh;
      if (property === 'destroy') return (...args: unknown[]) => {
        controller.dispose();
        const destroy = Reflect.get(target, property, target);
        if (typeof destroy === 'function') return Reflect.apply(destroy, target, args);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
