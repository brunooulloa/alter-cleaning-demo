export const MOTION = Object.freeze({ contextIn: 220, contextOut: 90, modalIn: 220, modalOut: 140, contentOut: 80, contentIn: 160, resultsOut: 60, resultsIn: 140, feedback: 160, rowIn: 140, rowOut: 90, control: 120, press: 80 });
export type MotionPolicy = 'reduced' | 'fine' | 'coarse';
type Property = 'opacity' | 'transform' | 'backgroundColor';
type Flight = { animation: Animation; target: string; clearAtEnd: boolean; finish: (completed: boolean) => void };
const flights = new Map<HTMLElement, Map<Property, Flight>>();
let reducedQuery: MediaQueryList | null = null;
let fineQuery: MediaQueryList | null = null;
const policyListeners = new Set<() => void>();
let easing: string | null = null;

function queries() {
  reducedQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  fineQuery ??= window.matchMedia('(hover: hover) and (pointer: fine)');
}
export function motionPolicy(): MotionPolicy {
  queries();
  return reducedQuery!.matches ? 'reduced' : fineQuery!.matches ? 'fine' : 'coarse';
}
function changedPolicy() {
  for (const listener of policyListeners) listener();
  if (motionPolicy() === 'reduced') finishAllMotion();
}
export function subscribeMotionPolicy(listener: () => void) {
  queries();
  if (!policyListeners.size) { reducedQuery!.addEventListener('change', changedPolicy); fineQuery!.addEventListener('change', changedPolicy); }
  policyListeners.add(listener);
  return () => {
    policyListeners.delete(listener);
    if (!policyListeners.size) { reducedQuery!.removeEventListener('change', changedPolicy); fineQuery!.removeEventListener('change', changedPolicy); }
  };
}

export function motionEasing(): string {
  if (easing) return easing;
  const weight = window.AgenticLiquidGlass?.EASING?.gewicht;
  if (weight && CSS.supports('animation-timing-function', 'linear(0, 1)')) {
    const samples = Array.from({ length: 41 }, (_, i) => `${(i === 0 ? 0 : i === 40 ? 1 : weight(i / 40)).toFixed(7)} ${i * 2.5}%`);
    easing = `linear(${samples.join(',')})`;
  } else if (!weight) return 'cubic-bezier(.16,1,.3,1)';
  else easing = 'cubic-bezier(.16,1,.3,1)';
  document.documentElement.style.setProperty('--motion-ease', easing);
  return easing;
}

function removeFlight(element: HTMLElement, property: Property, flight: Flight) {
  const owners = flights.get(element);
  if (owners?.get(property) !== flight) return false;
  owners.delete(property);
  if (!owners.size) flights.delete(element);
  return true;
}

export function stopMotion(element: HTMLElement, property?: Property, clear = false) {
  const owners = flights.get(element);
  for (const [key, flight] of [...(owners || [])]) {
    if (property && key !== property) continue;
    const visual = getComputedStyle(element)[key];
    element.style[key] = visual;
    removeFlight(element, key, flight);
    flight.animation.cancel();
    flight.finish(false);
    if (clear) element.style[key] = '';
  }
  if (clear && property) element.style[property] = '';
}

export function animateTo(element: HTMLElement, property: Property, target: string, duration: number, clearAtEnd = false): Promise<boolean> {
  stopMotion(element, property);
  const from = getComputedStyle(element)[property];
  element.style[property] = from;
  if (from === target || !duration || motionPolicy() === 'reduced' || !element.animate) {
    element.style[property] = clearAtEnd ? '' : target;
    return Promise.resolve(true);
  }
  return new Promise(resolve => {
    let resolved = false;
    const animation = element.animate([{ [property]: from }, { [property]: target }], { duration, easing: motionEasing(), fill: 'both' });
    const flight: Flight = { animation, target, clearAtEnd, finish: completed => { if (!resolved) { resolved = true; resolve(completed); } } };
    const owners = flights.get(element) || new Map<Property, Flight>();
    owners.set(property, flight); flights.set(element, owners);
    void animation.finished.then(() => {
      if (!removeFlight(element, property, flight)) return;
      element.style[property] = clearAtEnd ? '' : target;
      animation.cancel();
      flight.finish(true);
    }).catch(() => { if (removeFlight(element, property, flight)) flight.finish(false); });
  });
}

export function finishAllMotion() {
  for (const [element, owners] of [...flights]) for (const [property, flight] of [...owners]) {
    if (!removeFlight(element, property, flight)) continue;
    element.style[property] = flight.clearAtEnd ? '' : flight.target;
    flight.animation.cancel();
    flight.finish(true);
  }
}

export function emphasize(element: HTMLElement | null) {
  if (!element || motionPolicy() === 'reduced') return;
  const running = flights.get(element)?.has('backgroundColor');
  if (!running) element.style.backgroundColor = '#00000012';
  void animateTo(element, 'backgroundColor', 'rgba(0, 0, 0, 0)', MOTION.feedback, true);
}

const refreshHosts = new Set<HTMLElement>();
let refreshFrame = 0;
export function refreshGlassWithin(element: HTMLElement | null) {
  if (!element) return;
  const parent = element.closest<HTMLElement>('[data-glass]');
  if (parent) refreshHosts.add(parent);
  element.querySelectorAll<HTMLElement>('[data-glass]').forEach(host => refreshHosts.add(host));
  if (refreshFrame) return;
  refreshFrame = requestAnimationFrame(() => {
    refreshFrame = 0;
    for (const host of refreshHosts) if (host.isConnected) window.__alterGlassUI?.refresh(host);
    refreshHosts.clear();
  });
}
