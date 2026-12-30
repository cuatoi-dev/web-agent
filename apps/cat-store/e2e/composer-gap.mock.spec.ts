import path from 'path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import {
  openPanel,
  gotoAgentPage,
  chooseTheme,
  shot,
  attachImage,
  submitComposer,
} from './helpers';
import type { ChatPanelProbe } from './dom-types';
import type { SessionMessage, SessionMessagePart } from '@cuatoi/web-agent-core';

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

// Recorded voice as the microphone, as in voice-dictation.mock.spec.ts. Top
// level so the whole file (including the dictation cases) launches with the
// fake audio device — Playwright does not allow launchOptions in a describe.
const VOICE_WAV = path.resolve(__dirname, 'fixtures/voice-jfk.wav');

test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${VOICE_WAV}`,
    ],
  },
});

/** One turn: a user bubble, then an assistant bubble carrying `tools` chips.
 *  Copied from jump-button.mock.spec.ts. */
function turn(n: number, tools: number): SessionMessage[] {
  const parts: SessionMessagePart[] = [
    { kind: 'text', text: `Reply ${n}` },
    ...Array.from({ length: tools }, (_, k) => ({
      kind: 'tool' as const,
      audit: { ts: 0, name: `tool_${k}`, input: {}, outcomeSummary: 'ok' },
    })),
  ];
  return [
    { role: 'user', text: `Question ${n}` },
    { role: 'assistant', text: `Reply ${n}`, parts },
  ];
}

function transcript(turns: number, tools = 4): SessionMessage[] {
  return Array.from({ length: turns }, (_, i) => turn(i, tools)).flat();
}

async function injectMessages(page: Page, messages: SessionMessage[]) {
  await page.evaluate(async (msgs) => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel') as
      | { messages: unknown; updateComplete: Promise<unknown> }
      | null
      | undefined;
    if (!panel) throw new Error('agent-chat-panel not found');
    panel.messages = msgs;
    await panel.updateComplete;
  }, messages);
}

async function injectMessagesOnAgentPage(page: Page, messages: SessionMessage[]) {
  await page.evaluate(async (msgs) => {
    const panel = (document.querySelector('app-root')?.shadowRoot ?? document)
      .querySelector('agent-page')?.shadowRoot?.querySelector('agent-chat-panel') as
      | { messages: unknown; updateComplete: Promise<unknown> }
      | null
      | undefined;
    if (!panel) throw new Error('agent-page agent-chat-panel not found');
    panel.messages = msgs;
    await panel.updateComplete;
  }, messages);
}

async function twoFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function jumpBtnCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    return panel?.querySelectorAll('.wa-jump-btn').length ?? 0;
  });
}

async function anchorHeight(page: Page): Promise<number> {
  const box = await page.locator('agent-chat-panel .wa-jump-anchor').boundingBox();
  return box?.height ?? -1;
}

async function distanceToBottom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement | null;
    if (!list) throw new Error('.messages-list not found');
    return list.scrollHeight - list.scrollTop - list.clientHeight;
  });
}

async function scrollList(page: Page, top: number) {
  await page.evaluate((t) => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement | null;
    if (!list) throw new Error('.messages-list not found');
    list.scrollTop = t;
  }, top);
}

async function setMaxRetries(page: Page, maxRetries: number) {
  await page.evaluate((n) => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel') as ChatPanelProbe | null;
    panel!.config = { ...panel!.config, maxRetries: n, persist: false };
  }, maxRetries);
}

const suggestions = (page: Page) => page.locator('agent-chat-panel .suggestion');
const queueItems = (page: Page) => page.locator('agent-chat-panel .wa-queue-item');

test('composer gap 1 — empty chat: gap to the input area is at most 12 px, no jump row', async ({ page }) => {
  await openPanel(page);
  await expect(suggestions(page).last()).toBeVisible();

  const m = await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const all = panel?.querySelectorAll('.suggestion') ?? [];
    const last = all[all.length - 1] as HTMLElement;
    const inputArea = panel?.querySelector('.input-area') as HTMLElement;
    const anchor = panel?.querySelector('.wa-jump-anchor') as HTMLElement;
    return {
      gap: inputArea.getBoundingClientRect().top - last.getBoundingClientRect().bottom,
      anchorHeight: anchor.getBoundingClientRect().height,
      buttons: panel?.querySelectorAll('.wa-jump-btn').length ?? -1,
    };
  });
  expect(m.gap).toBeGreaterThanOrEqual(0);
  expect(m.gap).toBeLessThanOrEqual(12);
  expect(m.anchorHeight).toBe(0);
  expect(m.buttons).toBe(0);
  await shot(page, '004-empty-suggestions.png');
});

test('composer gap 2 — at the bottom, the jump anchor has height 0', async ({ page }) => {
  await openPanel(page);
  await injectMessages(page, transcript(80, 4));
  await twoFrames(page);

  expect(await distanceToBottom(page)).toBeLessThan(30);
  expect(await anchorHeight(page)).toBe(0);
  expect(await jumpBtnCount(page)).toBe(0);
});

test('composer gap 3 — scrolling up shows the row, the first visible message stays put', async ({ page }) => {
  await openPanel(page);
  await injectMessages(page, transcript(80, 4));
  await twoFrames(page);

  // Park the list 10 px above the bottom: still "at the bottom" (limit < 30),
  // so the row is hidden.
  await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement;
    list.scrollTop = list.scrollHeight - list.clientHeight - 10;
  });
  expect(await jumpBtnCount(page)).toBe(0);

  const before = await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement;
    const lr = list.getBoundingClientRect();
    const views = [...list.querySelectorAll('agent-message-view')];
    const first = views.find((v) => v.getBoundingClientRect().top >= lr.top - 0.5);
    if (!first) throw new Error('no visible message');
    return {
      index: views.indexOf(first),
      viewTop: first.getBoundingClientRect().top,
      listTop: lr.top,
      scrollTop: list.scrollTop,
    };
  });

  // Cross the 30 px limit: the row appears. Nothing else may move.
  await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement;
    list.scrollTop -= 21;
  });
  await expect.poll(() => jumpBtnCount(page), { timeout: 10_000 }).toBe(1);

  const after = await page.evaluate((index) => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement;
    const anchor = panel?.querySelector('.wa-jump-anchor') as HTMLElement;
    const wrap = panel?.querySelector('.wa-jump-btn') as HTMLElement;
    const btn = wrap.querySelector('button, md-icon-button') ?? wrap;
    const view = list.querySelectorAll('agent-message-view')[index];
    const b = btn.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    const i = (panel?.querySelector('.input-area') as HTMLElement).getBoundingClientRect();
    return {
      anchorHeight: anchor.getBoundingClientRect().height,
      viewTop: view.getBoundingClientRect().top,
      listTop: l.top,
      scrollTop: list.scrollTop,
      btnTop: b.top,
      btnBottom: b.bottom,
      listBottom: l.bottom,
      inputTop: i.top,
    };
  }, before.index);

  expect(Math.abs(after.anchorHeight - 42)).toBeLessThanOrEqual(0.5);
  // The list's top edge stays where it is, so the row (below the list) moves
  // nothing on screen; the message's offset inside the list content is
  // unchanged and the only movement is the 21 px we scrolled.
  expect(Math.abs(after.listTop - before.listTop)).toBeLessThanOrEqual(0.5);
  const contentOffsetBefore = before.viewTop - before.listTop + before.scrollTop;
  const contentOffsetAfter = after.viewTop - after.listTop + after.scrollTop;
  expect(Math.abs(contentOffsetAfter - contentOffsetBefore)).toBeLessThanOrEqual(1);
  expect(after.btnTop).toBeGreaterThanOrEqual(after.listBottom - 0.5);
  expect(after.btnBottom).toBeLessThanOrEqual(after.inputTop + 0.5);
  await shot(page, '004-scrolled.png');
});

test('composer gap 4 — pressing the button goes to the bottom and the row goes away', async ({ page }) => {
  await openPanel(page);
  await injectMessages(page, transcript(80, 4));
  await twoFrames(page);
  await scrollList(page, 400);
  await expect.poll(() => jumpBtnCount(page), { timeout: 10_000 }).toBe(1);

  await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const wrap = panel?.querySelector('.wa-jump-btn') as HTMLElement | null;
    const field = (wrap?.querySelector('button, md-icon-button') as HTMLElement | null) ?? wrap;
    field?.click();
  });
  await expect.poll(() => anchorHeight(page), { timeout: 10_000 }).toBe(0);
  expect(await jumpBtnCount(page)).toBe(0);
  expect(await distanceToBottom(page)).toBeLessThan(1);
});

test('composer gap 5 — scrolling slowly across the limit shows and hides the row once each', async ({ page }) => {
  await openPanel(page);
  await injectMessages(page, transcript(80, 4));
  await twoFrames(page);

  await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const anchor = panel?.querySelector('.wa-jump-anchor') as HTMLElement;
    const w = window as unknown as {
      __gapTransitions?: boolean[];
      __gapObs?: MutationObserver;
    };
    const transitions: boolean[] = [];
    w.__gapTransitions = transitions;
    let prev = anchor.classList.contains('wa-jump-shown');
    const obs = new MutationObserver(() => {
      const cur = anchor.classList.contains('wa-jump-shown');
      if (cur !== prev) {
        prev = cur;
        transitions.push(cur);
      }
    });
    obs.observe(anchor, { attributes: true, attributeFilter: ['class'], childList: true });
    w.__gapObs = obs;
  });

  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => {
      const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
        .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
      const list = panel?.querySelector('.messages-list') as HTMLElement;
      list.scrollTop = Math.max(0, list.scrollTop - 5);
    });
    await page.waitForTimeout(30);
  }
  for (let i = 0; i < 60; i++) {
    await page.evaluate(() => {
      const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
        .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
      const list = panel?.querySelector('.messages-list') as HTMLElement;
      list.scrollTop = Math.min(list.scrollHeight - list.clientHeight, list.scrollTop + 5);
    });
    await page.waitForTimeout(30);
  }

  const transitions = await page.evaluate(() => {
    const w = window as unknown as { __gapTransitions?: boolean[]; __gapObs?: MutationObserver };
    w.__gapObs?.disconnect();
    return w.__gapTransitions ?? [];
  });
  expect(transitions).toEqual([true, false]);
});

test('composer gap 6 — a reply that grows at the bottom keeps the list at the bottom', async ({ page }) => {
  await openPanel(page);
  await injectMessages(page, transcript(80, 4));
  await twoFrames(page);

  for (let n = 81; n <= 90; n++) {
    await injectMessages(page, transcript(n, 4));
    await twoFrames(page);
    expect(await distanceToBottom(page)).toBeLessThan(30);
    expect(await anchorHeight(page)).toBe(0);
  }
});

test('composer gap 7 — a queued message sits below the jump row', async ({ page }) => {
  await page.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = [
      { error: { message: 'Retryable', status: 429 } },
      { error: { message: 'Retryable', status: 429 } },
      { error: { message: 'Retryable', status: 429 } },
      { error: { message: 'Retryable', status: 429 } },
      { text: 'first-done', finishReason: 'stop' },
    ];
  });
  await openPanel(page);
  await setMaxRetries(page, 4);
  await submitComposer(page, 'START');
  await submitComposer(page, 'msg-a');
  await expect(queueItems(page)).toHaveCount(1, { timeout: 15_000 });

  const overflow = await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const list = panel?.querySelector('.messages-list') as HTMLElement;
    return list.scrollHeight > list.clientHeight + 30;
  });

  if (overflow) {
    await scrollList(page, 0);
    await expect.poll(() => jumpBtnCount(page), { timeout: 10_000 }).toBe(1);
    const rects = await page.evaluate(() => {
      const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
        .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
      const anchor = (panel?.querySelector('.wa-jump-anchor') as HTMLElement).getBoundingClientRect();
      const queue = (panel?.querySelector('.wa-queue-list') as HTMLElement).getBoundingClientRect();
      const wrap = panel?.querySelector('.wa-jump-btn') as HTMLElement;
      const btn = wrap.querySelector('button, md-icon-button') ?? wrap;
      const b = btn.getBoundingClientRect();
      const items = [...(panel?.querySelectorAll('.wa-queue-item') ?? [])].map((el) =>
        el.getBoundingClientRect(),
      );
      return {
        anchorBottom: anchor.bottom,
        queueTop: queue.top,
        btn: { top: b.top, bottom: b.bottom, left: b.left, right: b.right },
        items: items.map((r) => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right })),
      };
    });
    expect(rects.queueTop).toBeGreaterThanOrEqual(rects.anchorBottom - 0.5);
    for (const item of rects.items) {
      const overlaps =
        rects.btn.left < item.right &&
        rects.btn.right > item.left &&
        rects.btn.top < item.bottom &&
        rects.btn.bottom > item.top;
      expect(overlaps).toBe(false);
    }
  } else {
    const order = await page.evaluate(() => {
      const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
        .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
      const anchor = (panel?.querySelector('.wa-jump-anchor') as HTMLElement).getBoundingClientRect();
      const queue = (panel?.querySelector('.wa-queue-list') as HTMLElement).getBoundingClientRect();
      return { anchorBottom: anchor.bottom, queueTop: queue.top };
    });
    expect(order.queueTop).toBeGreaterThanOrEqual(order.anchorBottom - 0.5);
  }
  await shot(page, '004-queued.png');
});

test('composer gap 8 — an image preview sits inside the input box, removing it restores the height', async ({ page }) => {
  await openPanel(page);
  const composerHeight = async () => {
    const box = await page.locator('agent-chat-panel .composer').boundingBox();
    return box?.height ?? -1;
  };
  const before = await composerHeight();

  await attachImage(page);
  await expect(page.locator('agent-chat-panel .composer .wa-thumb-strip img')).toBeVisible();
  const withImage = await composerHeight();
  expect(withImage).toBeGreaterThan(before);

  await page.locator('agent-chat-panel button[aria-label="Remove attachment 1"]').click();
  await expect(page.locator('agent-chat-panel .composer .wa-thumb-strip img')).toHaveCount(0);
  await twoFrames(page);

  expect(Math.abs((await composerHeight()) - before)).toBeLessThanOrEqual(0.5);
  const wrapperDisplay = await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    return getComputedStyle(panel?.querySelector('.composer-slots') as HTMLElement).display;
  });
  expect(wrapperDisplay).toBe('none');
});

test('composer gap 9 — the dictation strip listens inside the input box, no border', async ({ page }) => {
  await openPanel(page);
  await page.locator('agent-chat-panel .composer-controls [data-attachment-provider="whisper-dictation"]').click();
  const slot = page.locator('agent-chat-panel .wa-dictation-slot');
  await expect(slot).toHaveAttribute('data-state', 'listening');

  const m = await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const slotEl = panel?.querySelector('.wa-dictation-slot') as HTMLElement;
    const input = panel?.querySelector('#input') as HTMLElement;
    const s = slotEl.getBoundingClientRect();
    const i = input.getBoundingClientRect();
    const cs = getComputedStyle(slotEl);
    return {
      inComposer: slotEl.closest('.composer') !== null,
      gap: i.top - s.bottom,
      leftDelta: Math.abs(s.left - i.left),
      borderTopWidth: cs.borderTopWidth,
    };
  });
  expect(m.inComposer).toBe(true);
  expect(m.gap).toBeLessThanOrEqual(4);
  expect(m.leftDelta).toBeLessThanOrEqual(0.5);
  expect(m.borderTopWidth).toBe('0px');
  await shot(page, '004-listening.png');

  await page.keyboard.press('Escape');
  await expect(slot).toHaveAttribute('data-state', 'idle');
});

test('composer gap 10 — the dictation error shows inside the input box with its error border', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      },
    });
  });
  await openPanel(page);
  await page.locator('agent-chat-panel .composer-controls [data-attachment-provider="whisper-dictation"]').click();
  const slot = page.locator('agent-chat-panel .wa-dictation-slot');
  await expect(slot).toHaveAttribute('data-state', 'error');

  const m = await page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel');
    const slotEl = panel?.querySelector('.wa-dictation-slot') as HTMLElement;
    const input = panel?.querySelector('#input') as HTMLElement;
    const s = slotEl.getBoundingClientRect();
    const i = input.getBoundingClientRect();
    const cs = getComputedStyle(slotEl);
    const msg = slotEl.querySelector('.wa-dictation-msg');
    return {
      inComposer: slotEl.closest('.composer') !== null,
      gap: i.top - s.bottom,
      borderTopColor: cs.borderTopColor,
      borderTopWidth: cs.borderTopWidth,
      msgVisible: msg !== null && msg.getBoundingClientRect().height > 0,
      msgText: msg?.textContent ?? '',
    };
  });
  expect(m.inComposer).toBe(true);
  expect(m.gap).toBeLessThanOrEqual(4);
  expect(m.borderTopWidth).not.toBe('0px');
  expect(m.borderTopColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(m.msgVisible).toBe(true);
  expect(m.msgText.trim().length).toBeGreaterThan(0);
  await shot(page, '004-error.png');
});

test('composer gap 11 — a slot root without data-attachment-slot is always shown', async ({ page }) => {
  await openPanel(page);
  const r = await page.evaluate(async () => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot?.querySelector('agent-chat-panel') as
      | (ChatPanelProbe & { attachmentProviders?: unknown[]; updateComplete: Promise<unknown> })
      | null;
    if (!panel) throw new Error('agent-chat-panel not found');
    const root = document.createElement('div');
    root.className = 'wa-slot-probe';
    const span = document.createElement('span');
    span.textContent = 'PROBE-SLOT-TEXT';
    root.appendChild(span);
    const provider = {
      id: 'slotprobe',
      label: 'Probe',
      icon: 'attach_file',
      pick() {},
      hasPending: () => false,
      onUserPrompt: () => undefined,
      slot: () => root,
    };
    panel.attachmentProviders = [...(panel.attachmentProviders ?? []), provider];
    await panel.updateComplete;
    const wrapper = panel.querySelector('.composer-slots') as HTMLElement;
    return {
      inComposer: root.closest('.composer') !== null,
      wrapperDisplay: getComputedStyle(wrapper).display,
      rootHeight: root.getBoundingClientRect().height,
      text: root.textContent ?? '',
    };
  });
  expect(r.inComposer).toBe(true);
  expect(r.wrapperDisplay).not.toBe('none');
  expect(r.rootHeight).toBeGreaterThan(0);
  expect(r.text).toContain('PROBE-SLOT-TEXT');
  await shot(page, '004-unlabelled-slot.png');
});

for (const theme of ['wa2-light', 'wa1-dark']) {
  test(`composer gap 12 — screenshots in ${theme}, bubble and Agent page`, async ({ page }) => {
    await openPanel(page);
    await chooseTheme(page, theme);
    await expect(suggestions(page).last()).toBeVisible();
    await shot(page, `004-${theme}-suggestions.png`);

    await injectMessages(page, transcript(80, 4));
    await twoFrames(page);
    await scrollList(page, 400);
    await expect.poll(() => jumpBtnCount(page), { timeout: 10_000 }).toBe(1);
    await shot(page, `004-${theme}-scrolled.png`);

    await gotoAgentPage(page);
    await expect(page.locator('agent-page agent-chat-panel #input')).toBeVisible({ timeout: 15_000 });
    const currentTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (currentTheme !== theme) await chooseTheme(page, theme);
    await expect(page.locator('agent-page agent-chat-panel .suggestion').last()).toBeVisible();
    await shot(page, `004-${theme}-agent-suggestions.png`);

    await injectMessagesOnAgentPage(page, transcript(80, 4));
    await twoFrames(page);
    await page.evaluate(() => {
      const panel = (document.querySelector('app-root')?.shadowRoot ?? document)
        .querySelector('agent-page')?.shadowRoot?.querySelector('agent-chat-panel');
      const list = panel?.querySelector('.messages-list') as HTMLElement;
      list.scrollTop = 400;
    });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const panel = (document.querySelector('app-root')?.shadowRoot ?? document)
              .querySelector('agent-page')?.shadowRoot?.querySelector('agent-chat-panel');
            return panel?.querySelectorAll('.wa-jump-btn').length ?? 0;
          }),
        { timeout: 10_000 },
      )
      .toBe(1);
    await shot(page, `004-${theme}-agent-scrolled.png`);
  });
}
