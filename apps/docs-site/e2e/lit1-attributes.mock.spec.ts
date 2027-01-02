import { test, expect } from './fixtures';
import { openBubble } from './helpers';

// The docs site runs lit-html 1. There, `nothing` in an attribute is written as
// the text "[object Object]". This spec opens the bubble and reads every
// attribute and every visible text of the panel, in every shadow root.
test.describe('the panel on lit-html 1 shows no leaked values', () => {
  test('no attribute or text has "[object Object]", and only the microphone and the speaker have a badge', async ({ page }) => {
    await openBubble(page);
    // The badges come after the one read of models.json.
    await expect(page.locator('agent-chat-panel .composer-controls [data-attachment-provider="whisper-dictation"]')).toHaveAttribute('data-badge', 'EN');
    await expect(page.locator('agent-chat-panel .composer-controls [data-attachment-provider="agent-voice"]')).toHaveAttribute('data-badge', 'EN');
    const result = await page.evaluate(() => {
      const bad = /\[object Object\]|undefined/;
      const leaks: string[] = [];
      const badges: string[] = [];
      const findPanel = (root: ParentNode): Element | null => {
        for (const el of Array.from(root.querySelectorAll('*'))) {
          if (el.localName === 'agent-chat-panel') return el;
          if (el.shadowRoot) { const f = findPanel(el.shadowRoot); if (f) return f; }
        }
        return null;
      };
      const panel = findPanel(document);
      const walk = (root: ParentNode) => {
        for (const el of Array.from(root.querySelectorAll('*'))) {
          if (el.localName === 'style' || el.localName === 'script') continue;
          for (const a of Array.from(el.attributes)) {
            if (bad.test(a.value)) leaks.push(`<${el.localName} ${a.name}="${a.value}">`);
          }
          for (const n of Array.from(el.childNodes)) {
            if (n.nodeType === Node.TEXT_NODE && bad.test(n.textContent ?? '')) {
              leaks.push(`<${el.localName}> text "${n.textContent}"`);
            }
          }
          if (el.matches('.composer-controls [data-attachment-provider]') && el.hasAttribute('data-badge')) {
            badges.push(el.getAttribute('data-attachment-provider') ?? '?');
          }
          if (el.shadowRoot) walk(el.shadowRoot);
        }
      };
      if (panel) walk(panel);
      const visible = (panel as HTMLElement | null)?.innerText ?? '';
      return { leaks, badges, visibleLeak: bad.test(visible), found: panel !== null };
    });
    expect(result.found).toBe(true);
    expect(result.leaks).toEqual([]);
    expect(result.visibleLeak).toBe(false);
    expect(result.badges.sort()).toEqual(['agent-voice', 'whisper-dictation']);
  });
});
