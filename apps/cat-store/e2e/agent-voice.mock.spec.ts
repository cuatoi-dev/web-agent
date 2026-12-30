import fs from 'fs';
import path from 'path';
import { test, expect } from './fixtures';
import { ARTIFACTS_DIR, chooseTheme, gotoAgentPage, openPanel, sendChat, waitForTurnComplete } from './helpers';
import type { Page } from '@playwright/test';
import type { ProviderCallOptions } from '@cuatoi/web-agent-core';
import type { ChatPanelProbe } from './dom-types';

const SPEAKER = 'agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]';
const SPEAKER_BTN = `${SPEAKER} > md-icon-button`;
const DEFAULT_VOICES = [{ name: 'Test Local EN', lang: 'en-US', localService: true }];

test.describe.configure({ mode: 'serial' });
test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

async function installFakeSpeech(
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

async function installSayMockScript(page: Page, spokenText: string, finalReply: string) {
  const sayScript = function sayScript(opts: ProviderCallOptions) {
    const cfg = (window as unknown as { __WA_SAY_CFG__: { text: string; reply: string } }).__WA_SAY_CFG__;
    let lastUserIdx = -1;
    for (let i = 0; i < opts.messages.length; i++) {
      if (opts.messages[i].role === 'user') lastUserIdx = i;
    }
    const after = opts.messages.slice(lastUserIdx + 1);
    const sawSay = after.some(
      (m) =>
        m.role === 'tool' &&
        Array.isArray(m.content) &&
        m.content.some(
          (p) => (p as { type?: string; toolName?: string }).type === 'tool-result'
            && (p as { toolName?: string }).toolName === 'say',
        ),
    );
    if (!sawSay) {
      return { toolCalls: [{ id: 'call_say_1', name: 'say', input: { text: cfg.text } }] };
    }
    return { text: cfg.reply, finishReason: 'stop' };
  };
  await page.addInitScript(
    ({ text, reply }) => {
      (window as unknown as { __WA_SAY_CFG__: { text: string; reply: string } }).__WA_SAY_CFG__ = { text, reply };
    },
    { text: spokenText, reply: finalReply },
  );
  await page.addInitScript(`window.__WA_MOCK_SCRIPT__ = ${sayScript.toString()};`);
}

async function composerProviderIds(page: Page, rootSelector: 'bubble' | 'agent-page'): Promise<string[]> {
  return page.evaluate((mode) => {
    const panelRoot = mode === 'bubble'
      ? (document.querySelector('cat-agent-widget')?.shadowRoot ?? document).querySelector('web-agent-bubble')?.shadowRoot
      : document.querySelector('app-root')?.shadowRoot?.querySelector('agent-page')?.shadowRoot;
    const nodes = panelRoot?.querySelectorAll('agent-chat-panel .composer-controls [data-attachment-provider]') ?? [];
    return [...nodes].map((el) => el.getAttribute('data-attachment-provider') ?? '');
  }, rootSelector);
}

async function readActiveSessionId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot
      ?.querySelector('agent-chat-panel') as ChatPanelProbe | null;
    return panel?._state?.activeSessionId ?? '';
  });
}

async function shotPanel(page: Page, name: string, theme: 'wa2-dark' | 'wa2-light') {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  await chooseTheme(page, theme);
  await page.waitForTimeout(150);
  await page.locator('agent-chat-panel').screenshot({ path: path.join(ARTIFACTS_DIR, name) });
}

test('both panels show attach, mic, speaker in order and speaker starts off', async ({ page }) => {
  await installFakeSpeech(page);
  await page.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = { text: 'ok', finishReason: 'stop' };
  });

  await openPanel(page);
  const bubbleIds = await composerProviderIds(page, 'bubble');
  expect(bubbleIds.slice(0, 3)).toEqual(['image', 'whisper-dictation', 'agent-voice']);
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn on agent voice');
  await expect(page.locator(`${SPEAKER_BTN} svg`)).toHaveCount(1);
  await shotPanel(page, 'agent-voice-off-dark.png', 'wa2-dark');
  await shotPanel(page, 'agent-voice-off-light.png', 'wa2-light');

  await gotoAgentPage(page);
  const pageIds = await composerProviderIds(page, 'agent-page');
  // The Agent page also registers the VFS `folder` provider after the panel's own providers.
  expect(pageIds.slice(0, 3)).toEqual(['image', 'whisper-dictation', 'agent-voice']);
  const agentSpeaker = page.locator('agent-page agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]');
  await expect(agentSpeaker).toHaveAttribute('title', 'Turn on agent voice');
  await expect(agentSpeaker.locator('md-icon-button svg')).toHaveCount(1);
});

test('scenario 1: voice on speaks, shows running pill before end, then finished line', async ({ page }) => {
  await installFakeSpeech(page);
  await installSayMockScript(page, 'Checking your orders now.', 'Here are your orders.');

  await openPanel(page);
  await page.locator(SPEAKER).click();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn off agent voice');
  await sendChat(page, 'Give me a spoken update.');

  await expect.poll(() => page.evaluate(() => window.__WA_FAKE_SPEECH__?.hasCurrent() ?? false)).toBe(true);
  const runningPill = page.locator('agent-message-view .tool-step[data-tool-status="running"]');
  await expect(runningPill).toBeVisible();
  await expect(runningPill).toContainText('Whiskers is saying "Checking your orders now."');
  await expect(runningPill.locator('wa-icon svg')).toHaveCount(1);
  await shotPanel(page, 'agent-voice-speaking-dark.png', 'wa2-dark');
  await shotPanel(page, 'agent-voice-speaking-light.png', 'wa2-light');

  await page.evaluate(() => window.__WA_FAKE_SPEECH__?.endCurrent());
  await waitForTurnComplete(page);

  await expect(page.locator('agent-message-view .tool-step[data-tool-status="running"]')).toHaveCount(0);
  await expect(page.locator('agent-message-view .tool-step[data-tool-status="done"]').last())
    .toContainText('Whiskers said: "Checking your orders now."');
  await expect(page.locator('agent-message-view .assistant .content').last())
    .toContainText('Here are your orders.');
  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.cancels ?? -1)).toBe(0);
  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken.map((s) => s.text) ?? []))
    .toEqual(['Checking your orders now.']);
});

test('scenario 2: voice off by default fails without speaking and written reply follows', async ({ page }) => {
  await installFakeSpeech(page);
  await installSayMockScript(page, 'Should stay silent.', 'Written reply only.');

  await openPanel(page);
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn on agent voice');
  await sendChat(page, 'Give me a spoken update.');
  await waitForTurnComplete(page);

  const failedLine = page.locator('agent-message-view .tool-step[data-tool-status="done"]').last();
  await expect(failedLine).toContainText('Whiskers could not speak: the agent voice is off.');
  expect(await failedLine.textContent()).not.toContain('Reply in text.');
  await expect(page.locator('agent-message-view .assistant .content').last())
    .toContainText('Written reply only.');
  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken ?? [])).toEqual([]);
  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.cancels ?? -1)).toBe(0);

  await shotPanel(page, 'agent-voice-failed-off-dark.png', 'wa2-dark');
  await shotPanel(page, 'agent-voice-failed-off-light.png', 'wa2-light');
});

test('scenario 3: turning voice off mid-speech cancels, shows voice-off line, and reply follows', async ({ page }) => {
  await installFakeSpeech(page);
  await installSayMockScript(page, 'Speaking a long update.', 'Continuing in text.');

  await openPanel(page);
  await page.locator(SPEAKER).click();
  await sendChat(page, 'Speak now.');

  await expect.poll(() => page.evaluate(() => window.__WA_FAKE_SPEECH__?.hasCurrent() ?? false)).toBe(true);
  await page.locator(SPEAKER).click();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn on agent voice');
  await waitForTurnComplete(page);

  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.cancels ?? 0)).toBe(1);
  const line = page.locator('agent-message-view .tool-step[data-tool-status="done"]').last();
  await expect(line).toContainText('Whiskers could not speak: the agent voice is off.');
  expect(await line.textContent()).not.toContain('interrupted');
  expect(await line.textContent()).not.toContain('Reply in text.');
  await expect(page.locator('agent-message-view .assistant .content').last())
    .toContainText('Continuing in text.');
});

test('scenario 4: Stop cancels speech and leaves no running pill', async ({ page }) => {
  await installFakeSpeech(page);
  await installSayMockScript(page, 'Hold on while I check.', 'Never reached.');

  await openPanel(page);
  await page.locator(SPEAKER).click();
  await sendChat(page, 'Speak now.');

  await expect.poll(() => page.evaluate(() => window.__WA_FAKE_SPEECH__?.hasCurrent() ?? false)).toBe(true);
  await expect(page.locator('agent-message-view .tool-step[data-tool-status="running"]')).toHaveCount(1);

  await page.getByRole('button', { name: 'Stop' }).click();
  await waitForTurnComplete(page);

  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.cancels ?? 0)).toBeGreaterThanOrEqual(1);
  await expect(page.locator('agent-message-view .tool-step[data-tool-status="running"]')).toHaveCount(0);
  await expect(page.locator('agent-message-view .tool-step[data-tool-status="done"]').last())
    .toContainText('Whiskers is saying "Hold on while I check." · stopped');
});

test('scenario 5: voice state is per chat', async ({ page }) => {
  // Switching sessions asks for confirmation.
  page.on('dialog', (d) => d.accept());
  await installFakeSpeech(page);
  await page.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = { text: 'ok', finishReason: 'stop' };
  });

  await openPanel(page);
  const chatA = await readActiveSessionId(page);
  expect(chatA).not.toBe('');

  await page.locator(SPEAKER).click();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn off agent voice');

  await page.locator('agent-chat-panel wa-icon-button[icon="add_comment"]').click();
  await expect.poll(() => readActiveSessionId(page)).not.toBe(chatA);
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn on agent voice');

  await page.locator('#history-anchor').click();
  await page.locator(`.wa-history-row[data-session-id="${chatA}"]`).click();
  await expect.poll(() => readActiveSessionId(page)).toBe(chatA);
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn off agent voice');
});

test('scenario 6: no local voice disables button with tooltip and say returns unavailable error', async ({ page }) => {
  await installFakeSpeech(page, []);
  await installSayMockScript(page, 'No voice available.', 'Could not speak.');

  await openPanel(page);
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Agent voice is not available on this computer');
  // Material's md-icon-button is a custom element, so Playwright's toBeDisabled
  // does not recognise its host `disabled` attribute; assert the attribute and
  // that a click leaves the state unchanged.
  await expect(page.locator(SPEAKER_BTN)).toHaveAttribute('disabled', '');
  await page.locator(SPEAKER).click();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Agent voice is not available on this computer');
  await page.locator(SPEAKER).hover();
  await shotPanel(page, 'agent-voice-disabled-dark.png', 'wa2-dark');
  await shotPanel(page, 'agent-voice-disabled-light.png', 'wa2-light');

  await sendChat(page, 'Speak now.');
  // say() waits up to VOICE_LIST_TIMEOUT_MS (5000 ms) for voiceschanged.
  await waitForTurnComplete(page, 30_000);

  expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken ?? [])).toEqual([]);
  await expect(page.locator('agent-message-view .tool-step[data-tool-status="done"]').last())
    .toContainText('Whiskers could not speak: Speech is not available on this computer.');
  await expect(page.locator('agent-message-view .assistant .content').last())
    .toContainText('Could not speak.');
});
