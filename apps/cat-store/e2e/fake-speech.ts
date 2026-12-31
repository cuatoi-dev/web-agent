import type { Page } from '@playwright/test';

export const DEFAULT_VOICES = [{ name: 'Test Local EN', lang: 'en-US', localService: true }];

export async function installFakeSpeech(
  page: Page,
  initialVoices: Array<{ name: string; lang: string; localService: boolean }> = DEFAULT_VOICES,
) {
  await page.addInitScript((voices) => {
    let currentVoices = voices.slice();
    const listeners = new Set<() => void>();
    const spoken: Array<{ text: string; lang: string; rate: number; pitch: number; voiceName: string | null }> = [];
    let cancels = 0;
    let current: {
      text: string;
      voice: { name: string; lang: string; localService: boolean } | null;
      lang: string;
      rate: number;
      pitch: number;
      onend: (() => void) | null;
      onerror: ((ev: { error: string }) => void) | null;
    } | null = null;

    function emitVoicesChanged() {
      for (const fn of [...listeners]) fn();
    }

    class FakeUtterance {
      text: string;
      voice: { name: string; lang: string; localService: boolean } | null = null;
      lang = '';
      rate = 1;
      pitch = 1;
      onend: (() => void) | null = null;
      onerror: ((ev: { error: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    const fakeSynthesis = {
      getVoices: () => currentVoices.slice(),
      speak: (u: FakeUtterance) => {
        spoken.push({
          text: u.text,
          lang: u.lang,
          rate: u.rate,
          pitch: u.pitch,
          voiceName: u.voice?.name ?? null,
        });
        current = u;
      },
      cancel: () => {
        cancels += 1;
        if (!current) return;
        const u = current;
        current = null;
        u.onerror?.({ error: 'interrupted' });
      },
      addEventListener: (type: string, fn: () => void) => {
        if (type === 'voiceschanged') listeners.add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => {
        if (type === 'voiceschanged') listeners.delete(fn);
      },
    };

    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      writable: true,
      value: FakeUtterance,
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      writable: true,
      value: fakeSynthesis,
    });

    window.__WA_FAKE_SPEECH__ = {
      setVoices(next) {
        currentVoices = next.slice();
        emitVoicesChanged();
      },
      endCurrent() {
        if (!current) return;
        const u = current;
        current = null;
        u.onend?.();
      },
      hasCurrent: () => current !== null,
      spoken,
      get cancels() {
        return cancels;
      },
    };

    queueMicrotask(emitVoicesChanged);
  }, initialVoices);
}
