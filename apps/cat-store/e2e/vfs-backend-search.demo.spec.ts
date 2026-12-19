import { test, expect } from './fixtures';
import { openPanel, ask } from './helpers';
import path from 'path';
import fs from 'fs/promises';

const ARTIFACTS = path.resolve(__dirname, '../../../temp/artifacts/vfs-backend-search');

test('search_files uses the /kb backend search instead of listing and getting every file', async ({ page }) => {
  test.setTimeout(180_000);
  await fs.mkdir(ARTIFACTS, { recursive: true });

  await page.addInitScript(() => {
    const notes: Record<string, { content: string; encoding: 'utf8'; mimeType: string; mtimeMs: number }> = {
      '/note-a.md': {
        content: '# Note A\nThe quokkaberry spread is new on the shelf.\n',
        encoding: 'utf8',
        mimeType: 'text/markdown',
        mtimeMs: 600,
      },
      '/note-b.md': {
        content: '# Note B\nquokkaberry jam sells out every weekend.\n',
        encoding: 'utf8',
        mimeType: 'text/markdown',
        mtimeMs: 500,
      },
      '/note-c.md': {
        content: '# Note C\nA quokka lives on Rottnest Island.\n',
        encoding: 'utf8',
        mimeType: 'text/markdown',
        mtimeMs: 400,
      },
      '/note-d.md': {
        content: '# Note D\nUnrelated store note.\n',
        encoding: 'utf8',
        mimeType: 'text/markdown',
        mtimeMs: 300,
      },
      '/note-e.md': {
        content: '# Note E\nAnother unrelated note.\n',
        encoding: 'utf8',
        mimeType: 'text/markdown',
        mtimeMs: 200,
      },
      '/note-f.md': {
        content: '# Note F\nNothing interesting here.\n',
        encoding: 'utf8',
        mimeType: 'text/markdown',
        mtimeMs: 100,
      },
    };
    const calls = { search: 0, get: 0, list: 0 };
    window.__kbCalls = calls;
    window.__WA_EXTRA_VFS_MOUNTS__ = {
      '/kb': {
        list: () => {
          calls.list += 1;
          return Promise.resolve(
            Object.entries(notes).map(([p, f]) => ({
              path: p,
              mimeType: f.mimeType,
              encoding: f.encoding,
              mtimeMs: f.mtimeMs,
              size: f.content.length,
            })),
          );
        },
        get: (rel: string) => {
          calls.get += 1;
          return Promise.resolve(notes[rel]);
        },
        search: () => {
          calls.search += 1;
          return Promise.resolve({
            exact: false,
            truncated: false,
            files: ['/note-a.md', '/note-b.md', '/note-c.md'].map((p) => ({
              path: p,
              mtimeMs: notes[p].mtimeMs,
            })),
          });
        },
      },
    };
  });

  await openPanel(page);
  const { reply, error } = await ask(page, 'Use search_files to find which notes in /kb mention quokkaberry.');
  console.log('[vfs-backend-search] reply:', JSON.stringify(reply));

  // Capture visual evidence before any assertion can fail the run.
  await page.screenshot({ path: path.join(ARTIFACTS, 'live-catstore-reply.png'), fullPage: false });

  const calls = await page.evaluate(
    () => window.__kbCalls ?? { search: 0, get: 0, list: 0 },
  );
  console.log('[vfs-backend-search] calls:', JSON.stringify(calls));

  expect(error).toBeNull();
  expect(calls.search).toBeGreaterThanOrEqual(1);
  expect(calls.list).toBe(0);
  expect(calls.get).toBe(3 * calls.search);

  expect(reply).toContain('note-a.md');
  expect(reply).toContain('note-b.md');
  expect(reply).not.toContain('note-c.md');
});
