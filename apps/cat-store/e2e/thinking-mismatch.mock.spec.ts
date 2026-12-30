import { test, expect } from './fixtures';
import { openPanel, sendChat, waitForTurnComplete } from './helpers';

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

const THINKING_ERROR_BODY = JSON.stringify({
  type: 'error',
  error: {
    type: 'invalid_request_error',
    message:
      'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to "drop_block".',
  },
});

function messageResponse(content: unknown[]) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content,
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

function isAutoTitle(body: Record<string, unknown>): boolean {
  const messages = body.messages as Array<{ content?: unknown }> | undefined;
  return (
    Array.isArray(messages) &&
    messages.length === 1 &&
    JSON.stringify(messages[0].content).includes('short UI title')
  );
}

test('recovers after a system-prompt change and sends no thinking block next', async ({ page }) => {
  const calls: Array<Record<string, unknown>> = [];
  const script = [
    { status: 200, body: JSON.stringify(messageResponse([{ type: 'thinking', thinking: 'hmm', signature: 'sig-first' }, { type: 'text', text: 'First reply' }])) },
    { status: 400, body: THINKING_ERROR_BODY },
    { status: 200, body: JSON.stringify(messageResponse([{ type: 'text', text: 'Second reply' }])) },
    { status: 200, body: JSON.stringify(messageResponse([{ type: 'text', text: 'Third reply' }])) },
  ];

  await page.route('**/api/anthropic/v1/messages', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (isAutoTitle(body)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(messageResponse([{ type: 'text', text: 'Test chat' }])),
      });
      return;
    }
    calls.push(body);
    const next = script.shift() ?? { status: 500, body: JSON.stringify({ error: { message: 'Script exhausted' } }) };
    await route.fulfill({ status: next.status, contentType: 'application/json', body: next.body });
  });

  await openPanel(page);
  await sendChat(page, 'first');
  await waitForTurnComplete(page);
  expect(calls).toHaveLength(1);

  await sendChat(page, 'second');
  await waitForTurnComplete(page);
  expect(calls).toHaveLength(3);
  expect(calls[1].messages).toEqual([
    { role: 'user', content: [{ type: 'text', text: 'first' }] },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'hmm', signature: 'sig-first' },
        { type: 'text', text: 'First reply' },
      ],
    },
    { role: 'user', content: [{ type: 'text', text: 'second', cache_control: { type: 'ephemeral' } }] },
  ]);
  expect(calls[2].messages).toEqual([
    { role: 'user', content: [{ type: 'text', text: 'first' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'First reply' }] },
    { role: 'user', content: [{ type: 'text', text: 'second', cache_control: { type: 'ephemeral' } }] },
  ]);
  expect(calls[2].system).toEqual(calls[1].system);
  expect(calls[2].tools).toEqual(calls[1].tools);
  expect(calls[1].stream).toBe(false);
  expect(calls[2].stream).toBe(false);
  await expect(page.locator('agent-message-view .assistant .content').last()).toContainText('Second reply');
  await expect(page.locator('agent-chat-panel .wa-notice[data-tone="error"]')).toHaveCount(0);

  await sendChat(page, 'third');
  await waitForTurnComplete(page);
  expect(calls).toHaveLength(4);
  expect(JSON.stringify(calls[3].messages)).not.toContain('"type":"thinking"');
  await expect(page.locator('agent-message-view .assistant .content').last()).toContainText('Third reply');
  await expect(page.locator('agent-chat-panel .wa-notice[data-tone="error"]')).toHaveCount(0);
});

test('after a reload the saved thinking block is sent, rejected once, then retried', async ({ page }) => {
  const calls: Array<Record<string, unknown>> = [];
  const script = [
    { status: 200, body: JSON.stringify(messageResponse([{ type: 'thinking', thinking: 'saved', signature: 'sig-reload' }, { type: 'text', text: 'Saved reply' }])) },
    { status: 400, body: THINKING_ERROR_BODY },
    { status: 200, body: JSON.stringify(messageResponse([{ type: 'text', text: 'After reload' }])) },
  ];

  await page.route('**/api/anthropic/v1/messages', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (isAutoTitle(body)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(messageResponse([{ type: 'text', text: 'Test chat' }])),
      });
      return;
    }
    calls.push(body);
    const next = script.shift() ?? { status: 500, body: JSON.stringify({ error: { message: 'Script exhausted' } }) };
    await route.fulfill({ status: next.status, contentType: 'application/json', body: next.body });
  });

  await openPanel(page);
  await sendChat(page, 'before reload');
  await waitForTurnComplete(page);

  await page.reload();
  await openPanel(page);
  await sendChat(page, 'after reload');
  await waitForTurnComplete(page);

  expect(calls).toHaveLength(3);
  const msgs1 = calls[1].messages as Array<{ content: unknown }>;
  const msgs2 = calls[2].messages as Array<{ content: unknown }>;
  expect(msgs1[1].content).toEqual([
    { type: 'thinking', thinking: 'saved', signature: 'sig-reload' },
    { type: 'text', text: 'Saved reply' },
  ]);
  expect(msgs2[1].content).toEqual([{ type: 'text', text: 'Saved reply' }]);
  await expect(page.locator('agent-message-view .assistant .content').last()).toContainText('After reload');
  await expect(page.locator('agent-chat-panel .wa-notice[data-tone="error"]')).toHaveCount(0);
});

test('Stop during the retry stops the turn', async ({ page }) => {
  const calls: Array<Record<string, unknown>> = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });

  await page.route('**/api/anthropic/v1/messages', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (isAutoTitle(body)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(messageResponse([{ type: 'text', text: 'Test chat' }])),
      });
      return;
    }
    calls.push(body);
    if (calls.length === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(messageResponse([{ type: 'thinking', thinking: 'hmm', signature: 'sig-stop' }, { type: 'text', text: 'First reply' }])),
      });
      return;
    }
    if (calls.length === 2) {
      await route.fulfill({ status: 400, contentType: 'application/json', body: THINKING_ERROR_BODY });
      return;
    }
    await gate;
    await route
      .fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(messageResponse([{ type: 'text', text: 'Should not appear' }])),
      })
      .catch(() => {});
  });

  try {
    await openPanel(page);
    await sendChat(page, 'first');
    await waitForTurnComplete(page);

    const pending = sendChat(page, 'second');
    while (calls.length < 3) {
      await page.waitForTimeout(20);
    }
    await page.locator('agent-chat-panel .input-area md-icon-button[data-aria-label="Stop"]').click();
    release();
    await pending;
    await waitForTurnComplete(page);

    const state = await page.evaluate(() => {
      const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
        .querySelector('web-agent-bubble')?.shadowRoot
        ?.querySelector('agent-chat-panel') as { _state?: { running?: boolean; error?: string } } | null;
      return { running: panel?._state?.running, error: panel?._state?.error };
    });
    expect(state.running).toBe(false);
    expect(state.error).toContain('Turn was aborted.');
    await expect(page.locator('agent-message-view .assistant .content').last()).not.toContainText('Should not appear');
    expect(calls).toHaveLength(3);
  } finally {
    release();
  }
});
