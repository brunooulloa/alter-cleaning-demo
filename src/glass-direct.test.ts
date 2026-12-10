import test from 'node:test';
import assert from 'node:assert/strict';
import { directCardGeometry, DirectSlotPool } from './glass-direct';

const optics = { shadow: true, shadowDistance: 35, shadowSoftness: 36, feather: 1.5, merge: 0 };
function input(overrides = {}) {
  return { width: 220, height: 960, rect: { left: 20, top: 20, right: 240, bottom: 980, width: 220, height: 960 },
    dpr: 2, radius: 24, borderLeft: 1, borderTop: 1, viewportWidth: 1425, viewportHeight: 1000, documentBottom: 1800, scrollTop: 0, ...overrides };
}

test('retains native frost density, card unit and edge crop on a sticky panel', () => {
  const g = directCardGeometry(input(), optics);
  assert.equal(g.scale, 1.5); assert.equal(g.materialUnit, .9); assert.equal(g.unit, 1.35);
  assert.equal(g.halo, 69); assert.equal(g.pixelWidth, 537); assert.equal(g.pixelHeight, 1647);
  assert.equal(g.cropLeft, 74); assert.equal(g.presentationWidth, 463);
  assert.equal(g.left, -70 + 74 / 1.5); assert.equal(g.top, -70);
  assert.equal(g.sampleLeft, -49); assert.equal(g.sampleTop, -49);
});

test('clips document-bottom halo and right halo without resizing the optical shape', () => {
  const g = directCardGeometry(input({ rect: { left: 1100, top: 500, right: 1320, bottom: 1460, width: 220, height: 960 },
    viewportWidth: 1330, documentBottom: 1460 }), optics);
  assert.equal(g.cropLeft, 0); assert.equal(g.presentationWidth, g.pixelWidth - 89);
  assert.equal(g.presentationHeight, g.pixelHeight - 104);
  assert.equal(g.height, 960); assert.equal(g.width, 220);
});

test('matches the native optical scale for transformed hosts and short cards', () => {
  const g = directCardGeometry(input({ width: 200, height: 50, rect: { left: 100, top: 100, right: 500, bottom: 200, width: 400, height: 100 }, dpr: 1 }), optics);
  assert.equal(g.materialUnit, .45); assert.equal(g.halo, 48);
  assert.equal(g.sampleWidth, (200 + 96) * 2); assert.equal(g.sampleHeight, (50 + 96) * 2);
  assert.equal(g.sampleLeft, 300 - g.sampleWidth / 2); assert.equal(g.sampleTop, 150 - g.sampleHeight / 2);
});

test('large panels use the existing proportional nine-megapixel guard', () => {
  const g = directCardGeometry(input({ width: 5000, height: 5000 }), optics);
  assert.ok(g.pixelWidth * g.pixelHeight <= 9e6 + 6000);
  assert.ok(g.scale < 1.5); assert.equal(g.pixelWidth, g.pixelHeight);
  assert.equal(g.unit, g.scale * .9);
});

test('pool cannot evict a visible owner, reuses released contexts, and disposes once', () => {
  let allocations = 0; const released: number[] = [], disposed: number[] = [];
  const pool = new DirectSlotPool(2, () => ({ id: ++allocations }), slot => released.push(slot.id));
  const a = {}, b = {}, c = {};
  const first = pool.acquire(a), second = pool.acquire(b);
  assert.equal(pool.acquire(a), first); assert.equal(pool.acquire(c), null); assert.equal(pool.assigned, 2);
  pool.release(a); assert.deepEqual(released, [1]); assert.equal(pool.acquire(c), first); assert.equal(pool.acquire(b), second);
  assert.equal(allocations, 2); pool.release(a); assert.deepEqual(released, [1]);
  pool.dispose(slot => disposed.push(slot.id)); pool.dispose(slot => disposed.push(slot.id));
  assert.deepEqual(disposed, [1, 2]); assert.equal(pool.assigned, 0); assert.equal(pool.slots.length, 0);
});

test('failed context allocation cannot consume a pool slot or leave an owner', () => {
  let attempts = 0; const pool = new DirectSlotPool(1, () => { if (!attempts++) throw new Error('allocation'); return { id: 1 }; }, () => {});
  const owner = {};
  assert.throws(() => pool.acquire(owner), /allocation/); assert.equal(pool.slots.length, 0); assert.equal(pool.assigned, 0);
  assert.equal(pool.acquire(owner)?.id, 1); assert.equal(pool.assigned, 1);
});
