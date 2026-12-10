// Opt-in comparison adapter. Prism and its renderer remain the vendor's originals.
export type GlassContract = {
  bereit: Promise<boolean>;
  add(element: HTMLElement): unknown;
  remove(element: HTMLElement): void;
  refresh(element?: HTMLElement): void;
  destroy?(): void;
};

type Prism = Record<string, unknown> & {
  shadow: boolean; shadowDistance: number; shadowSoftness: number; feather: number; merge: number;
};
type Renderer = {
  resize(width: number, height: number, unit: number): void;
  setBackground(source: HTMLCanvasElement): void;
  render(groups: { shapes: { x: number; y: number; w: number; h: number; r: number; rot: number }[]; params: Prism }[], options: { glassOnly: boolean }): void;
};
type Library = {
  supported(): boolean;
  grafikPruefen(): Promise<boolean>;
  resolvePreset(name: string): Prism | null;
  VPLiquidGlass: new (canvas: HTMLCanvasElement, options: { unit: number; preserveDrawingBuffer: boolean; alpha: boolean }) => Renderer;
};
type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;
type GeometryInput = {
  width: number; height: number; rect: Box; dpr: number; radius: number;
  borderLeft: number; borderTop: number; viewportWidth: number; viewportHeight: number;
  documentBottom: number; scrollTop: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export function directCardGeometry(input: GeometryInput, prism: Pick<Prism, 'shadow' | 'shadowDistance' | 'shadowSoftness' | 'feather' | 'merge'>) {
  const { width, height, rect } = input;
  const materialUnit = clamp(Math.min(width, height) / 120, .45, .9);
  const halo = Math.max(48, Math.ceil(((prism.shadow ? prism.shadowDistance + prism.shadowSoftness : 0) + prism.feather + prism.merge + 4) * materialUnit));
  let scale = Math.min(input.dpr || 1, 1.5);
  let pixelWidth = Math.round((width + 2 * halo) * scale), pixelHeight = Math.round((height + 2 * halo) * scale);
  if (pixelWidth * pixelHeight > 9e6) {
    scale *= Math.sqrt(9e6 / (pixelWidth * pixelHeight));
    pixelWidth = Math.round((width + 2 * halo) * scale); pixelHeight = Math.round((height + 2 * halo) * scale);
  }
  const cropLeft = Math.round(clamp(halo - rect.left, 0, halo) * scale);
  const cropRight = Math.round(clamp(rect.right + halo - input.viewportWidth, 0, halo) * scale);
  const cropBottom = Math.round(clamp(rect.top + input.scrollTop + rect.height + halo - Math.max(input.documentBottom, input.viewportHeight), 0, halo) * scale);
  const presentationWidth = pixelWidth - cropLeft - cropRight, presentationHeight = pixelHeight - cropBottom;
  const transformScale = rect.width / Math.max(1, width) || 1;
  const sampleWidth = (width + 2 * halo) * transformScale, sampleHeight = (height + 2 * halo) * transformScale;
  return { ...input, materialUnit, halo, scale, unit: scale * materialUnit, pixelWidth, pixelHeight,
    cropLeft, presentationWidth, presentationHeight,
    left: -(halo + input.borderLeft) + cropLeft / scale, top: -(halo + input.borderTop),
    sampleLeft: rect.left + rect.width / 2 - sampleWidth / 2, sampleTop: rect.top + rect.height / 2 - sampleHeight / 2,
    sampleWidth, sampleHeight };
}
type Geometry = ReturnType<typeof directCardGeometry>;

/** Bound resource ownership, including the unassigned reusable slots. */
export class DirectSlotPool<T> {
  readonly slots: T[] = [];
  private readonly owners = new Map<object, T>();
  constructor(readonly capacity: number, private readonly create: () => T, private readonly releaseSlot: (slot: T) => void) {}
  acquire(owner: object): T | null {
    const existing = this.owners.get(owner); if (existing) return existing;
    const occupied = new Set(this.owners.values());
    let slot = this.slots.find(candidate => !occupied.has(candidate));
    if (!slot) { if (this.slots.length >= this.capacity) return null; slot = this.create(); this.slots.push(slot); }
    this.owners.set(owner, slot); return slot;
  }
  release(owner: object) { const slot = this.owners.get(owner); if (slot) this.releaseSlot(slot); this.owners.delete(owner); }
  get assigned() { return this.owners.size; }
  dispose(disposeSlot: (slot: T) => void) { this.owners.clear(); for (const slot of this.slots) disposeSlot(slot); this.slots.length = 0; }
}

type Slot = { canvas: HTMLCanvasElement; wrapper: HTMLDivElement; source: HTMLCanvasElement; context: CanvasRenderingContext2D; renderer: Renderer; unit: number; lost: () => void };
type RecordEntry = { host: HTMLElement; signature: string; dirty: boolean; slot: Slot | null };
type DirectStatus = { mode: 'starting' | 'direct' | 'native' | 'css' | 'disposed'; registered: number; allocated: number; assigned: number; peakVisible: number; frames: number; renders: number; pending: boolean; reason?: string };
declare global { interface Window { __alterGlassDirect?: DirectStatus } }

export function createDirectGlass(nativeFactory: () => GlassContract | null): GlassContract {
  const library = window.AgenticLiquidGlass as unknown as Library;
  const records = new Map<HTMLElement, RecordEntry>();
  const painted = new WeakSet<HTMLElement>();
  const status: DirectStatus = { mode: 'starting', registered: 0, allocated: 0, assigned: 0, peakVisible: 0, frames: 0, renders: 0, pending: false };
  window.__alterGlassDirect = status;
  let disposed = false, frame = 0, deadline = 0, generation = 0, native: GlassContract | null = null, fallingBack = false;
  let prism: Prism;
  const passive = { passive: true, capture: true } as const;
  const stats = () => { status.registered = records.size; status.allocated = pool.slots.length; status.assigned = pool.assigned; status.pending = !!frame; };
  const resizeObserver = new ResizeObserver(() => wake());
  const sourceObserver = new ResizeObserver(() => { generation++; wake(); });
  let observedSource: HTMLCanvasElement | null = null;
  const pool = new DirectSlotPool<Slot>(10, () => {
    const canvas = document.createElement('canvas'); canvas.className = 'prism-direct-canvas'; canvas.setAttribute('aria-hidden', 'true');
    canvas.width = 1; canvas.height = 1;
    const wrapper = document.createElement('div'); wrapper.className = 'prism-direct-output'; wrapper.setAttribute('aria-hidden', 'true'); wrapper.append(canvas);
    const source = document.createElement('canvas'), context = source.getContext('2d');
    if (!context) throw new Error('Input canvas unavailable');
    let renderer: Renderer;
    try { renderer = new library.VPLiquidGlass(canvas, { unit: 1, preserveDrawingBuffer: false, alpha: true }); }
    catch (error) { canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); throw error; }
    const lost = () => { if (!disposed && !fallingBack) void fallback('context-lost'); };
    canvas.addEventListener('webglcontextlost', lost);
    return { canvas, wrapper, source, context, renderer, unit: 1, lost };
  }, slot => { slot.wrapper.remove(); slot.wrapper.classList.remove('an', 'retained'); });

  function releaseContexts() {
    pool.dispose(slot => {
      slot.canvas.removeEventListener('webglcontextlost', slot.lost); slot.wrapper.remove();
      slot.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      slot.source.width = slot.source.height = 1;
    });
    for (const entry of records.values()) { entry.slot = null; entry.host.classList.remove('prism-direct-ready'); }
    stats();
  }
  async function fallback(reason: string) {
    if (fallingBack || disposed) return false;
    fallingBack = true; status.reason = reason; stop(); resizeObserver.disconnect(); sourceObserver.disconnect(); releaseContexts();
    native = nativeFactory();
    if (!native) { status.mode = 'css'; return false; }
    const ready = await native.bereit;
    if (disposed) return false;
    status.mode = ready ? 'native' : 'css';
    for (const host of records.keys()) if (host.isConnected) native.add(host);
    native.refresh(); return ready;
  }
  function stop() { if (frame) cancelAnimationFrame(frame); frame = 0; status.pending = false; }
  function wake() {
    if (disposed || fallingBack || document.hidden) return;
    deadline = performance.now() + 250;
    if (status.mode === 'direct' && !frame) { frame = requestAnimationFrame(draw); status.pending = true; }
  }
  function read(entry: RecordEntry, sourceBox: Box, source: HTMLCanvasElement, documentBottom: number) {
    const host = entry.host, rect = host.getBoundingClientRect(), width = host.offsetWidth, height = host.offsetHeight;
    if (!host.isConnected || width < 4 || height < 4 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= document.documentElement.clientWidth || rect.top >= innerHeight) return null;
    const style = getComputedStyle(host);
    if (style.visibility === 'hidden' || style.display === 'none') return null;
    let radius = parseFloat(style.borderTopLeftRadius) || 24;
    if (style.borderTopLeftRadius.includes('%')) radius = radius / 100 * Math.min(width, height);
    radius = Math.min(radius, width / 2, height / 2);
    const geometry = directCardGeometry({ width, height, rect, dpr: devicePixelRatio, radius,
      borderLeft: parseFloat(style.borderLeftWidth) || 0, borderTop: parseFloat(style.borderTopWidth) || 0,
      viewportWidth: document.documentElement.clientWidth, viewportHeight: innerHeight, documentBottom, scrollTop: scrollY }, prism);
    const signature = [rect.left - sourceBox.left, rect.top - sourceBox.top, rect.width, rect.height, width, height, radius,
      geometry.scale, geometry.cropLeft, geometry.presentationWidth, geometry.presentationHeight,
      geometry.borderLeft, geometry.borderTop, sourceBox.width, sourceBox.height, source.width, source.height, generation].join(',');
    return { entry, geometry, signature };
  }
  function paint(entry: RecordEntry, g: Geometry, source: HTMLCanvasElement, sourceBox: Box) {
    const slot = entry.slot || pool.acquire(entry.host);
    if (!slot) throw new Error('visible-capacity');
    const freshAssignment = entry.slot !== slot; entry.slot = slot;
    if (freshAssignment) {
      if (painted.has(entry.host)) slot.wrapper.classList.add('retained');
      entry.host.append(slot.wrapper);
      // Establish the first opacity endpoint before revealing this new material.
      if (!painted.has(entry.host)) void getComputedStyle(slot.wrapper).opacity;
    }
    if (slot.canvas.width !== g.pixelWidth || slot.canvas.height !== g.pixelHeight || slot.unit !== g.unit) {
      slot.renderer.resize(g.pixelWidth, g.pixelHeight, g.unit); slot.unit = g.unit;
      slot.source.width = g.pixelWidth; slot.source.height = g.pixelHeight;
    }
    const ctx = slot.context;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.fillStyle = '#f5f5f5'; ctx.fillRect(0, 0, g.pixelWidth, g.pixelHeight);
    const x = g.pixelWidth / g.sampleWidth, y = g.pixelHeight / g.sampleHeight;
    ctx.save(); ctx.setTransform(x, 0, 0, y, -g.sampleLeft * x, -g.sampleTop * y);
    ctx.beginPath(); ctx.rect(sourceBox.left, sourceBox.top, sourceBox.width, sourceBox.height); ctx.clip();
    ctx.drawImage(source, sourceBox.left, sourceBox.top, sourceBox.width, sourceBox.height); ctx.restore();
    slot.renderer.setBackground(slot.source);
    slot.renderer.render([{ shapes: [{ x: g.pixelWidth / 2, y: g.pixelHeight / 2, w: g.width * g.scale, h: g.height * g.scale, r: g.radius * g.scale, rot: 0 }], params: prism }], { glassOnly: true });
    const wrapperStyle = slot.wrapper.style, canvasStyle = slot.canvas.style;
    wrapperStyle.left = `${g.left}px`; wrapperStyle.top = `${g.top}px`; wrapperStyle.width = `${g.presentationWidth / g.scale}px`; wrapperStyle.height = `${g.presentationHeight / g.scale}px`;
    canvasStyle.left = `${-g.cropLeft / g.scale}px`; canvasStyle.width = `${g.pixelWidth / g.scale}px`; canvasStyle.height = `${g.pixelHeight / g.scale}px`;
    slot.wrapper.classList.add('an'); entry.host.classList.add('prism-direct-ready');
    if (!painted.has(entry.host)) { painted.add(entry.host); entry.host.dispatchEvent(new CustomEvent('liquid-glass:ready', { bubbles: true })); }
    status.renders++;
  }
  function draw(now: number) {
    frame = 0; status.pending = false;
    if (disposed || fallingBack || document.hidden || status.mode !== 'direct') return;
    const source = document.querySelector<HTMLCanvasElement>('#glass-backdrop');
    if (!source || !source.width || !source.height) return;
    if (source !== observedSource) { sourceObserver.disconnect(); sourceObserver.observe(source); observedSource = source; generation++; }
    const sourceBox = source.getBoundingClientRect(), documentBottom = document.body.getBoundingClientRect().bottom + scrollY;
    const visible = [...records.values()].map(entry => read(entry, sourceBox, source, documentBottom)).filter((item): item is NonNullable<typeof item> => !!item);
    status.frames++; status.peakVisible = Math.max(status.peakVisible, visible.length);
    if (visible.length > pool.capacity) { void fallback('visible-capacity'); return; }
    const visibleHosts = new Set(visible.map(item => item.entry.host));
    for (const entry of records.values()) if (entry.slot && !visibleHosts.has(entry.host)) { pool.release(entry.host); entry.slot = null; entry.signature = ''; }
    const changed = visible.filter(item => item.entry.dirty || item.entry.signature !== item.signature || !item.entry.slot);
    if (changed.length) deadline = now + 250;
    // No independent timer or frame-rate cap: one bounded browser-frame coordinator.
    if (now < deadline) { frame = requestAnimationFrame(draw); status.pending = true; }
    try {
      for (const { entry, geometry, signature } of changed) { paint(entry, geometry, source, sourceBox); entry.signature = signature; entry.dirty = false; }
    } catch (error) { void fallback(error instanceof Error ? error.message : 'allocation-failed'); }
    stats();
  }
  const onVisibility = () => { if (document.hidden) stop(); else { generation++; wake(); } };
  const onPageHide = (event: PageTransitionEvent) => { if (!event.persisted) api.destroy(); else stop(); };
  const onPageShow = (event: PageTransitionEvent) => { if (event.persisted && !disposed) api.refresh(); };
  const events = ['scroll', 'wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'resize'] as const;
  for (const event of events) window.addEventListener(event, wake, passive);
  window.visualViewport?.addEventListener('resize', wake, passive);
  window.visualViewport?.addEventListener('scroll', wake, passive);
  document.addEventListener('visibilitychange', onVisibility); window.addEventListener('pagehide', onPageHide); window.addEventListener('pageshow', onPageShow);
  const api: GlassContract & { destroy(): void } = {
    bereit: Promise.resolve(false),
    add(host) {
      if (disposed || records.has(host)) return;
      records.set(host, { host, signature: '', dirty: true, slot: null });
      if (native) native.add(host); else resizeObserver.observe(host);
      stats(); wake();
    },
    remove(host) {
      native?.remove(host); resizeObserver.unobserve(host); pool.release(host); records.delete(host); host.classList.remove('prism-direct-ready');
      if (!records.size) stop(); stats();
    },
    refresh(host) {
      if (native) { native.refresh(host); return; }
      if (host) { const entry = records.get(host); if (entry) entry.dirty = true; }
      else { generation++; for (const entry of records.values()) entry.dirty = true; }
      wake();
    },
    destroy() {
      if (disposed) return; disposed = true; stop();
      for (const event of events) window.removeEventListener(event, wake, true);
      window.visualViewport?.removeEventListener('resize', wake, true); window.visualViewport?.removeEventListener('scroll', wake, true);
      document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', onPageHide); window.removeEventListener('pageshow', onPageShow);
      resizeObserver.disconnect(); sourceObserver.disconnect(); native?.destroy?.(); releaseContexts(); records.clear(); status.mode = 'disposed'; stats();
    },
  };
  api.bereit = (async () => {
    try {
      if (!library.supported() || !await library.grafikPruefen()) return await fallback('unsupported');
      // Match native startup: allow web fonts to settle without delaying indefinitely.
      if (document.fonts?.ready) await Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 1000))]);
      if (disposed) return false;
      const resolved = library.resolvePreset('Prism'); if (!resolved) return await fallback('missing-prism');
      prism = resolved; status.mode = 'direct'; wake(); return true;
    } catch { return await fallback('initialization-failed'); }
  })();
  return api;
}
