import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const translateText = vi.fn(async (text: string) => `TR: ${text}`);
vi.mock('@/services/summarization', () => ({ translateText }));

class SeenAtOnce {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

describe('autoTranslateHeadlines', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', SeenAtOnce);
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('translates a foreign headline once and leaves a Turkish one alone', async () => {
    const { autoTranslateHeadlines } = await import('@/services/auto-translate-headlines');
    const panel = document.createElement('div');
    panel.innerHTML = '<a class="item-title">Markets rally</a><a class="item-title">Piyasalar yükseldi</a>';
    document.body.append(panel);

    const stop = autoTranslateHeadlines(panel, 'tr');
    await vi.waitFor(() => expect(panel.firstElementChild?.textContent).toBe('TR: Markets rally'));
    panel.innerHTML = '<a class="item-title">Markets rally</a>';
    await vi.waitFor(() => expect(panel.firstElementChild?.textContent).toBe('TR: Markets rally'));

    expect(translateText).toHaveBeenCalledTimes(1);
    stop();
    panel.remove();
  });
});
