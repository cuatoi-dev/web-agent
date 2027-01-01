import type { Page } from '@playwright/test';

/**
 * Answer `models.json` without its `kokoro` field, so the Kokoro voice fails to
 * load at once and the system voice speaks. The voice and Live specs install a
 * fake `speechSynthesis` and test that path; without this route they would
 * download the 326 MB Kokoro model on every page that turns the voice on.
 *
 * Register it before the test's own routes: Playwright runs the last registered
 * route first, so a test route that wants to change `models.json` must call
 * `route.fallback()` (not `route.continue()`) to reach this handler.
 */
export async function withoutKokoro(page: Page): Promise<void> {
  await page.route('**/web-agent-whisper/models/models.json', async (route) => {
    const response = await route.fetch();
    if (!response.ok()) {
      await route.fulfill({ response });
      return;
    }
    const body = (await response.json()) as Record<string, unknown>;
    delete body.kokoro;
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
}
