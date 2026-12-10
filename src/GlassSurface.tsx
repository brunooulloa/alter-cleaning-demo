import { createElement, forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';

type GlassUI = {
  bereit: Promise<boolean>;
  add: (element: HTMLElement) => unknown;
  remove: (element: HTMLElement) => void;
  refresh: (element?: HTMLElement) => void;
  animate: (element: HTMLElement, options: { from: { scale: number }; to: { scale: number }; duration: number; ease: 'gewicht' }) => unknown;
};

declare global {
  interface Window {
    AgenticLiquidGlass?: { glassUI: (options?: { backdrop: string; accent: string }) => GlassUI | null };
    __alterGlassUI?: GlassUI | null;
  }
}

export function initializeGlass() {
  if (window.__alterGlassUI) return window.__alterGlassUI;
  if (!window.AgenticLiquidGlass) return null;
  const ui = window.AgenticLiquidGlass.glassUI({ backdrop: '#glass-backdrop', accent: '#777777' });
  window.__alterGlassUI = ui;
  return ui;
}

export function motionDuration(phase: 'enter' | 'exit') {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  return Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--motion-${phase}`)) || (phase === 'enter' ? 240 : 140);
}

function interactionPolicy() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  return { reduced, follow: fine && !reduced };
}

type GlassSurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'aside' | 'article' | 'button';
};

export const GlassSurface = forwardRef<HTMLElement, GlassSurfaceProps>(function GlassSurface(
  { as = 'div', className = '', children, ...props }, forwardedRef,
) {
  const host = useRef<HTMLElement>(null);
  const entered = useRef(false);
  const previousPolicy = useRef<string | null>(null);
  const [policy, setPolicy] = useState(interactionPolicy);
  useImperativeHandle(forwardedRef, () => host.current!, []);
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setPolicy(interactionPolicy());
    reduced.addEventListener('change', update);
    fine.addEventListener('change', update);
    return () => { reduced.removeEventListener('change', update); fine.removeEventListener('change', update); };
  }, []);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    const finishOpacity = (event: AnimationEvent) => {
      if (event.target === element && event.animationName === 'shared-content-in') element.dataset.motionArrived = 'true';
    };
    element.addEventListener('animationend', finishOpacity);
    if (policy.reduced) element.dataset.motionArrived = 'true';
    const register = () => {
      const ui = initializeGlass();
      if (!ui) return;
      void ui.bereit.then(webgl => {
        if (disposed || !element.isConnected) return;
        const currentPolicy = `${policy.reduced}:${policy.follow}`;
        if (previousPolicy.current && previousPolicy.current !== currentPolicy) ui.remove(element);
        ui.add(element);
        ui.refresh(element);
        previousPolicy.current = currentPolicy;
        if (!entered.current) {
          entered.current = true;
          if (webgl && !policy.reduced) ui.animate(element, { from: { scale: 1.015 }, to: { scale: 1 }, duration: motionDuration('enter'), ease: 'gewicht' });
        }
      });
    };
    register();
    window.addEventListener('load', register);
    return () => {
      disposed = true;
      window.removeEventListener('load', register);
      element.removeEventListener('animationend', finishOpacity);
      // Disconnect the vendor observer before React detaches the host, including effect replays.
      window.__alterGlassUI?.remove(element);
    };
  }, [policy.reduced, policy.follow]);
  return createElement(as, {
    ...props,
    ref: host,
    className: `prism-surface ${className}`,
    'data-glass': 'card',
    'data-glass-preset': 'Prism',
    'data-glass-source': '#glass-backdrop',
    'data-glass-follow': policy.follow ? 'on' : 'off',
    'data-motion-policy': policy.reduced ? 'reduced' : policy.follow ? 'pointer' : 'touch',
  }, children);
});
