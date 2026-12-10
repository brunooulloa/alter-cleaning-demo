import { createElement, forwardRef, useImperativeHandle, useLayoutEffect, useRef, type HTMLAttributes } from 'react';
import { useMotionPolicy } from './motion-components';
import { motionEasing } from './motion';

type GlassUI = {
  bereit: Promise<boolean>;
  add: (element: HTMLElement) => unknown;
  remove: (element: HTMLElement) => void;
  refresh: (element?: HTMLElement) => void;
};

declare global {
  interface Window {
    AgenticLiquidGlass?: { glassUI: (options?: { backdrop: string; accent: string }) => GlassUI | null; EASING?: { gewicht: (progress: number) => number } };
    __alterGlassUI?: GlassUI | null;
  }
}

export function initializeGlass() {
  motionEasing();
  if (window.__alterGlassUI) return window.__alterGlassUI;
  if (!window.AgenticLiquidGlass) return null;
  const ui = window.AgenticLiquidGlass.glassUI({ backdrop: '#glass-backdrop', accent: '#777777' });
  window.__alterGlassUI = ui;
  return ui;
}

type GlassSurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'aside' | 'article' | 'button';
};

export const GlassSurface = forwardRef<HTMLElement, GlassSurfaceProps>(function GlassSurface(
  { as = 'div', className = '', children, ...props }, forwardedRef,
) {
  const host = useRef<HTMLElement>(null);
  const previousPolicy = useRef<string | null>(null);
  const policy = useMotionPolicy();
  const renderedPolicy = useRef(policy); renderedPolicy.current = policy;
  useImperativeHandle(forwardedRef, () => host.current!, []);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    const register = () => {
      const ui = initializeGlass();
      if (!ui) return;
      void ui.bereit.then(() => {
        if (disposed || !element.isConnected) return;
        const currentPolicy = policy;
        if (previousPolicy.current && previousPolicy.current !== currentPolicy) ui.remove(element);
        ui.add(element);
        ui.refresh(element);
        previousPolicy.current = currentPolicy;
      });
    };
    register();
    window.addEventListener('load', register);
    return () => {
      disposed = true;
      window.removeEventListener('load', register);
      // Public follow changes require re-registration; a retained, painted material does not re-enter.
      if (renderedPolicy.current !== policy && element.querySelector(':scope > canvas.lg-leinwand.an')) element.dataset.materialRebind = 'true';
      // Disconnect the vendor observer before React detaches the host, including effect replays.
      window.__alterGlassUI?.remove(element);
    };
  }, [policy]);
  return createElement(as, {
    ...props,
    ref: host,
    className: `prism-surface ${className}`,
    'data-glass': 'card',
    'data-glass-preset': 'Prism',
    'data-glass-source': '#glass-backdrop',
    'data-glass-follow': policy === 'fine' ? 'on' : 'off',
    'data-motion-policy': policy,
  }, children);
});
