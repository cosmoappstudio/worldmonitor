/**
 * Self-hosted installs switch variant tabs in place, over one localStorage.
 * Keep each tab's layers and cards, so returning to a tab restores them
 * instead of reseeding the variant defaults.
 */
const VIEW_KEYS = [
  'worldmonitor-layers',
  'worldmonitor-free-tier-layer-ownership',
  'worldmonitor-panels',
  'panel-order',
  'panel-order-bottom',
  'panel-order-bottom-set',
  'worldmonitor-panel-spans',
  'worldmonitor-panel-col-spans',
];
const viewKey = (variant: string): string => `wm-view:${variant}`;

/**
 * Stores the view of the tab being left and writes back the one saved for
 * `next`. Returns false when `next` has no saved view yet.
 */
export function swapVariantView(previous: string, next: string, storage: Storage = localStorage): boolean {
  const leaving = VIEW_KEYS.map((key) => [key, storage.getItem(key)] as const);
  storage.setItem(viewKey(previous), JSON.stringify(Object.fromEntries(leaving.filter(([, value]) => value !== null))));
  const saved = storage.getItem(viewKey(next));
  if (!saved) return false;
  const view = JSON.parse(saved) as Record<string, string>;
  for (const key of VIEW_KEYS) {
    const value = view[key];
    if (value === undefined) storage.removeItem(key);
    else storage.setItem(key, value);
  }
  return true;
}
