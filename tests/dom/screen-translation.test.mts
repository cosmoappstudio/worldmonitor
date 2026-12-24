import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startScreenTranslation } from '@/services/screen-translation';
import { translateBatch } from '../../src-tauri/sidecar/selfhost-translate.mjs';

class SeenAtOnce {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    queueMicrotask(() => this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
  }
  unobserve(): void {}
  disconnect(): void {}
}

describe('screen translation', () => {
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const { texts } = JSON.parse(String(init.body)) as { texts: string[] };
    return new Response(JSON.stringify({ texts: texts.map((text) => `TR ${text}`) }));
  });
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', SeenAtOnce);
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('translates text and tooltips once, reusing numbers, and skips marked nodes', async () => {
    document.body.innerHTML = '<p title="Open panel">3 aircraft detected</p><span translate="no">Reuters</span><textarea>my note</textarea>';
    const stop = startScreenTranslation('tr', { collectMs: 0, spacingMs: 0 });
    const paragraph = () => document.querySelector('p')!;

    await vi.waitFor(() => expect(paragraph().textContent).toBe('TR 3 aircraft detected'));
    expect(paragraph().title).toBe('TR Open panel');
    paragraph().textContent = '7 aircraft detected';
    await vi.waitFor(() => expect(paragraph().textContent).toBe('TR 7 aircraft detected'));

    const sent = fetchMock.mock.calls.flatMap(([, init]) => (JSON.parse(String(init.body)) as { texts: string[] }).texts);
    expect(sent.sort()).toEqual(['Open panel', '{0} aircraft detected']);
    expect(document.querySelector('span')!.textContent).toBe('Reuters');
    stop();
  });

  it('asks the model only for strings it has not translated', async () => {
    const env = { LLM_API_URL: 'https://llm.test/v1', LLM_API_KEY: 'k', LLM_MODEL: 'm' };
    const provider = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '```json\n["Merhaba"]\n```' } }] })));
    const first = await translateBatch({ lang: 'tr', texts: ['Hello'] }, env, provider);
    const again = await translateBatch({ lang: 'tr', texts: ['Hello'] }, env, provider);
    expect([first.body, again.body]).toEqual([{ texts: ['Merhaba'] }, { texts: ['Merhaba'] }]);
    expect(provider).toHaveBeenCalledTimes(1);
    expect((await translateBatch({ lang: 'tr', texts: [] }, env, provider)).status).toBe(400);
  });
});
