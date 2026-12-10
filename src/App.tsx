import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { LayoutDashboard, ShoppingBag, Package, ReceiptText, Plus, ArrowUpRight, ArrowRight, ChevronRight, Search, X, Minus, Trash2, ShoppingCart, Banknote, CreditCard, Landmark, Check, CheckCircle2, AlertCircle, CircleHelp, RotateCcw, SlidersHorizontal, Printer, CalendarDays, ArrowDownLeft, Leaf, Box, Wallet, CircleDollarSign } from 'lucide-react';
import { CATEGORIES, STORAGE_KEY, formatMoney, parseMoney, cartTotal, cartUnits, dateInPeriod, type DemoState, type Product, type Sale, type CartLine, type PaymentMethod } from './domain';
import { Modal, ProductArt, EmptyState } from './components';
import { store } from './store';
import { GlassSurface, initializeGlass } from './GlassSurface';
import { ContentBoundary, NoticePresence, SelectionIndicator, ValueFeedback, useCartMotion } from './motion-components';
import { finishAllMotion } from './motion';

type Page = 'overview' | 'register' | 'inventory' | 'sales';
type Period = 'all' | 'today' | '7d' | '30d';
type ActiveModal = { type: 'checkout' } | { type: 'receipt'; sale: Sale } | { type: 'add' } | { type: 'stock'; product: Product } | { type: 'empty' } | { type: 'reset' } | null;
const pageNames: Record<Page, string> = { overview: 'Resumen', register: 'Caja', inventory: 'Inventario', sales: 'Ventas' };
const paymentNames: Record<PaymentMethod, string> = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta' };
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' });
const time = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
const searchMatch = (value: string, query: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
const money = formatMoney;

function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    let disposed = false, lastWidth = 0, lastHeight = 0;
    const refreshGlass = () => initializeGlass()?.refresh();
    const refreshReady = () => { const ui = initializeGlass(); if (ui) void ui.bereit.then(() => { if (!disposed) ui.refresh(); }); };
    function draw() {
      const canvas = ref.current; if (!canvas) return;
      const bounds = canvas.getBoundingClientRect();
      const width = Math.round(bounds.width), height = Math.round(bounds.height);
      if (width <= 0 || height <= 0 || (width === lastWidth && height === lastHeight)) return;
      lastWidth = width; lastHeight = height;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      const artHeight = Math.max(844, width * 1000 / 1440);
      ctx.fillStyle = '#f6f6f6'; ctx.fillRect(0, 0, width, height);
      const gradient = ctx.createRadialGradient(width * .65, 0, 0, width * .65, 0, width * .76);
      gradient.addColorStop(0, '#ececec'); gradient.addColorStop(.52, '#f6f6f6'); gradient.addColorStop(1, '#f4f4f4');
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = width * .11;
      ctx.beginPath(); ctx.ellipse(width * .9, artHeight * .05, width * .50, artHeight * .53, -.5, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffffff80'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(width * .9, artHeight * .05, width * .57, artHeight * .64, -.5, 0, Math.PI * 2); ctx.stroke();
      refreshGlass();
    }
    draw(); refreshReady();
    const observer = new ResizeObserver(draw); if (ref.current) observer.observe(ref.current);
    window.addEventListener('resize', draw); window.addEventListener('load', refreshReady);
    return () => { disposed = true; observer.disconnect(); window.removeEventListener('resize', draw); window.removeEventListener('load', refreshReady); };
  }, []);
  return <canvas ref={ref} id="glass-backdrop" data-glass-static="true" aria-hidden="true"/>;
}

export default function App() {
  const [state, setState] = useState<DemoState>(store.getState());
  const [page, setPage] = useState<Page>('overview');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [modal, setModal] = useState<ActiveModal>(null);
  const dismissModal = () => setModal(null);
  const [requestedPage, setRequestedPage] = useState<Page>('overview');
  const navRef = useRef<HTMLElement>(null);
  const pageFocus = useRef<HTMLElement | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(store.initialWarning ? { text: store.initialWarning, error: true } : null);
  const [inventoryLow, setInventoryLow] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const modalRef = useRef(modal); modalRef.current = modal;
  useEffect(() => store.subscribe(() => setState(store.getState())), []);
  useEffect(() => {
    const listener = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      if (store.syncFromStorage(event.newValue)) {
        if (modalRef.current?.type === 'checkout') setModal(null);
        setNotice({ text: 'Los datos se actualizaron desde otra pestaña. Revisá el carrito antes de cobrar.', error: false });
      }
    };
    window.addEventListener('storage', listener); return () => window.removeEventListener('storage', listener);
  }, []);
  useEffect(() => { if (!notice || notice.error) return; const timer = window.setTimeout(() => setNotice(null), 6000); return () => window.clearTimeout(timer); }, [notice]);
  const notify = (text: string, error = false) => setNotice({ text, error });
  const navigate = (next: Page) => { pageFocus.current = document.activeElement as HTMLElement | null; setRequestedPage(next); };
  const updateCart = (productId: string, change: number) => setCart(current => {
    const product = store.getState().products.find(p => p.id === productId);
    const line = current.find(item => item.productId === productId);
    const quantity = (line?.quantity || 0) + change;
    if (change > 0 && (!product || quantity > product.stock)) return current;
    if (quantity <= 0) return current.filter(item => item.productId !== productId);
    return line ? current.map(item => item.productId === productId ? { ...item, quantity } : item) : [...current, { productId, quantity }];
  });
  const low = state.products.filter(p => p.stock <= p.minimumStock);
  const invalidCart = cart.some(line => !state.products.some(p => p.id === line.productId && p.stock >= line.quantity));
  const nav = [{ page: 'overview' as Page, Icon: LayoutDashboard }, { page: 'register' as Page, Icon: ShoppingBag }, { page: 'inventory' as Page, Icon: Package }, { page: 'sales' as Page, Icon: ReceiptText }];
  return <>
    <Backdrop/>
    <div className="app-shell">
      <GlassSurface as="aside" className="sidebar glass">
        <button className="brand" onClick={() => navigate('overview')} aria-label="ALTER Cleaning, ir al resumen"><img src={`${import.meta.env.BASE_URL}logo.jpg`} alt="ALTER Cleaning"/></button>
        <div className="workspace-label">MI NEGOCIO</div>
        <nav aria-label="Navegación principal" ref={navRef}><SelectionIndicator selected={page} container={navRef}/>{nav.map(({ page: item, Icon }) => <button key={item} data-page={item} className={`nav-item ${page === item ? 'active' : ''}`} onClick={() => navigate(item)} aria-label={pageNames[item]} aria-current={page === item ? 'page' : undefined}><Icon size={19}/><span>{pageNames[item]}</span>{item === 'inventory' && low.length > 0 && <span className="nav-count">{low.length}</span>}{item === 'register' && cart.length > 0 && <ValueFeedback className="nav-count" value={cartUnits(cart)}>{cartUnits(cart)}</ValueFeedback>}</button>)}</nav>
        <div className="sidebar-bottom"><div className="help-note"><span className="help-icon"><Leaf size={21}/></span><h3>Más simple, cada día.</h3><p>Tu caja y tus productos,<br/>siempre en el mismo lugar.</p><button onClick={() => { navigate('register'); notify('Elegí los productos, revisá tu carrito y tocá Cobrar para registrar una venta.'); }}>Empezá una venta <ArrowUpRight size={15}/></button></div><div className="demo-label"><span/> Espacio de demostración</div><button className="reset-button" onClick={() => setModal({ type: 'reset' })}><RotateCcw size={14}/>Restablecer demo</button></div>
      </GlassSurface>
      <main>
        <header className="topbar"><div className="breadcrumb">Tu negocio <ChevronRight size={14}/><strong>{pageNames[page]}</strong></div><div className="topbar-right"><span className="today"><CalendarDays size={15}/>{new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}</span><span className="mobile-demo-label">Espacio de demostración</span><button className="mobile-reset icon-button" aria-label="Restablecer demo" onClick={() => setModal({ type: 'reset' })}><RotateCcw size={14}/></button><span className="topbar-divider"/><div className="profile"><span className="avatar">AC</span><div><strong>ALTER Cleaning</strong><span>Administración</span></div></div></div></header>
        <NoticePresence visible={!!notice}>{notice && <div className={`notice ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <AlertCircle size={18}/> : <CheckCircle2 size={18}/>}<span>{notice.text}</span><button className="icon-button" onClick={() => setNotice(null)} aria-label="Cerrar aviso"><X size={16}/></button></div>}</NoticePresence>
        {!store.canWrite && <div className="notice error" role="alert"><AlertCircle size={18}/>Este navegador no permite guardar. Habilitá el almacenamiento y recargá para registrar cambios.</div>}
        <ContentBoundary target={requestedPage} kind="context" className="page-content" key={resetKey} onCommit={value => { setPage(value as Page); window.scrollTo({ top: 0, behavior: 'instant' }); }} onSettled={() => { const active = document.activeElement as HTMLElement | null; const stranded = !active || active === document.body || !active.isConnected || !!active.closest('[inert]'); if (pageFocus.current && !pageFocus.current.isConnected && stranded && !document.querySelector('[role=dialog]')) document.querySelector<HTMLElement>('.page-content h1')?.focus({ preventScroll: true }); }}>
          {shownPage => <>
          {shownPage === 'overview' && <Dashboard state={state} onNew={() => navigate('register')} onLow={() => { setInventoryLow(true); navigate('inventory'); }} onReceipt={sale => setModal({ type: 'receipt', sale })} onSales={() => navigate('sales')}/>}
          {shownPage === 'register' && <Register state={state} cart={cart} updateCart={updateCart} remove={id => setCart(current => current.filter(item => item.productId !== id))} onEmpty={() => setModal({ type: 'empty' })} onCheckout={() => setModal({ type: 'checkout' })} invalidCart={invalidCart}/>}
          {shownPage === 'inventory' && <Inventory state={state} lowOnly={inventoryLow} setLowOnly={setInventoryLow} onAdd={() => setModal({ type: 'add' })} onAdjust={product => setModal({ type: 'stock', product })}/>}
          {shownPage === 'sales' && <Sales state={state} onReceipt={sale => setModal({ type: 'receipt', sale })}/>}
          </>}
        </ContentBoundary>
        <footer><span><span className="connection-dot"/>Los datos se guardan en este navegador</span><span>Hecho para que todo fluya.</span></footer>
      </main>
    </div>
    <Modal onClose={dismissModal} request={modal ? {
      key: modal.type + (modal.type === 'receipt' ? modal.sale.id : modal.type === 'stock' ? modal.product.id : ''),
      title: modal.type === 'checkout' ? 'Un último paso.' : modal.type === 'receipt' ? 'Todo listo.' : modal.type === 'add' ? 'Un nuevo producto.' : modal.type === 'stock' ? 'Ajustar stock.' : modal.type === 'reset' ? '¿Empezamos de nuevo?' : '¿Vaciar el carrito?',
      subtitle: modal.type === 'checkout' ? 'Revisá el pago y registrá tu venta.' : modal.type === 'receipt' ? 'Tu venta quedó registrada.' : modal.type === 'add' ? 'Completá los datos para sumarlo al inventario.' : modal.type === 'stock' ? 'Un conteo al día hace todo más simple.' : undefined,
      receipt: modal.type === 'receipt',
      content: <>
    {modal?.type === 'checkout' && <Checkout state={state} cart={cart} onClose={dismissModal} onComplete={sale => { setCart([]); setModal({ type: 'receipt', sale }); notify('Venta registrada. El stock ya está actualizado.'); }}/>}
    {modal?.type === 'receipt' && <Receipt sale={modal.sale} onClose={dismissModal}/>}
    {modal?.type === 'add' && <AddProduct onClose={dismissModal} onComplete={() => { dismissModal(); notify('Producto agregado al inventario.'); }}/>}
    {modal?.type === 'stock' && <AdjustStock product={state.products.find(p => p.id === modal.product.id) || modal.product} onClose={dismissModal} onComplete={() => { dismissModal(); notify('Stock actualizado. Revisá las cantidades si tenés productos en el carrito.'); }}/>}
    {(modal?.type === 'empty' || modal?.type === 'reset') && <Confirm kind={modal.type} onClose={dismissModal} onConfirm={() => {
      if (modal.type === 'empty') { setCart([]); dismissModal(); return; }
      try { store.reset(); setCart([]); setInventoryLow(false); setResetKey(n => n + 1); navigate('overview'); dismissModal(); notify('La demo está lista para empezar de nuevo.'); } catch (error) { notify(error instanceof Error ? error.message : 'No se pudieron guardar los cambios.', true); }
    }}/>}
      </>,
    } : null}/>
  </>;
}

function PageHeading({ eyebrow, title, description, children }: { eyebrow?: string; title: string; description: string; children?: ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1 tabIndex={-1}>{title}</h1><p>{description}</p></div><div className="heading-actions">{children}</div></div>;
}

function Dashboard({ state, onNew, onLow, onReceipt, onSales }: { state: DemoState; onNew: () => void; onLow: () => void; onReceipt: (sale: Sale) => void; onSales: () => void }) {
  const [period, setPeriod] = useState<Period>('today');
  const sales = state.sales.filter(s => dateInPeriod(s.createdAt, period));
  const total = sales.reduce((sum, sale) => sum + sale.totalCents, 0);
  const stock = state.products.reduce((sum, product) => sum + product.stock, 0);
  const low = state.products.filter(p => p.stock <= p.minimumStock);
  const recent = [...state.sales].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  const counts = new Map<string, { name: string; presentation: string; count: number; visual: string }>();
  sales.forEach(s => s.items.forEach(item => { const old = counts.get(item.productId); counts.set(item.productId, { name: item.name, presentation: item.presentation, count: (old?.count || 0) + item.quantity, visual: state.products.find(p => p.id === item.productId)?.visual || item.productId }); }));
  const top = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  return <div className="dashboard-view">
    <PageHeading eyebrow="UN BUEN DÍA PARA TU NEGOCIO" title="Todo en orden." description="Una mirada a lo que pasa en ALTER Cleaning."><button className="button primary" onClick={onNew}><Plus size={18}/>Nueva venta</button></PageHeading>
    <div className="overview-toolbar"><h2>Así va tu negocio <span className="live-dot"/></h2><PeriodTabs value={period} onChange={setPeriod}/></div>
    <div className="stats-grid">
      <Stat label="Facturación" value={money(total)} note={period === 'today' ? 'Ingresos de hoy' : 'Ingresos del período'} Icon={CircleDollarSign} accent/>
      <Stat label="Ventas realizadas" value={String(sales.length).padStart(2, '0')} note={period === 'today' ? 'Operaciones de hoy' : 'Operaciones del período'} Icon={ShoppingBag}/>
      <Stat label="Unidades en stock" value={stock.toLocaleString('es-AR')} note={`${state.products.length} productos · stock actual`} Icon={Package}/>
      <Stat label="Stock bajo" value={String(low.length).padStart(2, '0')} note="Productos para reponer · actual" Icon={AlertCircle} warning onClick={onLow}/>
    </div>
    <div className="dashboard-mid"><GlassSurface as="section" className="panel chart-panel"><div className="section-heading"><div><h2>Facturación de los últimos 7 días</h2><p>Cada venta suma.</p></div><span className="legend"><span/>Facturación</span></div><RevenueChart sales={state.sales}/></GlassSurface>
      <GlassSurface as="section" className="panel stock-panel"><div className="section-heading"><div className="section-title-icon"><span className="icon-tile amber"><Package size={19}/></span><h2>Para reponer</h2></div><span className="badge amber-badge">{low.length} productos</span></div><p className="panel-caption">Un pequeño repaso a tu inventario.</p>{low.length ? <div className="stock-list">{low.slice(0, 3).map(p => <button key={p.id} className="stock-row" onClick={onLow}><span className="mini-product"><ProductArt variant={p.visual} small/></span><span className="stock-product"><strong>{p.name}</strong><span>{p.presentation}</span></span><span className={`stock-value ${!p.stock ? 'empty' : ''}`}>{p.stock}<small>unid.</small></span></button>)}</div> : <div className="all-good"><CheckCircle2 size={30}/><p>Todo en su lugar.<br/>Tu stock está al día.</p></div>}<button className="text-button stock-link" onClick={onLow}>Revisar inventario <ArrowRight size={16}/></button></GlassSurface></div>
    <div className="dashboard-bottom"><GlassSurface as="section" className="panel recent-panel"><div className="section-heading"><div><h2>Últimas ventas</h2><p>El movimiento más reciente.</p></div><button className="text-button" onClick={onSales}>Ver todas <ArrowUpRight size={16}/></button></div>{recent.length ? <div className="recent-table"><div className="recent-table-head"><span>COMPROBANTE</span><span>MEDIO DE PAGO</span><span>TOTAL</span><span/></div>{recent.map(sale => <button className="recent-row" key={sale.id} onClick={() => onReceipt(sale)}><span className="receipt-cell"><span className="receipt-icon"><ArrowDownLeft size={17}/></span><span><strong>{sale.receiptNumber}</strong><small>{shortDate(sale.createdAt)} · {time(sale.createdAt)}</small></span></span><span><PaymentBadge method={sale.paymentMethod}/></span><strong className="tabular">{money(sale.totalCents)}</strong><ChevronRight size={16}/></button>)}</div> : <EmptyState title="Tu primera venta, a un paso" description="Las operaciones que registres aparecerán acá."/>}</GlassSurface>
      <GlassSurface as="section" className="panel top-products"><div className="section-heading"><div><h2>Los más elegidos</h2><p>Productos vendidos en el período.</p></div><span className="icon-tile green"><Leaf size={18}/></span></div>{top.length ? <div className="top-list">{top.map((p, i) => <div className="top-row" key={p.name}><span className="rank">0{i + 1}</span><span className="top-product-info"><strong>{p.name}</strong><span>{p.presentation}</span><span className="progress-track"><span style={{ width: `${p.count / top[0].count * 100}%` }}/></span></span><span className="top-count">{p.count}<small>unid.</small></span></div>)}</div> : <EmptyState title="Todavía sin favoritos" description="Registrá una venta para ver tus productos más elegidos."/>}</GlassSurface></div>
  </div>;
}

function Stat({ label, value, note, Icon, accent = false, warning = false, onClick }: { label: string; value: string; note: string; Icon: typeof Package; accent?: boolean; warning?: boolean; onClick?: () => void }) {
  const content = <><div className="stat-label"><span>{label}</span><span className={`icon-tile ${warning ? 'amber' : 'green'}`}><Icon size={18}/></span></div><strong className="stat-value"><ValueFeedback value={value}>{value}</ValueFeedback></strong><span className="stat-note">{warning && <span className="warning-dot"/>}{note}{onClick && <ArrowUpRight size={13}/>}</span></>;
  return <GlassSurface as={onClick ? 'button' : 'div'} className={`stat-card ${accent ? 'accent-stat' : ''} ${warning ? 'warning-stat' : ''}`} onClick={onClick}>{content}</GlassSurface>;
}

function PeriodTabs({ value, onChange, all = false }: { value: Period; onChange: (value: Period) => void; all?: boolean }) {
  const options: [Period, string][] = [...(all ? [['all', 'Todas'] as [Period, string]] : []), ['today', 'Hoy'], ['7d', 'Últimos 7 días'], ['30d', 'Últimos 30 días']];
  return <div className="period-tabs" aria-label="Período">{options.map(([key, label]) => <button key={key} onClick={() => onChange(key)} className={value === key ? 'selected' : ''} aria-pressed={value === key}>{label}</button>)}</div>;
}

function RevenueChart({ sales }: { sales: Sale[] }) {
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => { const date = new Date(now); date.setDate(date.getDate() - 6 + i); date.setHours(0, 0, 0, 0); const next = new Date(date); next.setDate(next.getDate() + 1); return { date, total: sales.filter(s => new Date(s.createdAt) >= date && new Date(s.createdAt) < next && new Date(s.createdAt) <= now).reduce((sum, sale) => sum + sale.totalCents, 0) }; });
  if (!days.some(d => d.total)) return <EmptyState title="Una semana por empezar" description="Tu facturación aparecerá a medida que registres ventas."/>;
  const max = Math.max(...days.map(d => d.total), 1000000) * 1.15;
  const points = days.map((d, i) => ({ x: 58 + i * 91, y: 190 - d.total / max * 148 }));
  const path = points.map((p, i) => i === 0 ? `M ${p.x},${p.y}` : `C ${points[i - 1].x + 40},${points[i - 1].y} ${p.x - 40},${p.y} ${p.x},${p.y}`).join(' ');
  return <div className="revenue-chart"><svg viewBox="0 0 640 235" role="img" aria-label={days.map(d => `${shortDate(d.date.toISOString())}: ${money(d.total)}`).join('; ')}><defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#9f9f9f" stopOpacity=".22"/><stop offset="1" stopColor="#9f9f9f" stopOpacity=".015"/></linearGradient></defs>{[0, 1, 2, 3].map(i => <g key={i}><line x1="58" x2="604" y1={42 + i * 49.3} y2={42 + i * 49.3} stroke="#e6e6e6" strokeDasharray="3 5"/><text x="0" y={46 + i * 49.3} className="chart-y">${Math.round(max / 100 / 1000 * (1 - i / 3))} mil</text></g>)}<path d={`${path} L604,190 L58,190 Z`} fill="url(#chart-fill)"/><path d={path} fill="none" stroke="#7f7f7f" strokeWidth="3" strokeLinecap="round"/>{points.map((point, i) => <g key={i}><circle cx={point.x} cy={point.y} r={i === 6 ? 5 : 3.5} fill="#ffffff" stroke="#7f7f7f" strokeWidth="2"/><text x={point.x} y="222" textAnchor="middle" className={`chart-x ${i === 6 ? 'current' : ''}`}>{i === 6 ? 'Hoy' : days[i].date.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}</text><title>{money(days[i].total)}</title></g>)}</svg></div>;
}

function PaymentBadge({ method }: { method: PaymentMethod }) { const Icon = method === 'cash' ? Banknote : method === 'transfer' ? Landmark : CreditCard; return <span className={`payment-badge ${method}`}><Icon size={13}/>{paymentNames[method]}</span>; }
function SearchInput({ value, onChange, placeholder = 'Buscar productos...' }: { value: string; onChange: (value: string) => void; placeholder?: string }) { return <div className="search-input"><Search size={18}/><input aria-label={placeholder} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}/>{value && <button aria-label="Limpiar búsqueda" className="icon-button" onClick={() => onChange('')}><X size={15}/></button>}</div>; }
function CategorySelect({ value, onChange }: { value: string; onChange: (value: string) => void }) { return <label className="select-label"><SlidersHorizontal size={16}/><select aria-label="Categoría" value={value} onChange={e => onChange(e.target.value)}><option value="">Todas las categorías</option>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label>; }

function Register({ state, cart, updateCart, remove, onEmpty, onCheckout, invalidCart }: { state: DemoState; cart: CartLine[]; updateCart: (id: string, change: number) => void; remove: (id: string) => void; onEmpty: () => void; onCheckout: () => void; invalidCart: boolean }) {
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('');
  const matches = (search: string, group: string) => state.products.filter(p => searchMatch(p.name + ' ' + p.presentation, search) && (!group || p.category === group));
  const products = matches(query, category);
  const units = cartUnits(cart), total = cartTotal(state, cart);
  const cartMotion = useCartMotion(cart.map(line => line.productId + ':' + line.quantity).join('|'));
  const change = (id: string, quantity: number) => { cartMotion.capture(); updateCart(id, quantity); };
  return <>
    <PageHeading eyebrow="CADA VENTA CUENTA" title="Abrimos la caja." description="Elegí los productos. Del resto, nos ocupamos acá."><span className="status-pill"><span/>Caja lista</span></PageHeading>
    <div className="register-layout"><section className="catalog">
      <div className="catalog-toolbar"><SearchInput value={query} onChange={setQuery}/><CategorySelect value={category} onChange={setCategory}/></div>
      <div className="results-label"><span>{products.length} productos disponibles</span><span>Precios por unidad · ARS</span></div>
      <ContentBoundary target={JSON.stringify([query, category])}>{filter => {
        const [search, group] = JSON.parse(filter) as [string, string];
        const visible = matches(search, group);
        return visible.length ? <div className="product-grid">{visible.map(p => {
          const quantity = cart.find(c => c.productId === p.id)?.quantity || 0, available = Math.max(0, p.stock - quantity);
          return <GlassSurface as="article" className={'product-card ' + (!p.stock ? 'sold-out' : '')} key={p.id}>
            <div className={'product-picture tone-' + Number(p.id.replace(/\D/g, '')) % 5}><span className="product-category">{p.category}</span>{quantity > 0 && <ValueFeedback className="in-cart-badge" value={quantity}>{quantity} en carrito</ValueFeedback>}<ProductArt variant={p.visual}/></div>
            <div className="product-info"><h3>{p.name}</h3><p>{p.presentation}</p><div className="product-stock"><span className={'tiny-dot ' + (available <= p.minimumStock ? 'amber-dot' : '')}/><ValueFeedback value={available}>{!p.stock ? 'Sin stock' : available + ' disponibles'}</ValueFeedback></div>
              <div className="product-price-row"><strong>{money(p.priceCents)}</strong><button className="add-product-button" onClick={() => change(p.id, 1)} disabled={!available} aria-label={'Agregar ' + p.name}><Plus size={17}/><span>Agregar</span></button></div>
            </div>
          </GlassSurface>;
        })}</div> : <EmptyState title="No encontramos ese producto" description="Probá con otro nombre o elegí una categoría diferente." onClear={() => { setQuery(''); setCategory(''); }}/>;
      }}</ContentBoundary>
    </section>
    <GlassSurface as="aside" className="cart-panel panel" id="cart">
      <div className="cart-heading"><div><span className="icon-tile green"><ShoppingBag size={20}/></span><h2>Tu venta</h2><ValueFeedback className="badge" value={units}>{units}</ValueFeedback></div>{cart.length > 0 && <button className="icon-button" aria-label="Vaciar carrito" onClick={onEmpty}><Trash2 size={17}/></button>}</div>
      <div className="cart-lines" ref={cartMotion.list}>
        {cart.length ? cart.map(line => {
          const p = state.products.find(product => product.id === line.productId); if (!p) return null;
          return <div className="cart-line" data-cart-row={p.id} key={p.id}>
            <span className="cart-product-art"><ProductArt variant={p.visual} small/></span>
            <div className="cart-line-info"><strong>{p.name}</strong><span>{p.presentation} · {money(p.priceCents)}</span>
              <div className="cart-line-bottom"><div className="quantity-control"><button onClick={() => change(p.id, -1)} aria-label={'Quitar una unidad de ' + p.name}><Minus size={13}/></button><ValueFeedback value={line.quantity}>{line.quantity}</ValueFeedback><button onClick={() => change(p.id, 1)} disabled={line.quantity >= p.stock} aria-label={'Sumar una unidad de ' + p.name}><Plus size={13}/></button></div><strong><ValueFeedback value={p.priceCents * line.quantity}>{money(p.priceCents * line.quantity)}</ValueFeedback></strong></div>
              {line.quantity > p.stock && <small className="field-error">Quedan {p.stock}. Reducí la cantidad.</small>}
            </div>
            <button className="remove-line" onClick={() => { cartMotion.capture(); remove(p.id); }} aria-label={'Quitar ' + p.name + ' del carrito'}><X size={14}/></button>
          </div>;
        }) : <div className="cart-empty"><div className="cart-empty-art"><ShoppingBag size={35} strokeWidth={1.3}/><span><Plus size={13}/></span></div><h3>Todo empieza con un producto.</h3><p>Agregá lo que vas a vender.<br/>Tu resumen va a aparecer acá.</p></div>}
      </div>
      <div className="cart-summary"><div><span>Productos</span><ValueFeedback value={units}>{units} {units === 1 ? 'unidad' : 'unidades'}</ValueFeedback></div><div className="cart-total"><strong>Total</strong><strong><ValueFeedback value={total}>{money(total)}</ValueFeedback></strong></div>{invalidCart && <p className="field-error" role="alert">Hay cantidades que superan el stock. Corregilas para continuar.</p>}<button className="button primary checkout-button" onClick={onCheckout} disabled={!cart.length || invalidCart || !store.canWrite}>Cobrar venta <ArrowRight size={18}/></button><p><CircleHelp size={13}/>Vas a elegir el medio de pago en el siguiente paso.</p></div>
    </GlassSurface></div>
    {units > 0 && <a href="#cart" className="mobile-cart-bar"><ShoppingCart size={18}/><span>Ver carrito · {units} unid.</span><strong><ValueFeedback value={total}>{money(total)}</ValueFeedback></strong><ArrowRight size={16}/></a>}
  </>;
}

function Inventory({ state, lowOnly, setLowOnly, onAdd, onAdjust }: { state: DemoState; lowOnly: boolean; setLowOnly: (value: boolean) => void; onAdd: () => void; onAdjust: (product: Product) => void }) {
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('');
  const products = state.products.filter(p => searchMatch(`${p.name} ${p.presentation}`, query) && (!category || p.category === category) && (!lowOnly || p.stock <= p.minimumStock));
  const lowCount = state.products.filter(p => p.stock <= p.minimumStock).length;
  return <><PageHeading eyebrow="UN LUGAR PARA CADA PRODUCTO" title="Tu inventario, al día." description="Controlá lo que tenés y prepará lo que viene."><button className="button primary" onClick={onAdd} disabled={!store.canWrite}><Plus size={18}/>Agregar producto</button></PageHeading><GlassSurface className="inventory-summary"><span><Package size={17}/><strong>{state.products.length}</strong> productos</span><span><Box size={17}/><strong>{state.products.reduce((sum, p) => sum + p.stock, 0)}</strong> unidades</span><button className={lowOnly ? 'selected' : ''} onClick={() => setLowOnly(!lowOnly)}><AlertCircle size={17}/><strong>{lowCount}</strong> para reponer <ArrowUpRight size={14}/></button></GlassSurface><GlassSurface as="section" className="panel inventory-panel"><div className="table-toolbar"><SearchInput value={query} onChange={setQuery}/><CategorySelect value={category} onChange={setCategory}/><button className={`filter-button ${lowOnly ? 'active' : ''}`} aria-pressed={lowOnly} onClick={() => setLowOnly(!lowOnly)}><SlidersHorizontal size={16}/>Stock bajo{lowOnly && <Check size={14}/>}</button></div><div className="table-meta">{products.length} {products.length === 1 ? 'producto' : 'productos'}{lowOnly && <span className="active-filter">Stock bajo<button onClick={() => setLowOnly(false)} aria-label="Quitar filtro stock bajo"><X size={12}/></button></span>}{category && <span className="active-filter">{category}</span>}</div><ContentBoundary target={JSON.stringify([query, category, lowOnly])}>{filter => { const [search, group, low] = JSON.parse(filter) as [string, string, boolean]; const visible = state.products.filter(p => searchMatch(p.name + ' ' + p.presentation, search) && (!group || p.category === group) && (!low || p.stock <= p.minimumStock)); return visible.length ? <div className="inventory-table"><div className="inventory-table-head"><span>PRODUCTO</span><span>CATEGORÍA</span><span>PRECIO</span><span>STOCK</span><span>ESTADO</span><span/></div>{visible.map(p => <div className="inventory-row" key={p.id}><div className="inventory-product"><span className="mini-product"><ProductArt variant={p.visual} small/></span><span><strong>{p.name}</strong><small>{p.presentation}</small></span></div><span className="inventory-category">{p.category}</span><strong className="inventory-price tabular">{money(p.priceCents)}</strong><span className="inventory-stock"><strong>{p.stock}</strong><small> mín. {p.minimumStock}</small></span><span className={`stock-badge ${p.stock === 0 ? 'none' : p.stock <= p.minimumStock ? 'low' : ''}`}><span/>{p.stock === 0 ? 'Sin stock' : p.stock <= p.minimumStock ? 'Stock bajo' : 'Disponible'}</span><button className="adjust-button" onClick={() => onAdjust(p)} disabled={!store.canWrite} aria-label={`Ajustar stock de ${p.name}`}><SlidersHorizontal size={15}/><span>Ajustar</span></button></div>)}</div> : <EmptyState title="No hay productos para mostrar" description="Revisá los filtros o agregá un nuevo producto al inventario." onClear={() => { setQuery(''); setCategory(''); setLowOnly(false); }}/>; }}</ContentBoundary></GlassSurface></>;
}

function Sales({ state, onReceipt }: { state: DemoState; onReceipt: (sale: Sale) => void }) {
  const [query, setQuery] = useState(''); const [period, setPeriod] = useState<Period>('all'); const [method, setMethod] = useState('');
  const sales = state.sales.filter(s => dateInPeriod(s.createdAt, period) && (!method || s.paymentMethod === method) && searchMatch(`${s.receiptNumber} ${s.items.map(i => i.name).join(' ')}`, query)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const total = sales.reduce((sum, sale) => sum + sale.totalCents, 0);
  return <><PageHeading eyebrow="TU TRABAJO, EN NÚMEROS" title="Cada venta, a mano." description="Revisá tus movimientos y encontrá cada comprobante."/><GlassSurface className="sales-overview"><div className="sales-overview-stat"><span className="icon-tile green"><Wallet size={21}/></span><div><span>Facturación del resultado</span><strong>{money(total)}</strong></div></div><div className="sales-overview-stat"><span className="icon-tile green"><ReceiptText size={21}/></span><div><span>Operaciones encontradas</span><strong>{sales.length.toString().padStart(2, '0')}</strong></div></div><PeriodTabs value={period} onChange={setPeriod} all/></GlassSurface><GlassSurface as="section" className="panel sales-panel"><div className="table-toolbar"><SearchInput value={query} onChange={setQuery} placeholder="Buscar comprobante o producto..."/><label className="select-label"><CreditCard size={16}/><select aria-label="Medio de pago" value={method} onChange={e => setMethod(e.target.value)}><option value="">Todos los medios de pago</option>{Object.entries(paymentNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div><ContentBoundary target={JSON.stringify([query, period, method])}>{filter => { const [search, range, payment] = JSON.parse(filter) as [string, Period, string]; const visible = state.sales.filter(s => dateInPeriod(s.createdAt, range) && (!payment || s.paymentMethod === payment) && searchMatch(s.receiptNumber + ' ' + s.items.map(i => i.name).join(' '), search)).sort((a,b) => b.createdAt.localeCompare(a.createdAt)); return visible.length ? <div className="sales-table"><div className="sales-table-head"><span>COMPROBANTE</span><span>FECHA Y HORA</span><span>UNIDADES</span><span>MEDIO DE PAGO</span><span>TOTAL</span><span/></div>{visible.map(sale => <button className="sales-row" onClick={() => onReceipt(sale)} key={sale.id}><strong className="sale-number"><span className="receipt-icon"><ReceiptText size={16}/></span>{sale.receiptNumber}</strong><span className="sale-date">{shortDate(sale.createdAt)}<small>{time(sale.createdAt)}</small></span><span className="sale-units">{sale.items.reduce((sum, item) => sum + item.quantity, 0)}<small> unid.</small></span><span className="sale-method"><PaymentBadge method={sale.paymentMethod}/></span><strong className="sale-total tabular">{money(sale.totalCents)}</strong><ChevronRight size={17}/></button>)}</div> : <EmptyState title="No encontramos ventas" description="Probá con otro período, medio de pago o búsqueda." onClear={() => { setQuery(''); setPeriod('all'); setMethod(''); }}/>; }}</ContentBoundary></GlassSurface></>;
}

function Checkout({ state, cart, onClose, onComplete }: { state: DemoState; cart: CartLine[]; onClose: () => void; onComplete: (sale: Sale) => void }) {
  const [method, setMethod] = useState<PaymentMethod>('cash'); const [received, setReceived] = useState(''); const [error, setError] = useState(''); const [submitting, setSubmitting] = useState(false);
  const attempt = useRef(crypto.randomUUID()); const locked = useRef(false);
  const total = cartTotal(state, cart); const units = cartUnits(cart); const amount = parseMoney(received); const cashValid = amount !== null && amount >= total;
  function submit(event: React.FormEvent) {
    event.preventDefault(); if (locked.current || (method === 'cash' && !cashValid)) return;
    locked.current = true; setSubmitting(true); setError('');
    try { const sale = store.checkout({ attemptId: attempt.current, cart, paymentMethod: method, receivedCents: method === 'cash' ? amount! : null, expectedTotalCents: total, expectedPrices: Object.fromEntries(cart.map(line => [line.productId, state.products.find(p => p.id === line.productId)?.priceCents ?? 0])) }); onComplete(sale); }
    catch (err) { store.syncFromStorage(); setError(err instanceof Error ? err.message : 'No se pudo registrar la venta. Volvé a intentar.'); locked.current = false; setSubmitting(false); }
  }
  return <><form onSubmit={submit}><div className="checkout-total"><span>Total a cobrar<small>{units} {units === 1 ? 'unidad' : 'unidades'} en esta venta</small></span><strong>{money(total)}</strong></div><fieldset className="payment-options"><legend>Medio de pago</legend>{(['cash', 'transfer', 'card'] as PaymentMethod[]).map(value => { const Icon = value === 'cash' ? Banknote : value === 'transfer' ? Landmark : CreditCard; return <button type="button" key={value} className={method === value ? 'selected' : ''} aria-pressed={method === value} onClick={() => { setMethod(value); setError(''); }}><Icon size={22}/>{paymentNames[value]}{method === value && <CheckCircle2 size={14} className="payment-check"/>}</button>; })}</fieldset>{method === 'cash' ? <div className="cash-fields"><label htmlFor="received">¿Cuánto recibiste?</label><div className="money-input"><span>$</span><input id="received" data-autofocus inputMode="decimal" autoComplete="off" value={received} onChange={e => { setReceived(e.target.value); setError(''); }} placeholder="0,00" aria-invalid={!!received && !cashValid} aria-describedby="received-help"/></div><p id="received-help" className={received && !cashValid ? 'field-error' : 'field-help'}>{received && amount === null ? 'Ingresá un importe válido con hasta dos decimales.' : received && amount !== null && amount < total ? `Faltan ${money(total - amount)} para cubrir el total.` : 'Podés usar coma o punto para los decimales.'}</p><div className="change-row"><span>Vuelto</span><strong>{money(amount !== null && amount >= total ? amount - total : 0)}</strong></div></div> : <div className="simulated-payment"><span className="icon-tile green"><CheckCircle2 size={23}/></span><div><strong>Pago simulado</strong><p>Esta demo registra la operación. No se realiza ningún cobro real.</p></div></div>}{error && <p className="form-error" role="alert"><AlertCircle size={17}/>{error}</p>}<div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" type="submit" disabled={submitting || !store.canWrite || !cart.length || (method === 'cash' && !cashValid)}>{submitting ? 'Guardando...' : 'Confirmar venta'}<Check size={17}/></button></div></form></>;
}

function Receipt({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  return <><div className="receipt-paper" id="print-receipt"><div className="receipt-brand"><img src={`${import.meta.env.BASE_URL}logo.jpg`} alt="ALTER Cleaning"/><span className="receipt-success"><Check size={19}/></span></div><h3>{sale.receiptNumber}</h3><p className="receipt-date">{new Date(sale.createdAt).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })} · {time(sale.createdAt)}</p><div className="receipt-items">{sale.items.map(item => <div className="receipt-item" key={item.productId}><span><strong>{item.name}</strong><small>{item.presentation} · {item.quantity} × {money(item.unitPriceCents)}</small></span><strong>{money(item.unitPriceCents * item.quantity)}</strong></div>)}</div><div className="receipt-total"><span>Total</span><strong>{money(sale.totalCents)}</strong></div><div className="receipt-payment"><div><span>Medio de pago</span><strong>{paymentNames[sale.paymentMethod]}</strong></div>{sale.paymentMethod === 'cash' && <><div><span>Recibido</span><strong>{money(sale.receivedCents!)}</strong></div><div><span>Vuelto</span><strong>{money(sale.changeCents!)}</strong></div></>}</div><p className="receipt-disclaimer">Comprobante de demostración · Sin validez fiscal</p></div><div className="modal-actions no-print"><button className="button secondary" onClick={() => { finishAllMotion(); window.print(); }}><Printer size={17}/>Imprimir</button><button className="button primary" onClick={onClose}>Cerrar comprobante<Check size={17}/></button></div></>;
}

function AddProduct({ onClose, onComplete }: { onClose: () => void; onComplete: () => void }) {
  const [form, setForm] = useState({ name: '', presentation: '', category: CATEGORIES[0], price: '', stock: '', minimum: '' }); const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof form, value: string) => { setForm(current => ({ ...current, [key]: value })); setErrors(current => ({ ...current, [key]: '' })); };
  function submit(event: React.FormEvent) { event.preventDefault(); const next: Record<string, string> = {}; const price = parseMoney(form.price); if (!form.name.trim()) next.name = 'Ingresá el nombre del producto.'; if (!form.presentation.trim()) next.presentation = 'Indicá la presentación.'; if (!price || price <= 0) next.price = 'Ingresá un precio mayor a cero con hasta dos decimales.'; if (!/^\d+$/.test(form.stock)) next.stock = 'Ingresá un número entero, desde cero.'; if (!/^\d+$/.test(form.minimum)) next.minimum = 'Ingresá un número entero, desde cero.'; setErrors(next); if (Object.keys(next).length) return; try { store.addProduct({ name: form.name.trim(), presentation: form.presentation.trim(), category: form.category, priceCents: price!, stock: Number(form.stock), minimumStock: Number(form.minimum) }); onComplete(); } catch (err) { setErrors({ form: err instanceof Error ? err.message : 'No se pudo guardar el producto.' }); } }
  const input = (key: keyof typeof form, label: string, placeholder: string, numeric = false) => <label className="form-field">{label}<input data-autofocus={key === 'name' ? true : undefined} value={form[key]} onChange={e => field(key, e.target.value)} placeholder={placeholder} inputMode={numeric ? key === 'price' ? 'decimal' : 'numeric' : 'text'} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `${key}-error` : undefined}/>{errors[key] && <span className="field-error" id={`${key}-error`}>{errors[key]}</span>}</label>;
  return <><form onSubmit={submit} noValidate><div className="form-grid">{input('name', 'Nombre del producto', 'Ej. Detergente de aloe')}<label className="form-field">Categoría<select value={form.category} onChange={e => field('category', e.target.value)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>{input('presentation', 'Presentación', 'Ej. 750 ml')}{input('price', 'Precio de venta (ARS)', 'Ej. 2400,00', true)}<div className="form-columns">{input('stock', 'Stock inicial', '0', true)}{input('minimum', 'Stock mínimo', '0', true)}</div><p className="field-help"><CircleHelp size={14}/>Te avisamos cuando el stock llegue al mínimo.</p></div>{errors.form && <p role="alert" className="form-error">{errors.form}</p>}<div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button type="submit" className="button primary" disabled={!store.canWrite}>Agregar producto<Plus size={17}/></button></div></form></>;
}

function AdjustStock({ product, onClose, onComplete }: { product: Product; onClose: () => void; onComplete: () => void }) {
  const [value, setValue] = useState(String(product.stock)); const [error, setError] = useState('');
  function submit(event: React.FormEvent) { event.preventDefault(); if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) { setError('Ingresá un número entero, desde cero.'); return; } try { store.adjustStock(product.id, Number(value)); onComplete(); } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo actualizar el stock.'); } }
  return <><div className="adjust-product"><span className="mini-product"><ProductArt variant={product.visual} small/></span><div><strong>{product.name}</strong><span>{product.presentation}</span></div><span className="current-stock">{product.stock}<small>actuales</small></span></div><form onSubmit={submit}><label className="form-field">Nuevo stock<input data-autofocus inputMode="numeric" value={value} onChange={e => { setValue(e.target.value); setError(''); }} aria-invalid={!!error}/></label><p className="field-help">Este número reemplaza el conteo actual de unidades.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button type="submit" className="button primary" disabled={!store.canWrite}>Guardar ajuste<Check size={17}/></button></div></form></>;
}

function Confirm({ kind, onClose, onConfirm }: { kind: 'empty' | 'reset'; onClose: () => void; onConfirm: () => void }) { const reset = kind === 'reset'; return <><div className="confirm-content"><span className="confirm-icon">{reset ? <RotateCcw size={27}/> : <ShoppingBag size={27}/>}</span><p>{reset ? 'Se reemplazarán tus productos, ventas y carrito por los datos de ejemplo. Los cambios de esta demo se perderán.' : 'Se quitarán todos los productos de esta venta. Podés volver a agregarlos cuando quieras.'}</p></div><div className="modal-actions"><button className="button secondary" data-autofocus onClick={onClose}>Cancelar</button><button className="button primary" onClick={onConfirm} disabled={reset && !store.canWrite}>{reset ? 'Restablecer demo' : 'Vaciar carrito'}</button></div></>; }
