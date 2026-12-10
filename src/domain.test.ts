import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  STORAGE_KEY, DomainError, cartTotal, createDemoStore, createSeedState,
  dateInPeriod, isValidState, parseMoney, parseStoredState,
  type CheckoutInput, type StorageLike,
} from './domain';

const now = () => new Date(2026, 11, 9, 14, 0, 0);
class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  failWrite = false;
  writes = 0;
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (this.failWrite) throw new Error('Quota exceeded');
    this.writes++;
    this.values.set(key, value);
  }
}
function setup() {
  const storage = new MemoryStorage();
  const store = createDemoStore(storage, now);
  return { storage, store };
}
function checkout(overrides: Partial<CheckoutInput> = {}): CheckoutInput {
  return { attemptId: 'test-attempt-1', cart: [{ productId: 'p01', quantity: 2 }, { productId: 'p11', quantity: 1 }],
    paymentMethod: 'cash', receivedCents: 1000000, expectedTotalCents: 640000, ...overrides };
}
function code(expected: string): (error: unknown) => boolean {
  return error => error instanceof DomainError && error.code === expected;
}

test('the seed derives exact totals, stock, low-stock alerts and dates from its 11 transactions', () => {
  const state = createSeedState(now());
  assert.equal(state.products.length, 16);
  assert.equal(state.sales.length, 11);
  assert.equal(state.sales.reduce((sum, sale) => sum + sale.totalCents, 0), 18445000);
  const today = state.sales.filter(sale => dateInPeriod(sale.createdAt, 'today', now()));
  assert.equal(today.length, 4);
  assert.equal(today.reduce((sum, sale) => sum + sale.totalCents, 0), 5555000);
  assert.equal(state.sales.flatMap(sale => sale.items).reduce((sum, item) => sum + item.quantity, 0), 56);
  assert.equal(state.products.reduce((sum, product) => sum + product.stock, 0), 294);
  assert.deepEqual(state.products.filter(product => product.stock <= product.minimumStock).map(product => product.id), ['p14', 'p15', 'p16']);
  assert.ok(isValidState(state));
});

test('an early installation places all four current-day examples before the local current time', () => {
  const early = new Date(2026, 11, 9, 0, 1, 0);
  const today = createSeedState(early).sales.filter(sale => dateInPeriod(sale.createdAt, 'today', early));
  assert.equal(today.length, 4);
  const timestamps = today.map(sale => new Date(sale.createdAt).getTime());
  assert.ok(timestamps.every(timestamp => timestamp <= early.getTime()));
  assert.deepEqual(timestamps, [...timestamps].sort((a, b) => a - b));
  assert.equal(new Set(timestamps).size, 4);
});

test('cash checkout is atomic, generates exact change and stays idempotent across reload', () => {
  const { storage, store } = setup();
  const before = store.getState();
  const sale = store.checkout(checkout());
  const after = store.getState();
  assert.equal(sale.totalCents, 640000);
  assert.equal(sale.changeCents, 360000);
  assert.equal(sale.receiptNumber, 'ALT-000012');
  assert.equal(after.sales.length, 12);
  assert.equal(after.revision, before.revision + 1);
  for (const [id, delta] of [['p01', 2], ['p11', 1]] as const) {
    assert.equal(after.products.find(product => product.id === id)!.stock, before.products.find(product => product.id === id)!.stock - delta);
  }
  const writes = storage.writes;
  assert.equal(store.checkout(checkout()).id, sale.id);
  assert.equal(storage.writes, writes);
  assert.deepEqual(store.getState(), after);
  const reloaded = createDemoStore(storage, () => new Date(2026, 11, 10));
  assert.deepEqual(reloaded.getState(), after);
  assert.equal(reloaded.checkout(checkout()).id, sale.id);
  assert.equal(storage.writes, writes);
});

test('transfer and card sales never store cash fields, and historical prices stay unchanged', () => {
  const { storage, store } = setup();
  const originalSale = store.getState().sales[0];
  for (const paymentMethod of ['transfer', 'card'] as const) {
    const sale = store.checkout(checkout({ attemptId: `attempt-${paymentMethod}`, paymentMethod, receivedCents: 99999999 }));
    assert.equal(sale.receivedCents, null);
    assert.equal(sale.changeCents, null);
  }
  const external = JSON.parse(storage.getItem(STORAGE_KEY)!);
  external.products[0].priceCents += 50000;
  external.revision++;
  storage.setItem(STORAGE_KEY, JSON.stringify(external));
  assert.equal(store.syncFromStorage(), true);
  assert.deepEqual(store.getState().sales[0], originalSale);
});

test('invalid carts, stock, quantities, stale totals and insufficient cash leave the state unchanged', () => {
  const cases: [Partial<CheckoutInput>, string][] = [
    [{ cart: [] }, 'empty_cart'],
    [{ cart: [{ productId: 'p01', quantity: 999 }] }, 'insufficient_stock'],
    [{ cart: [{ productId: 'p01', quantity: 0.5 }] }, 'invalid_quantity'],
    [{ cart: [{ productId: 'p01', quantity: -1 }] }, 'invalid_quantity'],
    [{ cart: [{ productId: 'p01', quantity: 1 }, { productId: 'p01', quantity: 1 }] }, 'invalid_quantity'],
    [{ cart: [{ productId: 'missing', quantity: 1 }] }, 'missing_product'],
    [{ expectedTotalCents: 1 }, 'stale_prices'],
    [{ expectedPrices: { p01: 230000, p11: 180000 } }, 'stale_prices'],
    [{ receivedCents: 639999 }, 'insufficient_cash'],
    [{ receivedCents: Number.NaN }, 'insufficient_cash'],
  ];
  for (const [overrides, expected] of cases) {
    const { storage, store } = setup();
    const before = store.getState();
    const writes = storage.writes;
    assert.throws(() => store.checkout(checkout(overrides)), code(expected));
    assert.equal(store.getState(), before);
    assert.equal(storage.writes, writes);
  }
});

test('failed persistence leaves in-memory state, persisted state and caller cart untouched and allows retry', () => {
  const { storage, store } = setup();
  const before = store.getState();
  const saved = storage.getItem(STORAGE_KEY);
  const input = checkout();
  const cartBefore = structuredClone(input.cart);
  let notifications = 0;
  store.subscribe(() => { notifications++; });
  storage.failWrite = true;
  assert.throws(() => store.checkout(input), code('save_failed'));
  assert.throws(() => store.adjustStock('p01', 20), code('save_failed'));
  assert.throws(() => store.reset(), code('save_failed'));
  assert.equal(store.getState(), before);
  assert.equal(storage.getItem(STORAGE_KEY), saved);
  assert.deepEqual(input.cart, cartBefore);
  assert.equal(notifications, 0);
  storage.failWrite = false;
  store.checkout(input);
  assert.equal(notifications, 1);
  assert.equal(store.getState().sales.length, 12);
});

test('mutations read canonical persisted stock and prices before checkout even without a storage event', () => {
  const { storage, store } = setup();
  const another = createDemoStore(storage, now);
  another.adjustStock('p01', 1);
  assert.throws(() => store.checkout(checkout()), code('insufficient_stock'));
  another.adjustStock('p01', 10);
  const external = JSON.parse(storage.getItem(STORAGE_KEY)!);
  external.products.find((product: { id: string }) => product.id === 'p01').priceCents = 250000;
  external.revision++;
  storage.setItem(STORAGE_KEY, JSON.stringify(external));
  assert.throws(() => store.checkout(checkout()), code('stale_prices'));
  store.syncFromStorage();
  const sale = store.checkout(checkout({ expectedTotalCents: 660000 }));
  assert.equal(sale.totalCents, 660000);
  assert.equal(store.getState().products.find(product => product.id === 'p01')!.stock, 8);
});

test('adding products and replacing stock persist without rewriting historical sales', () => {
  const { storage, store } = setup();
  const originalSales = store.getState().sales;
  const product = store.addProduct({ name: '  Limpiador nuevo  ', category: 'Cocina', presentation: '1 L', priceCents: 125050, stock: 12, minimumStock: 3 });
  assert.equal(product.name, 'Limpiador nuevo');
  store.adjustStock(product.id, 0);
  assert.equal(createDemoStore(storage, now).getState().products.find(item => item.id === product.id)!.stock, 0);
  assert.deepEqual(store.getState().sales, originalSales);
  for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => store.adjustStock(product.id, invalid), code('invalid_stock'));
  }
  assert.throws(() => store.addProduct({ name: ' ', category: 'Cocina', presentation: '1 L', priceCents: 100, stock: 0, minimumStock: 0 }), code('invalid_product'));
  assert.throws(() => store.addProduct({ name: 'Nuevo', category: 'Cocina', presentation: '1 L', priceCents: 0, stock: 0, minimumStock: 0 }), code('invalid_product'));
});

test('reset replaces only the demo key, increases revision and restores coherent examples', () => {
  const { storage, store } = setup();
  storage.setItem('unrelated', 'keep me');
  store.checkout(checkout());
  const revision = store.getState().revision;
  store.reset();
  assert.equal(store.getState().revision, revision + 1);
  assert.equal(store.getState().sales.length, 11);
  assert.equal(store.getState().products.reduce((sum, product) => sum + product.stock, 0), 294);
  assert.equal(storage.getItem('unrelated'), 'keep me');
});

test('currency parsing accepts simple decimal ARS and rejects ambiguous or invalid input', () => {
  for (const [input, expected] of [['6400', 640000], ['6400,50', 640050], ['6400.5', 640050], [' 10,01 ', 1001], ['0', 0]] as const) {
    assert.equal(parseMoney(input), expected);
  }
  for (const input of ['', ' ', '-1', '+1', 'abc', '1.000', '1,000', '1.000,50', '1,000.50', '1.234.56', '1,2345', '.50', '1.', '1e3', '900719925474099100']) {
    assert.equal(parseMoney(input), null, input);
  }
});

test('startup validates corrupted data and exposes an explore-only view if storage is blocked', () => {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, '{broken');
  const repaired = createDemoStore(storage, now);
  assert.match(repaired.initialWarning!, /dañados/);
  assert.equal(repaired.getState().sales.length, 11);
  assert.ok(parseStoredState(storage.getItem(STORAGE_KEY)));
  const broken = structuredClone(repaired.getState());
  broken.sales[0].totalCents += 1;
  assert.equal(isValidState(broken), false);
  const invalidDate = structuredClone(repaired.getState());
  invalidDate.sales[0].createdAt = '2026-12-09';
  assert.equal(isValidState(invalidDate), false);
  assert.equal(parseStoredState(JSON.stringify({ ...repaired.getState(), schemaVersion: 2 })), null);
  storage.values.clear();
  storage.failWrite = true;
  const blocked = createDemoStore(storage, now);
  assert.equal(blocked.canWrite, false);
  assert.equal(blocked.getState().products.length, 16);
  assert.throws(() => blocked.checkout(checkout()), code('storage_unavailable'));
});

test('storage hydration accepts a different valid revision and ignores invalid events', () => {
  const { storage, store } = setup();
  const another = createDemoStore(storage, now);
  another.adjustStock('p01', 2);
  assert.equal(store.syncFromStorage(storage.getItem(STORAGE_KEY)), true);
  assert.equal(store.getState().products.find(product => product.id === 'p01')!.stock, 2);
  assert.equal(cartTotal(store.getState(), checkout().cart), 640000);
  assert.equal(store.syncFromStorage(storage.getItem(STORAGE_KEY)), false);
  const before = store.getState();
  assert.equal(store.syncFromStorage('{invalid'), false);
  assert.equal(store.syncFromStorage(null), false);
  assert.equal(store.getState(), before);
});
