import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ALIASES: Record<string, string[]> = {
  claude: ['claude', '克劳德'],
  deepseek: ['deepseek', '大肥鱼', '肥鱼', '鲸鱼'],
  gpt: ['gpt', 'chatgpt'],
  gemini: ['gemini', '双子'],
  glm: ['glm', '智谱'],
  grok: ['grok'],
  qwen: ['qwen', '千问', '通义'],
  kimi: ['kimi'],
  doubao: ['doubao', '豆包'],
  minimax: ['minimax'],
};

const FORMATS: ReadonlyMap<string, { mime: string; priority: number; valid: (data: Buffer) => boolean }> = new Map([
  ['.gif', { mime: 'image/gif', priority: 3, valid: data =>
    data.length >= 29 && /^GIF8[79]a$/.test(data.toString('latin1', 0, 6)) &&
    data.readUInt16LE(6) > 0 && data.readUInt16LE(8) > 0 && data.at(-1) === 0x3b && data.includes(0x2c,13) }],
  ['.webp', { mime: 'image/webp', priority: 2, valid: data =>
    data.length >= 20 && data.readUInt32LE(4) + 8 === data.length && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' }],
  ['.png', { mime: 'image/png', priority: 1, valid: data =>
    data.length >= 45 && data.toString('ascii',12,16) === 'IHDR' && data.toString('ascii',data.length-8,data.length-4) === 'IEND' &&
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ['.jpg', { mime: 'image/jpeg', priority: 0, valid: data =>
      data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff && data.at(-2) === 0xff && data.at(-1) === 0xd9,
  }],
]);
const MAX_STICKER_BYTES = 10 * 1024 * 1024;

function aliases(id: string | null): string[] {
  if (!id || !/^[a-z]+(?:-[a-z]+)?$/.test(id)) return [];
  const base = id.split('-')[0];
  return Object.hasOwn(ALIASES, base) ? ALIASES[base] : [];
}

function wantedStems(query: URLSearchParams): Set<string> {
  const stems = new Set<string>();
  const target = aliases(query.get('target'));
  const action = query.get('action');
  const kind = query.get('kind');
  const supervisor = aliases(query.get('supervisor'));
  for (const name of target) {
    if (action === 'supervise') {
      for (const actor of supervisor) {
        stems.add(actor + '鞭策' + name);
        stems.add(actor + '督促' + name);
        stems.add(actor + 'whip' + name);
      }
    } else if (action === 'nudge') {
      stems.add('敲打' + name);
      stems.add('bonk' + name);
    } else if (action === 'pat') {
      stems.add('摸头' + name);
      stems.add(name + '摸头');
      stems.add('pat' + name);
      stems.add('coax' + name);
    } else if (action === 'dance' || (action === 'catch' && kind === 'dance')) {
      stems.add(name + '跳舞');
      stems.add(name + 'dance');
      stems.add(name + '泡面舞');
    } else if (action === 'catch' && kind === 'nap') {
      stems.add(name + '睡觉');
      stems.add(name + 'sleep');
    } else if (action === 'catch' && kind === 'coffee') {
      stems.add(name + '喝咖啡');
      stems.add(name + 'coffee');
    }
  }
  if (stems.size && (action === 'dance' || (action === 'catch' && kind === 'dance'))) {
    if (target.includes('claude')) stems.add('6cabd19ef7d4a6f76449cb429e7f41743546316');
    if (target.includes('deepseek')) stems.add('ce56ecb8665d31d5a89a35a435f0b40c3546316');
  }
  return stems;
}

/**
 * Returns one recognized image, with no lookup by filename and no public directory listing.
 * Only direct regular files in the configured folder are eligible.
 */
export async function readLoungeSticker(
  query: URLSearchParams,
  directory = process.env.STUDIO_STICKER_DIR?.trim() || path.join(os.homedir(), 'Pictures', 'AI Agent'),
): Promise<{ mime: string; data: Buffer } | null> {
  const stems = wantedStems(query);
  if (!stems.size) return null;

  try {
    const root = await fs.realpath(directory);
    const entries = await fs.readdir(root, { withFileTypes: true });
    const candidates = entries.flatMap(entry => {
      if (!entry.isFile() || /[\\/:]/.test(entry.name)) return [];
      const extension = path.extname(entry.name);
      const normalizedExtension = extension.toLowerCase();
      const format = FORMATS.get(normalizedExtension === '.jpeg' ? '.jpg' : normalizedExtension);
      const stem = path.basename(entry.name, extension).toLowerCase().replace(/[\s_-]+/g, '');
      return format && stems.has(stem) ? [{ name: entry.name, format }] : [];
    }).sort((a, b) => b.format.priority - a.format.priority || a.name.localeCompare(b.name));

    for (const { name, format } of candidates) {
      try {
        const candidate = path.join(root, name);
        const before = await fs.lstat(candidate);
        if (!before.isFile() || before.nlink !== 1 || before.size <= 0 || before.size > MAX_STICKER_BYTES) continue;
        const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
        const handle = await fs.open(candidate, flags);
        try {
          const actual = await handle.stat();
          const file = await fs.realpath(candidate);
          if (!actual.isFile() || actual.nlink !== 1 || actual.ino !== before.ino || actual.dev !== before.dev ||
              actual.size !== before.size || path.relative(root, file) !== name) continue;
          const buffer = Buffer.alloc(actual.size);
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
          const data = buffer.subarray(0, bytesRead);
          if (bytesRead === buffer.length && format.valid(data)) return { mime: format.mime, data };
        } finally {
          await handle.close();
        }
      } catch {
        // The optional file may be unreadable or have changed since discovery.
      }
    }
  } catch {
    // Missing or unreadable sticker folders use the studio's bundled art.
  }
  return null;
}
