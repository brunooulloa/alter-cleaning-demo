import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createGlassSyncController, glassSyncEnabled, measureGlassGeometry, type GlassGeometry, type GlassSyncEnvironment } from './glass-sync';

type Host = { id: string; isConnected: boolean; visible: boolean; position: number; source: object };
function fixture() {
  let time = 0;
  let hidden = false;
  let serial = 0;
  const frames = new Map<number, () => void>();
  const activity = new Set<() => void>();
  const visibility = new Set<() => void>();
  const pagehide = new Set<(persisted: boolean) => void>();
  const pageshow = new Set<() => void>();
  const log: { kind: string; time: number; host?: string }[] = [];
  const measurements: { time: number; hosts: string[] }[] = [];
  const environment: GlassSyncEnvironment<Host> = {
    now: () => time,
    hidden: () => hidden,
    requestFrame(callback) { const token = ++serial; frames.set(token, callback); log.push({ kind: 'queue', time }); return token; },
    cancelFrame(token) { frames.delete(token); log.push({ kind: 'cancel', time }); },
    measure(hosts) {
      measurements.push({ time, hosts: hosts.map(host => host.id) });
      log.push({ kind: 'measure', time });
      return new Map(hosts.filter(host => host.visible).map(host => [host, { source: host.source, values: [host.position, 100, 50, 1.25] }]));
    },
    onActivity(callback) { activity.add(callback); return () => { activity.delete(callback); }; },
    onVisibility(callback) { visibility.add(callback); return () => { visibility.delete(callback); }; },
    onPageHide(callback) { pagehide.add(callback); return () => { pagehide.delete(callback); }; },
    onPageShow(callback) { pageshow.add(callback); return () => { pageshow.delete(callback); }; },
  };
  const renderer = {
    add(host: Host) { log.push({ kind: 'add', time, host: host.id }); return host.id; },
    remove(host: Host) { log.push({ kind: 'remove', time, host: host.id }); },
    refresh(host?: Host) { log.push({ kind: 'refresh', time, host: host?.id ?? 'all' }); },
  };
  const controller = createGlassSyncController(renderer, environment);
  const host = (id: string): Host => ({ id, isConnected: true, visible: true, position: 0, source: {} });
  const tick = (next: number) => {
    time = next;
    const callbacks = [...frames.values()]; frames.clear();
    for (const callback of callbacks) callback();
  };
  return { controller, host, frames, log, measurements, activity, visibility, pagehide, pageshow, tick,
    notify() { for (const callback of activity) callback(); },
    hidden(value: boolean) { hidden = value; for (const callback of visibility) callback(); },
    hidePage(persisted: boolean) { for (const callback of [...pagehide]) callback(persisted); },
    showPage() { for (const callback of [...pageshow]) callback(); },
  };
}

test('sync mode is selected only by the exact opt-in query', () => {
  for (const query of ['', '?other=sync', '?glass=direct', '?glass=SYNC', '?glass=native']) assert.equal(glassSyncEnabled(query), false);
  assert.equal(glassSyncEnabled('?glass=sync'), true);
  assert.equal(glassSyncEnabled('?another=1&glass=sync'), true);
});

test('sparse-event correctness: one activity event tracks 608 ms of geometry changes, then settles', () => {
  const f = fixture(); const moving = f.host('moving'); const unchanged = f.host('unchanged');
  f.controller.add(moving); f.controller.add(unchanged); f.tick(10); f.tick(270);
  assert.equal(f.frames.size, 0);
  f.log.length = 0; f.measurements.length = 0;
  f.notify(); // The only activity event in the synthetic movement interval.
  for (let elapsed = 16; elapsed <= 608; elapsed += 16) {
    moving.position = elapsed / 1000; // Deliberately smaller than the native rounded-position gate.
    f.tick(270 + elapsed);
    assert.equal(f.frames.size, 1, 'Changing geometry keeps exactly one probe pending');
  }
  const lastChange = 878;
  const invalidations = f.log.filter(entry => entry.kind === 'refresh');
  assert.equal(invalidations.length, 38);
  assert.ok(invalidations.every(entry => entry.host === 'moving'));
  assert.equal(invalidations.at(-1)?.time, lastChange);
  for (let time = lastChange + 16; time < lastChange + 250; time += 16) f.tick(time);
  assert.equal(f.frames.size, 1);
  const readCount = f.measurements.length;
  f.tick(lastChange + 250);
  assert.equal(f.frames.size, 0);
  assert.equal(f.measurements.length, readCount, 'The expiry callback performs no geometry reads');
  f.tick(lastChange + 1000);
  assert.equal(f.log.filter(entry => entry.kind === 'refresh').length, invalidations.length);
  f.controller.dispose();
});

test('all geometry reads precede refresh and the following probe is queued first', () => {
  const f = fixture(); const a = f.host('a'); const b = f.host('b');
  f.controller.add(a); f.controller.add(b);
  for (let index = 0; index < 10; index++) f.notify();
  assert.equal(f.frames.size, 1);
  assert.equal(f.activity.size, 1); assert.equal(f.visibility.size, 1); assert.equal(f.pagehide.size, 1);
  f.log.length = 0; f.tick(16);
  assert.deepEqual(f.log.map(entry => entry.kind), ['measure', 'queue', 'refresh', 'refresh']);
  assert.deepEqual(f.measurements[0].hosts, ['a', 'b']);
  f.controller.dispose();
});

test('explicit source refresh invalidates every signature, while host refresh invalidates only that host', () => {
  const f = fixture(); const a = f.host('a'); const b = f.host('b');
  f.controller.add(a); f.controller.add(b); f.tick(16); f.tick(32);
  f.log.length = 0;
  f.controller.refresh(a); f.tick(48);
  assert.deepEqual(f.log.filter(entry => entry.kind === 'refresh').map(entry => entry.host), ['a', 'a']);
  f.log.length = 0;
  f.controller.refresh(); f.tick(64);
  assert.deepEqual(f.log.filter(entry => entry.kind === 'refresh').map(entry => entry.host), ['all', 'a', 'b']);
  f.log.length = 0;
  b.source = {}; f.tick(80);
  assert.deepEqual(f.log.filter(entry => entry.kind === 'refresh').map(entry => entry.host), ['b'], 'Replacing an equally sized source invalidates its host');
  f.controller.dispose();
});

test('offscreen hosts invalidate on entry and disconnected hosts are excluded from all reads', () => {
  const f = fixture(); const visible = f.host('visible'); const offscreen = f.host('offscreen'); offscreen.visible = false;
  f.controller.add(visible); f.controller.add(offscreen); f.tick(16);
  assert.deepEqual(f.log.filter(entry => entry.kind === 'refresh').map(entry => entry.host), ['visible']);
  offscreen.position = 9; f.tick(32);
  assert.equal(f.log.filter(entry => entry.kind === 'refresh').length, 1);
  offscreen.visible = true; f.tick(48);
  assert.equal(f.log.filter(entry => entry.kind === 'refresh').at(-1)?.host, 'offscreen');
  visible.isConnected = false; f.tick(64);
  assert.deepEqual(f.measurements.at(-1)?.hosts, ['offscreen']);
  offscreen.visible = false; f.tick(80); offscreen.visible = true; f.tick(96);
  assert.equal(f.log.filter(entry => entry.kind === 'refresh' && entry.host === 'offscreen').length, 2);
  f.controller.remove(offscreen);
  assert.equal(f.frames.size, 0); assert.equal(f.activity.size, 0); assert.equal(f.visibility.size, 0); assert.equal(f.pagehide.size, 0);
});

test('hiding cancels work; visibility return waits for activity and invalidates once', () => {
  const f = fixture(); const host = f.host('a'); f.controller.add(host); f.tick(16);
  const reads = f.measurements.length;
  f.hidden(true); assert.equal(f.frames.size, 0);
  f.notify(); f.tick(1000); assert.equal(f.measurements.length, reads); assert.equal(f.frames.size, 0);
  f.hidden(false); assert.equal(f.frames.size, 0);
  f.notify(); f.tick(1016);
  assert.equal(f.log.filter(entry => entry.kind === 'refresh').length, 2);
  f.tick(1032); assert.equal(f.log.filter(entry => entry.kind === 'refresh').length, 2);
  f.controller.dispose();
});

test('StrictMode-style remove/add rejects stale callbacks and keeps one owner', () => {
  const f = fixture(); const host = f.host('a');
  assert.equal(f.controller.add(host), 'a');
  const stale = [...f.frames.values()][0];
  f.controller.remove(host); assert.equal(f.frames.size, 0); assert.equal(f.activity.size, 0);
  f.controller.add(host); assert.equal(f.frames.size, 1); assert.equal(f.activity.size, 1);
  stale(); assert.equal(f.frames.size, 1); assert.equal(f.measurements.length, 0);
  f.tick(16); assert.equal(f.measurements.length, 1);
  f.controller.remove(host); f.controller.remove(host);
  assert.equal(f.log.filter(entry => entry.kind === 'remove').length, 3, 'Native removal stays unconditional');
  assert.equal(f.frames.size, 0); assert.equal(f.activity.size, 0); assert.equal(f.visibility.size, 0); assert.equal(f.pagehide.size, 0);
});

test('pagehide cleans up, BFCache restore waits, and disposal removes even a pending resume listener', () => {
  const f = fixture(); const host = f.host('a'); f.controller.add(host); f.tick(16);
  f.hidePage(true);
  assert.equal(f.frames.size, 0); assert.equal(f.activity.size, 0); assert.equal(f.visibility.size, 0); assert.equal(f.pagehide.size, 0); assert.equal(f.pageshow.size, 1);
  f.showPage(); assert.equal(f.pageshow.size, 0); assert.equal(f.activity.size, 1); assert.equal(f.frames.size, 0);
  f.notify(); f.tick(32); assert.equal(f.log.filter(entry => entry.kind === 'refresh').length, 2);
  f.hidePage(true); f.controller.dispose();
  assert.equal(f.pageshow.size, 0); assert.equal(f.frames.size, 0);
  f.showPage(); f.notify(); f.controller.add(host); f.controller.refresh();
  assert.equal(f.activity.size, 0); assert.equal(f.frames.size, 0);

  const final = fixture(); final.controller.add(final.host('last')); final.hidePage(false);
  assert.equal(final.frames.size, 0); assert.equal(final.activity.size, 0); assert.equal(final.visibility.size, 0); assert.equal(final.pagehide.size, 0); assert.equal(final.pageshow.size, 0);
});

test('browser measurement retains subpixels, source CSS/backing dimensions and DPR, with one source read per batch', () => {
  const originals = ['window', 'document', 'getComputedStyle'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  let sourceReads = 0;
  const source = { width: 1200, height: 800, clientWidth: 600, clientHeight: 400,
    getBoundingClientRect() { sourceReads++; return { left: -1.125, top: -2.25, width: 600.25, height: 400.5 }; } };
  const documentStub = { documentElement: { clientWidth: 1000, clientHeight: 800 }, querySelector: () => source };
  const windowStub = { devicePixelRatio: 1.25, visualViewport: { offsetLeft: 0, offsetTop: 0, width: 1000, height: 800 } };
  const createHost = (left: number) => ({ isConnected: true, ownerDocument: documentStub, offsetWidth: 100, offsetHeight: 50,
    getAttribute: () => '#glass-backdrop', getBoundingClientRect: () => ({ left, top: 20.0625, right: left + 100, bottom: 70.0625, width: 100, height: 50 }) }) as unknown as HTMLElement;
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: windowStub });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: documentStub });
    Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: (element: unknown) => element === source ? { width: '600.25px', height: '400.5px' } : { visibility: 'visible' } });
    const first = createHost(10.125); const second = createHost(200.25); const outside = createHost(-200);
    const measured = measureGlassGeometry([first, second, outside]);
    assert.equal(measured.size, 2); assert.equal(sourceReads, 1);
    const geometry = measured.get(first) as GlassGeometry;
    assert.equal(geometry.source, source); assert.equal(geometry.values[0], 11.25); assert.equal(geometry.values[1], 22.3125);
    assert.ok(geometry.values.includes(600.25)); assert.ok(geometry.values.includes(1200)); assert.ok(geometry.values.includes(1.25));
    source.width = 1201; windowStub.devicePixelRatio = 1.5;
    const changed = measureGlassGeometry([first]).get(first)!;
    assert.ok(changed.values.includes(1201)); assert.ok(changed.values.includes(1.5)); assert.notDeepEqual(changed.values, geometry.values);
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
    }
  }
});
