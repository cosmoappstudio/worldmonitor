/**
 * Self-hosted installs: translate headlines into the UI language as they come
 * into view. Requests are paced under the server's 30/min summarize limit and
 * results are kept in localStorage, so each headline is paid for once.
 */
import { translateText } from '@/services/summarization';

const STORAGE_KEY = 'wm-headline-translations-v1';
const MAX_ENTRIES = 1500;
const REQUEST_SPACING_MS = 2500;
const FAILURE_PAUSE_MS = 60_000;
/** Headlines carrying these letters are already Turkish. */
const TURKISH_LETTERS = /[ğışİĞŞ]/;

const cache = new Map<string, string>(loadCache());
const queue = new Map<string, { text: string; lang: string; elements: Set<HTMLElement> }>();
let running = false;

function loadCache(): [string, string][] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? (parsed as [string, string][]) : [];
  } catch {
    return [];
  }
}

function saveCache(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...cache].slice(-MAX_ENTRIES)));
  } catch {
    // Storage full or blocked: the in-memory cache still works.
  }
}

function apply(element: HTMLElement, original: string, translated: string): void {
  // The row may have been re-rendered with another headline while queued.
  if (element.textContent !== original) return;
  element.dataset.original = original;
  element.title = original;
  element.textContent = translated;
}

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.size > 0) {
    const [key, job] = queue.entries().next().value!;
    queue.delete(key);
    if (![...job.elements].some((element) => element.isConnected)) continue;
    const translated = await translateText(job.text, job.lang).catch(() => null);
    if (translated) {
      cache.set(key, translated);
      saveCache();
      for (const element of job.elements) apply(element, job.text, translated);
    }
    await new Promise((resolve) => setTimeout(resolve, translated ? REQUEST_SPACING_MS : FAILURE_PAUSE_MS));
  }
  running = false;
}

/** Watch a panel's headlines; returns a function that stops watching. */
export function autoTranslateHeadlines(container: HTMLElement, lang: string): () => void {
  if (typeof IntersectionObserver === 'undefined' || typeof MutationObserver === 'undefined') return () => {};

  const request = (element: HTMLElement): void => {
    const text = element.textContent || '';
    if (!text || (lang.startsWith('tr') && TURKISH_LETTERS.test(text))) return;
    const key = `${lang}\n${text}`;
    const cached = cache.get(key);
    if (cached) {
      apply(element, text, cached);
      return;
    }
    const job = queue.get(key) ?? { text, lang, elements: new Set<HTMLElement>() };
    job.elements.add(element);
    queue.set(key, job);
    void drain();
  };

  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      visibility.unobserve(entry.target);
      request(entry.target as HTMLElement);
    }
  });
  const watch = (): void => {
    container.querySelectorAll<HTMLElement>('.item-title:not([data-original])').forEach((element) => {
      visibility.observe(element);
    });
  };
  const changes = new MutationObserver(watch);
  changes.observe(container, { childList: true, subtree: true });
  watch();

  return () => {
    changes.disconnect();
    visibility.disconnect();
  };
}
