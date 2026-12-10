import { createElement, forwardRef, useImperativeHandle, useLayoutEffect, useRef, type HTMLAttributes } from 'react';
import { motionEasing } from './motion';
import { createSynchronizedGlass, glassSyncEnabled } from './glass-sync';
import { createDirectGlass } from './glass-direct';
import './glass-direct.css';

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
  const nativeFactory = () => window.AgenticLiquidGlass!.glassUI({ backdrop: '#glass-backdrop', accent: '#777777' });
  let ui: GlassUI | null;
  if (new URLSearchParams(window.location.search).get('glass') === 'direct') ui = createDirectGlass(nativeFactory);
  else {
    const native = nativeFactory();
    ui = native && glassSyncEnabled(window.location.search) ? createSynchronizedGlass(native) : native;
  }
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
        ui.add(element);
        ui.refresh(element);
      });
    };
    register();
    window.addEventListener('load', register);
    return () => {
      disposed = true;
      window.removeEventListener('load', register);
      // Disconnect the vendor observer before React detaches the host, including effect replays.
      window.__alterGlassUI?.remove(element);
    };
  }, []);
  return createElement(as, {
    ...props,
    ref: host,
    className: `prism-surface ${className}`,
    'data-glass': 'card',
    'data-glass-preset': 'Prism',
    'data-glass-source': '#glass-backdrop',
    'data-glass-follow': 'off',
  }, children);
});
