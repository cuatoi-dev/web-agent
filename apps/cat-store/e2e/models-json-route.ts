import type { Page } from '@playwright/test';

export interface ModelsJsonRoute {
  /**
   * Keep the voice models in the list, but point each to a folder that does not exist, and drop the
   * older `kokoro` field. The speaker stays enabled, the voice load fails at once, and the system
   * voice speaks. The voice and Live specs install a fake `speechSynthesis` and test that path;
   * without this they would load the real voices.
   */
  brokenVoices?: boolean;
  /** Put the Whisper speech models first, so English uses Whisper instead of TinyASR. */
  whisperFirst?: boolean;
}

interface ModelEntry {
  runtime?: string;
  dir?: string;
}

/**
 * Answer `models.json` with the changes of `options`. Register it before the test's own routes:
 * Playwright runs the last registered route first, so a test route that wants to change `models.json`
 * must call `route.fallback()` (not `route.continue()`) to reach this handler.
 */
export async function routeModelsJson(page: Page, options: ModelsJsonRoute): Promise<void> {
  await page.route('**/web-agent-whisper/models/models.json', async (route) => {
    const response = await route.fetch();
    if (!response.ok()) {
      await route.fulfill({ response });
      return;
    }
    const body = (await response.json()) as { kokoro?: unknown; stt?: ModelEntry[]; tts?: ModelEntry[] };
    if (options.brokenVoices) {
      delete body.kokoro;
      body.tts = (body.tts ?? []).map((m) => ({ ...m, dir: 'missing-voice-model' }));
    }
    if (options.whisperFirst && Array.isArray(body.stt)) {
      const whisper = body.stt.filter((m) => m.runtime === 'transformers');
      body.stt = [...whisper, ...body.stt.filter((m) => m.runtime !== 'transformers')];
    }
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
}
