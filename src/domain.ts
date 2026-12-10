export const STORAGE_KEY = 'alter-cleaning-demo-v1';
export const CATEGORIES = ['Cocina', 'Desinfección', 'Pisos', 'Lavandería', 'Superficies', 'Accesorios'] as const;
export type PaymentMethod = 'cash' | 'transfer' | 'card';
export type Period = 'all' | 'today' | '7d' | '30d';

export interface Product {
  id: string;
  name: string;
  category: string;
  presentation: string;
  priceCents: number;
  stock: number;
  minimumStock: number;
  visual: string;
}
export interface CartLine { productId: string; quantity: number }
export interface SaleItem {
  productId: string;
  name: string;
  presentation: string;
  unitPriceCents: number;
  quantity: number;
}
export interface Sale {
  id: string;
  receiptNumber: string;
  createdAt: string;
  paymentMethod: PaymentMethod;
  items: SaleItem[];
  totalCents: number;
  receivedCents: number | null;
  changeCents: number | null;
}
export interface DemoState {
  schemaVersion: 1;
  revision: number;
  products: Product[];
  sales: Sale[];
}
export interface CheckoutInput {
  attemptId: string;
  cart: CartLine[];
  paymentMethod: PaymentMethod;
  receivedCents?: number | null;
  expectedTotalCents: number;
  expectedPrices?: Record<string, number>;
}
export type NewProduct = Omit<Product, 'id' | 'visual'>;
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export class DomainError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

const moneyFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency', currency: 'ARS', maximumFractionDigits: 2, minimumFractionDigits: 0,
});
export function formatMoney(cents: number): string { return moneyFormatter.format(cents / 100); }

/** A single comma or dot is a decimal separator; grouping separators are intentionally not accepted. */
export function parseMoney(input: string): number | null {
  const value = input.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value)) return null;
  const [whole, decimals = ''] = value.split(/[.,]/);
  const cents = Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}
export function cartUnits(cart: CartLine[]): number {
  return cart.reduce((sum, item) => sum + item.quantity, 0);
}
export function cartTotal(state: DemoState, cart: CartLine[]): number {
  return cart.reduce((sum, item) => sum + (state.products.find(p => p.id === item.productId)?.priceCents ?? 0) * item.quantity, 0);
}
export function dateInPeriod(iso: string, period: Period, now = new Date()): boolean {
  const timestamp = new Date(iso).getTime();
  if (!Number.isFinite(timestamp) || timestamp > now.getTime()) return false;
  if (period === 'all') return true;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (period === '7d' ? 6 : period === '30d' ? 29 : 0));
  return timestamp >= start.getTime();
}

const integer = (value: unknown, minimum = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const validPayment = (value: unknown): value is PaymentMethod => value === 'cash' || value === 'transfer' || value === 'card';

function validProduct(value: unknown): value is Product {
  return object(value) && nonempty(value.id) && nonempty(value.name) && nonempty(value.category)
    && CATEGORIES.some(category => category === value.category) && nonempty(value.presentation)
    && integer(value.priceCents, 1) && integer(value.stock) && integer(value.minimumStock) && nonempty(value.visual);
}
function validSale(value: unknown): value is Sale {
  if (!object(value) || !nonempty(value.id) || !nonempty(value.receiptNumber)
    || !/^ALT-\d{6,}$/.test(value.receiptNumber) || !integer(Number(value.receiptNumber.slice(4)), 1) || !nonempty(value.createdAt)
    || !Number.isFinite(new Date(value.createdAt).getTime()) || new Date(value.createdAt).toISOString() !== value.createdAt || !validPayment(value.paymentMethod)
    || !Array.isArray(value.items) || value.items.length === 0 || !integer(value.totalCents, 1)) return false;
  const ids = new Set<string>();
  let total = 0;
  for (const item of value.items) {
    if (!object(item) || !nonempty(item.productId) || ids.has(item.productId) || !nonempty(item.name)
      || !nonempty(item.presentation) || !integer(item.unitPriceCents, 1) || !integer(item.quantity, 1)) return false;
    ids.add(item.productId);
    total += item.unitPriceCents * item.quantity;
  }
  if (!integer(total, 1) || total !== value.totalCents) return false;
  return value.paymentMethod === 'cash'
    ? integer(value.receivedCents) && value.receivedCents >= total && value.changeCents === value.receivedCents - total
    : value.receivedCents === null && value.changeCents === null;
}
export function isValidState(value: unknown): value is DemoState {
  if (!object(value) || value.schemaVersion !== 1 || !integer(value.revision)
    || !Array.isArray(value.products) || !Array.isArray(value.sales)
    || !value.products.every(validProduct) || !value.sales.every(validSale)) return false;
  const products = value.products as Product[];
  const sales = value.sales as Sale[];
  const productIds = new Set(products.map(product => product.id));
  return productIds.size === products.length && new Set(sales.map(sale => sale.id)).size === sales.length
    && new Set(sales.map(sale => sale.receiptNumber)).size === sales.length
    && sales.every(sale => sale.items.every(item => productIds.has(item.productId)));
}
export function parseStoredState(raw: string | null): DemoState | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isValidState(value) ? value : null;
  } catch { return null; }
}
function checkedState(state: DemoState): DemoState {
  if (!isValidState(state)) throw new DomainError('invalid_state', 'No pudimos validar los datos. Recargá la página antes de continuar.');
  return state;
}
function freezeState(state: DemoState): DemoState {
  for (const product of state.products) Object.freeze(product);
  for (const sale of state.sales) {
    for (const item of sale.items) Object.freeze(item);
    Object.freeze(sale.items);
    Object.freeze(sale);
  }
  Object.freeze(state.products);
  Object.freeze(state.sales);
  return Object.freeze(state);
}
function nextRevision(state: DemoState): number {
  if (!integer(state.revision + 1)) throw new DomainError('invalid_state', 'El historial alcanzó su límite. Restablecé la demo para continuar.');
  return state.revision + 1;
}

export function checkoutTransition(state: DemoState, input: CheckoutInput, now = new Date()): { state: DemoState; sale: Sale } {
  if (!nonempty(input.attemptId)) throw new DomainError('invalid_attempt', 'Reabrí el cobro e intentá de nuevo.');
  const existing = state.sales.find(sale => sale.id === input.attemptId);
  if (existing) return { state, sale: existing };
  if (!Array.isArray(input.cart) || input.cart.length === 0) throw new DomainError('empty_cart', 'Agregá al menos un producto para cobrar.');
  const seen = new Set<string>();
  const items: SaleItem[] = input.cart.map(line => {
    if (!integer(line.quantity, 1) || seen.has(line.productId)) throw new DomainError('invalid_quantity', 'Revisá las cantidades del carrito. Deben ser enteras y mayores que cero.');
    seen.add(line.productId);
    const product = state.products.find(item => item.id === line.productId);
    if (!product) throw new DomainError('missing_product', 'Un producto ya no está disponible. Revisá el carrito.');
    if (line.quantity > product.stock) throw new DomainError('insufficient_stock', `Quedan ${product.stock} unidades de ${product.name}. Ajustá el carrito.`);
    if (input.expectedPrices && input.expectedPrices[product.id] !== product.priceCents) throw new DomainError('stale_prices', 'Los precios se actualizaron. Revisá el nuevo total antes de confirmar.');
    return { productId: product.id, name: product.name, presentation: product.presentation, unitPriceCents: product.priceCents, quantity: line.quantity };
  });
  const totalCents = items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
  if (!integer(totalCents, 1)) throw new DomainError('invalid_total', 'El total no es válido. Revisá las cantidades.');
  if (input.expectedTotalCents !== totalCents) throw new DomainError('stale_prices', 'Los precios se actualizaron. Revisá el nuevo total antes de confirmar.');
  if (!validPayment(input.paymentMethod)) throw new DomainError('invalid_payment', 'Elegí un medio de pago válido.');
  const receivedCents = input.paymentMethod === 'cash' ? input.receivedCents : null;
  if (input.paymentMethod === 'cash' && (!integer(receivedCents) || receivedCents < totalCents)) {
    throw new DomainError('insufficient_cash', 'El monto recibido debe ser válido y cubrir el total.');
  }
  const receiptSequence = state.sales.reduce((max, sale) => Math.max(max, Number(sale.receiptNumber.slice(4))), 0) + 1;
  if (!integer(receiptSequence, 1)) throw new DomainError('invalid_state', 'No pudimos generar el comprobante.');
  const sale: Sale = {
    id: input.attemptId,
    receiptNumber: `ALT-${String(receiptSequence).padStart(6, '0')}`,
    createdAt: now.toISOString(), paymentMethod: input.paymentMethod, items, totalCents,
    receivedCents: receivedCents ?? null,
    changeCents: input.paymentMethod === 'cash' ? (receivedCents as number) - totalCents : null,
  };
  const quantities = new Map(items.map(item => [item.productId, item.quantity]));
  const next = checkedState({ ...state, revision: nextRevision(state),
    products: state.products.map(product => quantities.has(product.id) ? { ...product, stock: product.stock - (quantities.get(product.id) ?? 0) } : product),
    sales: [...state.sales, sale],
  });
  return { state: next, sale };
}

const seedRows: [string, string, string, string, number, number, number, string][] = [
  ['p01', 'Detergente limón', 'Cocina', '750 ml', 2400, 42, 8, 'lime'],
  ['p02', 'Lavandina concentrada', 'Desinfección', '2 L', 1850, 52, 10, 'bleach'],
  ['p03', 'Limpiador de pisos lavanda', 'Pisos', '900 ml', 3200, 31, 6, 'lavender'],
  ['p04', 'Suavizante brisa', 'Lavandería', '900 ml', 4600, 24, 5, 'softener'],
  ['p05', 'Jabón líquido para ropa', 'Lavandería', '3 L', 8900, 20, 5, 'laundry'],
  ['p06', 'Desengrasante profesional', 'Cocina', '1 L', 5200, 14, 4, 'spray'],
  ['p07', 'Limpiavidrios', 'Superficies', '500 ml', 2800, 19, 4, 'glass'],
  ['p08', 'Desinfectante pino', 'Desinfección', '1 L', 3400, 26, 5, 'pine'],
  ['p09', 'Alcohol al 70%', 'Desinfección', '500 ml', 3900, 12, 4, 'alcohol'],
  ['p10', 'Limpiador cremoso', 'Superficies', '500 ml', 3100, 15, 4, 'cream'],
  ['p11', 'Esponja doble uso', 'Accesorios', 'Pack x 3', 1600, 38, 8, 'sponge'],
  ['p12', 'Paños de microfibra', 'Accesorios', 'Pack x 2', 2900, 21, 5, 'cloth'],
  ['p13', 'Bolsas de residuos', 'Accesorios', '60 × 90 · x 10', 2200, 29, 6, 'bags'],
  ['p14', 'Guantes de limpieza', 'Accesorios', 'Par · talle M', 3500, 4, 4, 'gloves'],
  ['p15', 'Limpiador de baño', 'Superficies', '500 ml', 4200, 3, 4, 'bathroom'],
  ['p16', 'Aromatizante textil', 'Superficies', '250 ml', 4800, 0, 3, 'fragrance'],
];
export function createSeedState(now = new Date()): DemoState {
  let state: DemoState = { schemaVersion: 1, revision: 0, sales: [], products: seedRows.map(([id, name, category, presentation, price, stock, minimumStock, visual]) => ({ id, name, category, presentation, priceCents: price * 100, stock, minimumStock, visual })) };
  const sales: [number, number, number, [string, number][], PaymentMethod][] = [
    [-6, 11, 10, [['p01', 2], ['p11', 2]], 'cash'],
    [-5, 10, 45, [['p05', 1], ['p04', 2]], 'transfer'],
    [-4, 14, 20, [['p02', 4], ['p08', 2], ['p12', 1]], 'card'],
    [-3, 12, 15, [['p03', 3], ['p07', 2]], 'cash'],
    [-2, 16, 30, [['p06', 2], ['p10', 2], ['p13', 3]], 'transfer'],
    [-1, 11, 40, [['p05', 2], ['p04', 2], ['p09', 2]], 'card'],
    [-1, 17, 5, [['p01', 3], ['p02', 2], ['p11', 1]], 'cash'],
    [0, 8, 15, [['p01', 2], ['p02', 3], ['p11', 2]], 'cash'],
    [0, 9, 20, [['p05', 1], ['p04', 1]], 'transfer'],
    [0, 10, 35, [['p03', 2], ['p07', 1], ['p12', 1]], 'card'],
    [0, 11, 45, [['p06', 1], ['p08', 2], ['p13', 2]], 'cash'],
  ];
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const lastToday = new Date(now); lastToday.setHours(11, 45, 0, 0);
  sales.forEach(([day, hour, minute, entries, paymentMethod], index) => {
    let date = new Date(now);
    date.setDate(date.getDate() + day);
    date.setHours(hour, minute, 0, 0);
    if (day === 0 && now < lastToday) date = new Date(midnight.getTime() + Math.floor((now.getTime() - midnight.getTime()) * (index - 6) / 5));
    const cart = entries.map(([productId, quantity]) => ({ productId, quantity }));
    const totalCents = cartTotal(state, cart);
    state = checkoutTransition(state, { attemptId: `seed-${index + 1}`, cart, paymentMethod,
      expectedTotalCents: totalCents, receivedCents: paymentMethod === 'cash' ? Math.ceil(totalCents / 100000) * 100000 : null,
    }, date).state;
  });
  return checkedState(state);
}

export class DemoStore {
  private current: DemoState;
  private readonly listeners = new Set<() => void>();
  readonly initialWarning: string | null;
  readonly canWrite: boolean;

  constructor(private readonly storage: StorageLike | null, private readonly now: () => Date = () => new Date()) {
    let initial = createSeedState(now());
    let warning: string | null = null;
    let writable = true;
    try {
      if (!storage) throw new Error('Storage unavailable');
      const raw = storage.getItem(STORAGE_KEY);
      const stored = parseStoredState(raw);
      if (stored) initial = stored;
      else {
        if (raw !== null) warning = 'Los datos guardados estaban dañados. Iniciamos una demo nueva.';
        storage.setItem(STORAGE_KEY, JSON.stringify(initial));
      }
    } catch {
      warning = 'El navegador no permite guardar datos. Podés explorar la demo; habilitá el almacenamiento para registrar cambios.';
      writable = false;
    }
    this.current = freezeState(initial);
    this.initialWarning = warning;
    this.canWrite = writable;
  }
  getState = (): DemoState => this.current;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(state: DemoState): void {
    this.current = freezeState(state);
    for (const listener of this.listeners) listener();
  }
  private latest(): DemoState {
    if (!this.canWrite || !this.storage) throw new DomainError('storage_unavailable', 'El navegador no permite guardar. Habilitá el almacenamiento y recargá la página.');
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (raw === null) return this.current;
      const latest = parseStoredState(raw);
      if (!latest) throw new DomainError('invalid_storage', 'Los datos guardados cambiaron y no son válidos. Recargá la demo antes de continuar.');
      return latest;
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError('storage_unavailable', 'No pudimos leer los datos guardados. Intentá de nuevo.');
    }
  }
  private commit(next: DemoState): void {
    checkedState(next);
    try { this.storage!.setItem(STORAGE_KEY, JSON.stringify(next)); }
    catch { throw new DomainError('save_failed', 'No pudimos guardar los cambios. Tus datos siguen igual; intentá de nuevo.'); }
    this.publish(next);
  }
  checkout(input: CheckoutInput): Sale {
    const latest = this.latest();
    const result = checkoutTransition(latest, input, this.now());
    if (result.state !== latest) this.commit(result.state);
    else if (latest.revision !== this.current.revision) this.publish(latest);
    return result.sale;
  }
  addProduct(input: NewProduct): Product {
    const latest = this.latest();
    const product: Product = { ...input, name: input.name.trim(), category: input.category.trim(), presentation: input.presentation.trim(),
      id: globalThis.crypto?.randomUUID?.() ?? `product-${Date.now()}-${Math.random().toString(36).slice(2)}`, visual: 'bottle',
    };
    if (!validProduct(product)) throw new DomainError('invalid_product', 'Completá los campos, el precio positivo y las cantidades enteras sin valores negativos.');
    this.commit({ ...latest, revision: nextRevision(latest), products: [...latest.products, product] });
    return product;
  }
  adjustStock(productId: string, newStock: number): void {
    const latest = this.latest();
    if (!integer(newStock)) throw new DomainError('invalid_stock', 'El stock debe ser un número entero igual o mayor que cero.');
    if (!latest.products.some(product => product.id === productId)) throw new DomainError('missing_product', 'No encontramos ese producto. Actualizá el inventario.');
    this.commit({ ...latest, revision: nextRevision(latest), products: latest.products.map(product => product.id === productId ? { ...product, stock: newStock } : product) });
  }
  reset(): void {
    const latest = this.latest();
    this.commit({ ...createSeedState(this.now()), revision: nextRevision(latest) });
  }
  syncFromStorage(raw?: string | null): boolean {
    let value = raw;
    if (value === undefined) {
      try { value = this.storage?.getItem(STORAGE_KEY) ?? null; } catch { return false; }
    }
    const next = parseStoredState(value);
    if (!next || next.revision === this.current.revision) return false;
    this.publish(next);
    return true;
  }
}
export function createDemoStore(storage: StorageLike | null, now?: () => Date): DemoStore {
  return new DemoStore(storage, now);
}
