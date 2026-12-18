import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readLoungeSticker } from '../packages/server/src/adapters/lounge-stickers.js';
import { bootStudioServer } from '../packages/server/src/index.js';

let root: string;
let directory: string;
let studio: Awaited<ReturnType<typeof bootStudioServer>> | undefined;

// One-pixel GIF with a comment to distinguish otherwise identical fixtures.
const gif = (label: string) => Buffer.concat([
  Buffer.from('47494638396101000100800000000000ffffff21fe','hex'),
  Buffer.from([label.length]), Buffer.from(label),
  Buffer.from('002c00000000010001000002024401003b','hex'),
]);
const params = (action: string, target: string, supervisor = '') =>
  new URLSearchParams({ action, target, supervisor });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-stickers-'));
  directory = path.join(root, 'AI Agent');
  await fs.mkdir(directory);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  try {
    await studio?.shutdown();
  } finally {
    studio = undefined;
    await fs.rm(root, { recursive: true, force: true });
  }
});

describe('local lounge stickers', () => {
  it('matches wardrobe variants by character and uses the requested supervisor direction', async () => {
    await Promise.all([
      fs.writeFile(path.join(directory, 'gpt鞭策大肥鱼.gif'), gif('forward')),
      fs.writeFile(path.join(directory, '大肥鱼鞭策GPT.gif'), gif('reverse')),
      fs.writeFile(path.join(directory, '敲打GPT.gif'), gif('nudge')),
      fs.writeFile(path.join(directory, '摸头大肥鱼.gif'), gif('pat')),
      fs.writeFile(path.join(directory, '大肥鱼跳舞.gif'), gif('dance')),
      fs.writeFile(path.join(directory, '大肥鱼睡觉.gif'), gif('nap')),
    ]);
    expect((await readLoungeSticker(params('supervise', 'deepseek-hoodie', 'gpt-astra'), directory))?.data).toEqual(gif('forward'));
    expect((await readLoungeSticker(params('supervise', 'gpt', 'deepseek'), directory))?.data).toEqual(gif('reverse'));
    expect(await readLoungeSticker(params('supervise', 'gpt'), directory)).toBeNull();
    expect(await readLoungeSticker(params('supervise', 'gpt', 'claude'), directory)).toBeNull();
    expect((await readLoungeSticker(params('nudge', 'gpt'), directory))?.data).toEqual(gif('nudge'));
    expect((await readLoungeSticker(params('pat', 'deepseek'), directory))?.data).toEqual(gif('pat'));
    expect((await readLoungeSticker(params('dance', 'deepseek'), directory))?.data).toEqual(gif('dance'));
    expect(await readLoungeSticker(params('dance', 'claude'), directory)).toBeNull();
    expect((await readLoungeSticker(new URLSearchParams({
      action: 'catch', target: 'deepseek', kind: 'nap',
    }), directory))?.data).toEqual(gif('nap'));
  });

  it('skips truncated GIFs in favor of a valid local PNG', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    await fs.writeFile(path.join(directory,'敲打GPT.gif'),gif('cut').subarray(0,-4));
    await fs.writeFile(path.join(directory,'敲打GPT.png'),png);
    expect(await readLoungeSticker(params('nudge','gpt'),directory)).toEqual({mime:'image/png',data:png});
  });

  it('ignores nested files, invalid image bytes, unsupported formats, and path-shaped identities', async () => {
    await fs.mkdir(path.join(directory, 'nested'));
    await Promise.all([
      fs.writeFile(path.join(directory, '敲打GPT.gif'), '<html>secret</html>'),
      fs.writeFile(path.join(directory, '敲打GPT.svg'), '<svg/>'),
      fs.writeFile(path.join(directory, 'nested', '敲打GPT.gif'), gif('nested')),
      fs.writeFile(path.join(root, '敲打GPT.gif'), gif('outside')),
    ]);
    expect(await readLoungeSticker(params('nudge', 'gpt'), directory)).toBeNull();
    expect(await readLoungeSticker(params('nudge', '../gpt'), directory)).toBeNull();
    expect(await readLoungeSticker(params('nudge', 'gpt'), path.join(root, 'missing'))).toBeNull();
  });

  it('rejects linked assets outside the folder', async () => {
    const outside = path.join(root, 'private.gif');
    await fs.writeFile(outside, gif('private'));
    await fs.link(outside, path.join(directory, '摸头GPT.gif'));
    expect(await readLoungeSticker(params('pat', 'gpt'), directory)).toBeNull();

    try {
      await fs.symlink(outside, path.join(directory, '敲打GPT.gif'), 'file');
    } catch (error) {
      // Windows may require elevation or Developer Mode to create file symlinks.
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    }
    expect(await readLoungeSticker(params('nudge', 'gpt'), directory)).toBeNull();
  });

  it('serves only matching images to the Codex studio without listing or filename routes', async () => {
    vi.stubEnv('STUDIO_STICKER_DIR', directory);
    await fs.writeFile(path.join(directory, '敲打GPT.gif'), gif('selected'));
    studio = await bootStudioServer({
      port: 0,
      host: '127.0.0.1',
      edition: 'codex',
      dataDir: path.join(root, 'data'),
      codexSessionsDir: path.join(root, 'sessions'),
      processEnv: {},
    });
    const origin = `http://127.0.0.1:${studio.serverHandle.port}`;
    const expectedClip = '/api/lounge-stickers/clip?' + params('nudge', 'gpt');
    const clip = await fetch(origin + expectedClip);
    expect(clip.status).toBe(200);
    expect(clip.headers.get('content-type')).toBe('image/gif');
    expect(clip.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(Buffer.from(await clip.arrayBuffer())).toEqual(gif('selected'));
    const external = await fetch(origin + expectedClip, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(external.status).toBe(403);
    await external.text();

    for (const route of [
      '/api/lounge-stickers',
      '/api/lounge-stickers/file?name=' + encodeURIComponent('敲打GPT.gif'),
      '/api/lounge-stickers/clip?name=' + encodeURIComponent('../敲打GPT.gif'),
      '/api/lounge-stickers/clip?' + params('nudge', 'claude'),
    ]) {
      const response = await fetch(origin + route);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain(directory);
    }
  });
});
