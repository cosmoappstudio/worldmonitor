import { isDesktopRuntime } from '@/config/desktop-runtime';

import { isSiteVariant } from '../../shared/site-variants';
export { SITE_VARIANTS, isSiteVariant, type SiteVariant } from '../../shared/site-variants';

/**
 * True where one host serves every variant, so the switcher stores the choice
 * and reloads instead of leaving for *.worldmonitor.app: local development and
 * a self-hosted install built with VITE_SELFHOST_UNLOCK=1.
 */
export function isSingleHostInstall(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  return import.meta.env?.VITE_SELFHOST_UNLOCK === '1';
}

const buildVariant = (() => {
  try {
    return import.meta.env.VITE_VARIANT || 'full';
  } catch {
    return 'full';
  }
})();

function loadStoredVariant(): string | null {
  try {
    return localStorage.getItem('worldmonitor-variant');
  } catch {
    return null;
  }
}

export const SITE_VARIANT: string = (() => {
  if (typeof window === 'undefined') return buildVariant;

  // Same detector the in-app variant switcher writes through
  // (src/app/event-handlers.ts, isDesktopRuntime). A raw bridge-globals check
  // here answered "web" during desktop:dev early boot and in
  // VITE_DESKTOP_RUNTIME=1 browser builds, so the switcher stored a variant
  // this read then ignored (#5912).
  if (isDesktopRuntime()) {
    const stored = loadStoredVariant();
    if (isSiteVariant(stored)) return stored;
    return buildVariant;
  }

  // window.location, not bare `location`: node-based tests stub `window`
  // without a global `location`, and this module must stay importable there.
  const h = window.location?.hostname;
  if (!h) return buildVariant;
  if (h.startsWith('tech.')) return 'tech';
  if (h.startsWith('finance.')) return 'finance';
  if (h.startsWith('happy.')) return 'happy';
  if (h.startsWith('commodity.')) return 'commodity';
  if (h.startsWith('energy.')) return 'energy';

  if (isSingleHostInstall(h)) {
    const stored = loadStoredVariant();
    if (isSiteVariant(stored)) return stored;
    return buildVariant;
  }

  return 'full';
})();
