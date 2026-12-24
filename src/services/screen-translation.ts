/**
 * Self-hosted installs: translate whatever visible text the dashboard did not
 * already localise (headlines, descriptions, alerts, popups) into the UI
 * language. Text is batched to the install's own model and cached per string.
 */
const STORAGE_KEY = 'wm-screen-translations-v1';
const ENDPOINT = '/api/selfhost-translate';
const MAX_ENTRIES = 4000;
const BATCH_ITEMS = 40;
const BATCH_CHARS = 6000;
const MAX_ITEM_CHARS = 600;
const COLLECT_MS = 600;
/** Keeps a free-tier key under its per-minute limit. */
const SPACING_MS = 5000;
const RETRY_MS = 60_000;
const ATTRIBUTES = ['title', 'placeholder', 'aria-label'];
const SKIP = 'script, style, noscript, code, pre, textarea, [contenteditable=""], [contenteditable="true"], [translate="no"], .notranslate';
const NUMBER = /\d+(?:[.,:]\d+)*/g;

interface Target {
  element: Element;
  apply: () => void;
}

export interface ScreenTranslationOptions {
  collectMs?: number;
  spacingMs?: number;
}

/** Numbers become {0}, {1}… so a changing count or clock is translated once. */
export function toTemplate(text: string): { template: string; numbers: string[] } {
  const numbers: string[] = [];
  const template = text.replace(NUMBER, (value) => `{${numbers.push(value) - 1}}`);
  return { template, numbers };
}

export function fillTemplate(template: string, numbers: string[]): string | null {
  let missing = 0;
  const filled = template.replace(/\{(\d+)\}/g, (_, index: string) => numbers[Number(index)] ?? `${missing++}`);
  return missing === 0 && numbers.every((value) => filled.includes(value)) ? filled : null;
}

function worthTranslating(text: string): boolean {
  return text.length <= MAX_ITEM_CHARS && /\p{L}{3}/u.test(text) && !/^(https?:\/\/|www\.)\S+$/.test(text);
}

export function startScreenTranslation(lang: string, options: ScreenTranslationOptions = {}): () => void {
  if (lang.startsWith('en') || typeof IntersectionObserver === 'undefined') return () => {};
  const collectMs = options.collectMs ?? COLLECT_MS;
  const spacingMs = options.spacingMs ?? SPACING_MS;
  const cache = new Map<string, string>(loadCache(lang));
  const outputs = new Set<string>(cache.values());
  const queued = new Set<string>();
  const waiting = new Map<string, Target[]>();
  const hidden = new WeakMap<Element, Array<() => void>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let stopped = false;

  const schedule = (delay: number): void => {
    if (timer !== undefined || busy || stopped || queued.size === 0) return;
    timer = setTimeout(() => void flush(), delay);
  };

  async function flush(): Promise<void> {
    timer = undefined;
    busy = true;
    const batch: string[] = [];
    let chars = 0;
    for (const template of queued) {
      if (batch.length >= BATCH_ITEMS || chars + template.length > BATCH_CHARS) break;
      batch.push(template);
      chars += template.length;
    }
    let delay = spacingMs;
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang, texts: batch }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { texts } = (await response.json()) as { texts: string[] };
      batch.forEach((template, index) => {
        const translated = texts[index] ?? template;
        queued.delete(template);
        cache.set(template, translated);
        outputs.add(translated);
        for (const target of waiting.get(template) ?? []) target.apply();
        waiting.delete(template);
      });
      saveCache(lang, cache);
    } catch (error) {
      console.warn('[screen-translation]', error);
      delay = RETRY_MS;
    }
    busy = false;
    schedule(delay);
  }

  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      visibility.unobserve(entry.target);
      const jobs = hidden.get(entry.target) ?? [];
      hidden.delete(entry.target);
      for (const job of jobs) job();
    }
  });

  /** Runs `job` once the element is actually on screen. */
  const whenSeen = (element: Element, job: () => void): void => {
    const jobs = hidden.get(element);
    if (jobs) jobs.push(job);
    else {
      hidden.set(element, [job]);
      visibility.observe(element);
    }
  };

  const consider = (element: Element, read: () => string | null, write: (value: string) => void): void => {
    if (element.closest(SKIP)) return;
    const attempt = (): boolean => {
      const raw = read();
      if (!raw) return true;
      const text = raw.trim();
      if (!worthTranslating(text) || outputs.has(text)) return true;
      const { template, numbers } = toTemplate(text);
      const cached = cache.get(template);
      if (cached === undefined) return false;
      const filled = fillTemplate(cached, numbers);
      if (filled && filled !== text) {
        outputs.add(filled);
        write(raw.replace(text, () => filled));
      }
      return true;
    };
    // A cached string is replaced before the browser paints the original.
    if (attempt()) return;
    whenSeen(element, () => {
      if (attempt()) return;
      const { template } = toTemplate((read() ?? '').trim());
      const targets = waiting.get(template) ?? [];
      targets.push({ element, apply: () => { if (element.isConnected) attempt(); } });
      waiting.set(template, targets);
      queued.add(template);
      schedule(collectMs);
    });
  };

  const considerText = (node: Text): void => {
    const parent = node.parentElement;
    if (parent) consider(parent, () => node.data, (value) => { node.data = value; });
  };
  const considerAttribute = (element: Element, name: string): void => {
    consider(element, () => element.getAttribute(name), (value) => element.setAttribute(name, value));
  };
  const scan = (root: Node): void => {
    if (root instanceof Text) considerText(root);
    if (!(root instanceof Element)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) considerText(node as Text);
    for (const element of [root, ...root.querySelectorAll('[title], [placeholder], [aria-label]')]) {
      for (const name of ATTRIBUTES) if (element.hasAttribute(name)) considerAttribute(element, name);
    }
  };

  const changes = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach(scan);
      else if (record.type === 'characterData') considerText(record.target as Text);
      else considerAttribute(record.target as Element, record.attributeName!);
    }
  });
  changes.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRIBUTES,
  });
  scan(document.body);

  return () => {
    stopped = true;
    clearTimeout(timer);
    changes.disconnect();
    visibility.disconnect();
  };
}

function loadCache(lang: string): [string, string][] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`${STORAGE_KEY}:${lang}`) || '[]');
    return Array.isArray(parsed) ? (parsed as [string, string][]) : [];
  } catch {
    return [];
  }
}

function saveCache(lang: string, cache: Map<string, string>): void {
  try {
    localStorage.setItem(`${STORAGE_KEY}:${lang}`, JSON.stringify([...cache].slice(-MAX_ENTRIES)));
  } catch {
    // Storage full or blocked: the in-memory cache still works.
  }
}
