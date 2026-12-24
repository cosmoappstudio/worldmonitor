import { beforeEach, expect, it } from 'vitest';
import { swapVariantView } from '@/services/variant-view-memory';

beforeEach(() => localStorage.clear());

it('brings back each tab the way it was left', () => {
  localStorage.setItem('worldmonitor-layers', 'world');
  expect(swapVariantView('full', 'tech')).toBe(false);
  localStorage.setItem('worldmonitor-layers', 'tech');
  localStorage.setItem('panel-order', 'tech-order');
  expect(swapVariantView('tech', 'full')).toBe(true);
  expect(localStorage.getItem('worldmonitor-layers')).toBe('world');
  expect(localStorage.getItem('panel-order')).toBeNull();
  expect(swapVariantView('full', 'tech')).toBe(true);
  expect(localStorage.getItem('panel-order')).toBe('tech-order');
});
