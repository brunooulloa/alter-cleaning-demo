import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X, Sparkles } from 'lucide-react';
import { GlassSurface } from './GlassSurface';
import { ContentBoundary, useMotionPolicy } from './motion-components';
import { animateTo, MOTION, refreshGlassWithin, stopMotion } from './motion';

export function ProductArt({ variant, small = false }: { variant: string; small?: boolean }) {
  const id = useId().replace(/:/g, '');
  const hash = [...variant].reduce((value, char) => value + char.charCodeAt(0), 0);
  const colors = ['#d5d5d5', '#c2c2c2', '#aeaeae', '#cecece', '#c0c0c0', '#bfbfbf'];
  const color = colors[hash % colors.length];
  const kind = hash % 4;
  return <svg className={`product-art ${small ? 'small' : ''}`} viewBox="0 0 128 130" aria-hidden="true">
    <defs><linearGradient id={id} x1="0" x2="1"><stop stopColor={color}/><stop offset=".5" stopColor={color} stopOpacity=".68"/><stop offset="1" stopColor={color}/></linearGradient></defs>
    <ellipse cx="64" cy="116" rx="31" ry="5" fill="#464646" opacity=".07"/>
    {variant === 'sponge' ? <><rect x="28" y="77" width="73" height="27" rx="8" fill="#cdcdcd" transform="rotate(-7 64 90)"/><path d="M30 80q0-8 8-8h57q8 0 8 8v3H30z" fill="#959595" transform="rotate(-7 64 80)"/><rect x="25" y="50" width="73" height="28" rx="8" fill="#d7d7d7" transform="rotate(6 64 65)"/><path d="M25 55q0-8 8-8h57q8 0 8 8v5H25z" fill="#747474" transform="rotate(6 64 55)"/><path d="m35 67 52 5" stroke="#ffffff" strokeWidth="3" opacity=".35"/><g fill="#acacac" opacity=".45"><circle cx="39" cy="70" r="1.5"/><circle cx="54" cy="68" r="1.5"/><circle cx="75" cy="74" r="1.5"/><circle cx="88" cy="70" r="1.5"/></g></> :
    variant === 'cloth' ? <><path d="m25 59 60-8 19 36-63 10z" fill="#bbbbbb"/><path d="m25 59 16 38v8l-17-35z" fill="#a2a2a2"/><path d="m41 97 63-10v8l-63 10z" fill="#a9a9a9"/><path d="m27 45 61-6 17 36-64 8z" fill="#dcdcdc"/><path d="m27 45 14 38v8L25 55z" fill="#c8c8c8"/><path d="m41 83 64-8v8l-64 8z" fill="#cdcdcd"/><path d="m35 49 49-5 15 28-56 7z" stroke="#f7f7f7" strokeWidth="1.5" strokeDasharray="2 3" fill="none"/><path d="m49 43 13 37" stroke="#d5d5d5" strokeWidth="2"/></> :
    variant === 'bags' ? <><path d="m36 47 49-13 17 61-49 13z" fill="#707070"/><ellipse cx="60" cy="40" rx="25" ry="9" fill="#8c8c8c" transform="rotate(-15 60 40)"/><ellipse cx="60" cy="40" rx="11" ry="4" fill="#575757" transform="rotate(-15 60 40)"/><path d="m39 52 11 43" stroke="#9f9f9f" strokeWidth="3" opacity=".55"/><path d="m47 86 49-13" stroke="#b0b0b0" strokeWidth="1.5" strokeDasharray="3 4"/><path d="m42 64 48-13 5 20-48 13z" fill="#e8e8e8"/><path d="m57 64 22-6m-20 11 13-4" stroke="#acacac" strokeWidth="3" strokeLinecap="round"/></> :
    variant === 'gloves' ? <><path d="M37 106 31 78 20 61q-5-7 1-10 4-2 9 5l8 9-7-33q-2-8 4-9 6-1 8 8l5 22-2-31q0-8 6-8t6 8l1 29 3-26q1-7 7-6 6 1 5 8l-4 30 5-19q2-7 7-5 5 1 4 8l-7 35-2 26z" fill="#cbcbcb" transform="translate(18 5) rotate(8 51 65)"/><path d="m54 92 41-4-1 15-37 4z" fill="#bababa"/><path d="M35 105 29 78 18 61q-4-6 1-9 5-2 10 5l7 8-6-29q-2-8 4-9 5-1 7 7l5 20-2-29q0-8 5-8 6 0 6 8l2 28 3-24q1-7 6-6t5 8l-3 27 5-17q2-7 7-5 4 1 3 8l-6 33-2 26z" fill="#dbdbdb"/><path d="m33 91 42-2-1 14-38 2z" fill="#cecece"/><path d="m41 62 5 16" stroke="#ffffff" strokeWidth="3" opacity=".3" strokeLinecap="round"/></> :
    kind === 0 ? <><path d="M49 28h30v17c12 5 17 13 17 25v34q0 9-9 9H41q-9 0-9-9V70c0-12 5-20 17-25z" fill={`url(#${id})`}/><rect x="48" y="18" width="32" height="14" rx="4" fill="#676767"/><rect x="45" y="65" width="38" height="30" rx="7" fill="#ffffff" opacity=".82"/><path d="M64 70q-13 15 0 19 13-4 0-19" fill={color}/><path d="M40 63v35" stroke="#ffffff" opacity=".5" strokeWidth="4" strokeLinecap="round"/></> :
    kind === 1 ? <><path d="M51 38h27l7 18 4 48q0 10-10 10H46q-10 0-10-10l5-48z" fill={`url(#${id})`}/><path d="M51 21h23l15 7v9H68v9H51z" fill="#f5f5f5" stroke="#d1d1d1"/><path d="m74 25 18 2v8H78" fill="#676767"/><path d="m77 36 6 14" stroke="#676767" strokeWidth="5" strokeLinecap="round"/><rect x="45" y="69" width="34" height="25" rx="5" fill="#ffffff" opacity=".85"/><path d="M56 78h13m-13 6h8" stroke={color} strokeWidth="3" strokeLinecap="round"/><path d="M45 55 41 97" stroke="#ffffff" opacity=".45" strokeWidth="4" strokeLinecap="round"/></> :
    kind === 2 ? <><path d="M40 39h35q19 0 21 21l3 43q0 11-11 11H39q-11 0-11-11V58q0-15 12-19z" fill={`url(#${id})`}/><rect x="38" y="26" width="29" height="17" rx="4" fill="#676767"/><path d="M78 50q12 4 12 22H78z" fill="#f7f7f7"/><rect x="39" y="66" width="34" height="31" rx="6" fill="#ffffff" opacity=".84"/><path d="M56 72q-11 13 0 17 11-4 0-17" fill={color}/><path d="M35 57v43" stroke="#ffffff" opacity=".5" strokeWidth="4" strokeLinecap="round"/></> :
    <><path d="M52 31h24v17q11 7 11 18v39q0 9-9 9H49q-9 0-9-9V66q0-11 12-18z" fill={`url(#${id})`}/><rect x="51" y="21" width="26" height="14" rx="4" fill="#f7f7f7" stroke="#dbdbdb"/><rect x="47" y="67" width="33" height="28" rx="5" fill="#ffffff" opacity=".86"/><path d="M56 77h14m-14 6h9" stroke={color} strokeWidth="3" strokeLinecap="round"/><path d="M47 59v43" stroke="#ffffff" opacity=".5" strokeWidth="4" strokeLinecap="round"/></>}
  </svg>;
}

export type ModalDescriptor = { key: string; title: string; subtitle?: string; content: ReactNode; receipt?: boolean; wide?: boolean };

export function Modal({ request, onClose }: { request: ModalDescriptor | null; onClose: () => void }) {
  const [retained, setRetained] = useState(request !== null);
  const [shownKey, setShownKey] = useState(request?.key || '');
  const cache = useRef(new Map<string, ModalDescriptor>());
  const lastKey = useRef(request?.key || '');
  if (request) { cache.current.set(request.key, request); lastKey.current = request.key; }
  const active = retained || request !== null;
  const frame = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const sessionReady = useRef(false);
  const generation = useRef(0);
  const id = useId();
  const policy = useMotionPolicy();
  const visibleDescriptor = cache.current.get(shownKey) || request || cache.current.get(lastKey.current);
  const focusContent = () => {
    const element = frame.current;
    if (!element || !sessionReady.current) return;
    const preferred = element.querySelector<HTMLElement>('[data-autofocus]') || element.querySelector<HTMLElement>('[data-modal-title]');
    (preferred || element).focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!active) return;
    const origin = document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sessionReady.current = true;
    const element = frame.current!;
    const shade = scrim.current!;
    element.style.opacity = '0'; shade.style.opacity = '0';
    focusContent();
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
      if (event.key !== 'Tab') return;
      const items = [...element.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]')].filter(node => node.getClientRects().length && !node.closest('[inert]'));
      const first = items[0], last = items.at(-1);
      if (!first) { event.preventDefault(); element.focus(); return; }
      const inItems = items.some(item => item === document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !inItems)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !inItems)) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', keydown);
    return () => {
      sessionReady.current = false;
      ++generation.current;
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = previous;
      stopMotion(element, undefined, true); stopMotion(shade, undefined, true);
      const canRestore = origin && origin !== document.body && origin !== document.documentElement
        && origin.isConnected && origin.tabIndex >= 0 && !origin.matches(':disabled,[aria-disabled="true"]')
        && !origin.closest('[inert],[hidden],[aria-hidden="true"]') && origin.getClientRects().length > 0
        && getComputedStyle(origin).visibility !== 'hidden';
      const target = canRestore ? origin : document.querySelector<HTMLElement>('.nav-item[aria-current="page"]');
      target?.focus({ preventScroll: true });
    };
  }, [active]);
  const open = request !== null;
  useLayoutEffect(() => {
    if (!active || !frame.current || !scrim.current) return;
    const ticket = ++generation.current;
    const element = frame.current, shade = scrim.current;
    if (open) {
      setRetained(true);
      void animateTo(element, 'opacity', '1', MOTION.modalIn, true);
      void animateTo(shade, 'opacity', '1', MOTION.modalIn, true);
    } else {
      element.focus({ preventScroll: true });
      void animateTo(shade, 'opacity', '0', MOTION.modalOut);
      void animateTo(element, 'opacity', '0', MOTION.modalOut).then(done => {
        if (!done || ticket !== generation.current) return;
        setRetained(false); cache.current.clear(); setShownKey('');
      });
    }
    return () => { ++generation.current; stopMotion(element, 'opacity'); stopMotion(shade, 'opacity'); };
  }, [active, open, policy]);
  if (!active || !visibleDescriptor) return null;
  return <div className={'modal-overlay ' + (visibleDescriptor.receipt ? 'receipt-overlay' : '')} data-modal-session="true">
    <div className="modal-scrim" ref={scrim} aria-hidden="true" onMouseDown={() => closeRef.current()}/>
    <GlassSurface className={'modal ' + (visibleDescriptor.wide ? 'wide ' : '') + (visibleDescriptor.receipt ? 'receipt-modal' : '')} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={frame}>
      <div className="modal-content-gate" inert={!open}>
        <ContentBoundary target={lastKey.current} kind="content" onReady={focusContent} onOutgoing={() => frame.current?.focus({ preventScroll: true })} onCommit={key => {
          setShownKey(key);
          for (const old of cache.current.keys()) if (old !== key && old !== lastKey.current) cache.current.delete(old);
          refreshGlassWithin(frame.current);
        }}>
          {key => { const descriptor = cache.current.get(key) || visibleDescriptor; return <>
            <div className="modal-heading no-print"><div><h2 id={id} tabIndex={-1} data-modal-title>{descriptor.title}</h2>{descriptor.subtitle && <p>{descriptor.subtitle}</p>}</div><button className="icon-button" aria-label="Cerrar" onClick={() => closeRef.current()}><X size={20}/></button></div>
            {descriptor.content}
          </>; }}
        </ContentBoundary>
      </div>
    </GlassSurface>
  </div>;
}

export function EmptyState({ title, description, onClear }: { title: string; description: string; onClear?: () => void }) {
  return <div className="empty-state"><span className="empty-icon"><Sparkles size={26}/></span><h3>{title}</h3><p>{description}</p>{onClear && <button className="button secondary" onClick={onClear}>Limpiar filtros</button>}</div>;
}
