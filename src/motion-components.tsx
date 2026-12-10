import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { LatestSwitch } from './motion-coordinator';
import { animateTo, emphasize, motionPolicy, MOTION, refreshGlassWithin, stopMotion, subscribeMotionPolicy } from './motion';

export const useMotionPolicy = () => useSyncExternalStore(subscribeMotionPolicy, motionPolicy, () => 'reduced');

export function ContentBoundary({ target, children, kind = 'results', onCommit, onSettled, className = '', onOutgoing, onReady }: {
  target: string; children: (value: string) => ReactNode; kind?: 'context' | 'results' | 'content';
  onCommit?: (value: string) => void; onSettled?: () => void; className?: string; onOutgoing?: () => void; onReady?: () => void;
}) {
  const [shown, setShown] = useState(target);
  const [busy, setBusy] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const shownRef = useRef(shown); shownRef.current = shown;
  const callbacks = useRef({ onCommit, onSettled, onOutgoing, onReady }); callbacks.current = { onCommit, onSettled, onOutgoing, onReady };
  const ready = useRef<(() => void) | null>(null);
  const coordinator = useRef<LatestSwitch<string> | null>(null);
  const policy = useMotionPolicy();
  const durations = kind === 'context' ? [MOTION.contextOut, MOTION.contextIn] : kind === 'content' ? [MOTION.contentOut, MOTION.contentIn] : [MOTION.resultsOut, MOTION.resultsIn];
  useLayoutEffect(() => {
    const element = host.current!;
    const switcher = new LatestSwitch(shownRef.current, {
      out: () => { callbacks.current.onOutgoing?.(); setBusy(true); return animateTo(element, 'opacity', '0', durations[0]); },
      commit: value => {
        if (Object.is(value, shownRef.current)) return;
        return new Promise<void>(resolve => { ready.current?.(); ready.current = resolve; setShown(value); });
      },
      enter: () => { setBusy(false); return animateTo(element, 'opacity', '1', durations[1], true); },
      cancel: () => stopMotion(element, 'opacity'),
      finish: () => { setBusy(false); element.style.opacity = ''; callbacks.current.onSettled?.(); },
    });
    coordinator.current = switcher;
    const unsubscribe = subscribeMotionPolicy(() => switcher.setReduced(motionPolicy() === 'reduced'));
    return () => { unsubscribe(); switcher.dispose(); ready.current?.(); ready.current = null; stopMotion(element, undefined, true); };
  // This owner is stable for the lifetime of one boundary.
  }, []);
  useLayoutEffect(() => {
    callbacks.current.onCommit?.(shown);
    refreshGlassWithin(host.current);
    ready.current?.(); ready.current = null;
  }, [shown]);
  useLayoutEffect(() => { if (!busy) callbacks.current.onReady?.(); }, [busy, shown]);
  useLayoutEffect(() => {
    if (policy === 'reduced') { coordinator.current?.request(target); coordinator.current?.setReduced(true); }
    else { coordinator.current?.setReduced(false); coordinator.current?.request(target); }
  }, [target, policy]);
  return <div ref={host} className={`motion-boundary ${className}`} data-motion-boundary={kind} data-motion-target={target} data-motion-shown={shown} inert={busy}>{children(shown)}</div>;
}

export function ValueFeedback({ value, children, className = '' }: { value: string | number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  useLayoutEffect(() => { if (previous.current !== value) emphasize(ref.current); previous.current = value; }, [value]);
  useLayoutEffect(() => { const element = ref.current; return () => { if (element) stopMotion(element, undefined, true); }; }, []);
  return <span className={`value-feedback ${className}`} ref={ref}>{children}</span>;
}

export function SelectionIndicator({ selected, container }: { selected: string; container: RefObject<HTMLElement | null> }) {
  const indicator = useRef<HTMLSpanElement>(null);
  const initialized = useRef(false);
  const current = useRef(selected); current.current = selected;
  const policy = useMotionPolicy();
  const position = useRef<(animate: boolean) => void>(() => {});
  useLayoutEffect(() => {
    const marker = indicator.current;
    const nav = container.current ?? marker?.parentElement;
    if (!nav || !marker) return;
    let frame = 0;
    position.current = animate => {
      const selectedButton = nav.querySelector<HTMLElement>(`[data-page="${current.current}"]`);
      if (!selectedButton) return;
      const navRect = nav.getBoundingClientRect(), rect = selectedButton.getBoundingClientRect();
      marker.style.width = `${rect.width}px`; marker.style.height = `${rect.height}px`;
      const target = `translate(${rect.left - navRect.left}px, ${rect.top - navRect.top}px)`;
      if (!initialized.current || !animate) { stopMotion(marker, 'transform'); marker.style.transform = target; }
      else void animateTo(marker, 'transform', target, MOTION.feedback);
      initialized.current = true;
    };
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => position.current(false)); });
    observer.observe(nav);
    position.current(false);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); stopMotion(marker, undefined, true); };
  }, [container]);
  useLayoutEffect(() => { position.current(policy !== 'reduced'); }, [selected, policy]);
  return <span className="nav-indicator" ref={indicator} aria-hidden="true"/>;
}

export function NoticePresence({ children, visible }: { children: ReactNode; visible: boolean }) {
  const [mounted, setMounted] = useState(visible);
  const host = useRef<HTMLDivElement>(null);
  const last = useRef(children); if (visible) last.current = children;
  const generation = useRef(0);
  const policy = useMotionPolicy();
  useLayoutEffect(() => { if (visible) setMounted(true); }, [visible]);
  useLayoutEffect(() => {
    const element = host.current; if (!element) return;
    const ticket = ++generation.current;
    if (visible) { if (!element.dataset.entered) { element.style.opacity = '0'; element.dataset.entered = 'true'; } void animateTo(element, 'opacity', '1', MOTION.feedback, true); }
    else void animateTo(element, 'opacity', '0', 90).then(done => { if (done && generation.current === ticket) setMounted(false); });
    return () => { ++generation.current; stopMotion(element, 'opacity'); };
  }, [visible, mounted, policy]);
  return mounted ? <div ref={host} className="notice-presence">{visible ? children : last.current}</div> : null;
}

type RowSnapshot = { rect: DOMRect; text: string };
export function useCartMotion(signature: string) {
  const list = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<string, RowSnapshot>());
  const ghosts = useRef(new Set<HTMLElement>());
  const policy = useMotionPolicy();
  const initialized = useRef(false);
  const capture = () => {
    list.current?.querySelectorAll<HTMLElement>('[data-cart-row]').forEach(row => {
      previous.current.set(row.dataset.cartRow!, { rect: row.getBoundingClientRect(), text: row.querySelector('strong')?.textContent || '' });
    });
  };
  useLayoutEffect(() => {
    const element = list.current; if (!element) return;
    const firstCommit = !initialized.current; initialized.current = true;
    const rows = [...element.querySelectorAll<HTMLElement>('[data-cart-row]')];
    const current = new Map<string, RowSnapshot>();
    for (const row of rows) {
      const id = row.dataset.cartRow!, before = previous.current.get(id);
      stopMotion(row, 'transform', true);
      const rect = row.getBoundingClientRect();
      current.set(id, { rect, text: row.querySelector('strong')?.textContent || '' });
      if (policy === 'reduced') { stopMotion(row, undefined, true); row.style.opacity = ''; row.style.transform = ''; continue; }
      if (!before && !firstCommit) {
        row.style.opacity = '0'; row.style.transform = 'translateY(4px)';
        void animateTo(row, 'opacity', '1', MOTION.rowIn, true);
        void animateTo(row, 'transform', 'translateY(0px)', MOTION.rowIn, true);
      } else if (before) {
        const dx = before.rect.left - rect.left, dy = before.rect.top - rect.top;
        if (Math.abs(dx) + Math.abs(dy) > .5) { row.style.transform = `translate(${dx}px,${dy}px)`; void animateTo(row, 'transform', 'translate(0px,0px)', MOTION.feedback, true); }
      }
    }
    for (const [id, old] of previous.current) if (!current.has(id) && policy !== 'reduced') {
      const ghost = document.createElement('div');
      ghost.className = 'cart-row-ghost'; ghost.textContent = old.text; ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
      Object.assign(ghost.style, { left: `${old.rect.left}px`, top: `${old.rect.top}px`, width: `${old.rect.width}px`, height: `${old.rect.height}px` });
      document.body.append(ghost); ghosts.current.add(ghost);
      void animateTo(ghost, 'opacity', '0', MOTION.rowOut).then(() => { ghost.remove(); ghosts.current.delete(ghost); });
    }
    if (policy === 'reduced') for (const ghost of ghosts.current) { stopMotion(ghost); ghost.remove(); ghosts.current.delete(ghost); }
    previous.current = current;
    refreshGlassWithin(element);
  }, [signature, policy]);
  useLayoutEffect(() => {
    const element = list.current;
    const owned = ghosts.current;
    return () => {
      element?.querySelectorAll<HTMLElement>('[data-cart-row]').forEach(row => stopMotion(row, undefined, true));
      for (const ghost of owned) { stopMotion(ghost); ghost.remove(); } owned.clear();
    };
  }, []);
  return { list, capture };
}

