import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const begin = '<!-- codex-studio:begin -->';
const end = '<!-- codex-studio:end -->';
const legacyTrigger = '在 Windows Codex 桌面端，每次用户任务开始时，主 Agent 先按用户级 $codex-studio 技能启动工作室并用 open_in_codex 在当前对话右侧打开。仅在交互式桌面且有该工具时执行。子 Agent、自动化、用户要求关闭或不打开时跳过。面板失败不阻塞原任务。';
const launcher = path.join(root, 'scripts', 'start.ps1').replaceAll("'", "''");
function desktopTrigger(script) {
  return `仅 Windows 桌面交互主对话首轮，有 open_in_codex 且未打开下述页面时，静默执行 powershell.exe -NoProfile -File '${script}' -CodexDesktop，成功后用 open_in_codex 在右侧打开 http://127.0.0.1:4319/ 。用户要求关闭或不打开时跳过。失败或排队不重试，不播报。`;
}
const owned = '<!-- ai-agent-studio:managed-skill -->';

function read(file) {
  if (!fs.existsSync(file)) return '';
  if (!fs.lstatSync(file).isFile()) throw new Error('Expected a regular file: ' + file);
  const bytes = fs.readFileSync(file);
  const text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes) || text.includes('\0')) throw new Error('Expected UTF-8: ' + file);
  return text;
}

function update(file, before, after) {
  if (before === after) return;
  if (read(file) !== before) throw new Error('File changed during setup: ' + file);
  if (before) fs.copyFileSync(file, file + '.studio-' + randomUUID() + '.bak', fs.constants.COPYFILE_EXCL);
  const next = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(next, after, { flag: 'wx', mode: 0o600 });
  try {
    fs.renameSync(next, file);
  } finally {
    if (fs.existsSync(next)) fs.unlinkSync(next);
  }
}

function planInstructions(agents, enable, previousLauncher) {
  const current = read(agents);
  const nl = current.includes('\r\n') ? '\r\n' : '\n';
  const blockFor = trigger => [begin, trigger, end, ''].join(nl);
  const block = blockFor(desktopTrigger(launcher));
  const known = [block, blockFor(legacyTrigger)];
  if (previousLauncher) known.push(blockFor(desktopTrigger(previousLauncher)));
  const existing = known.find(candidate => current.includes(candidate));
  const hasBlock = current.includes(begin) || current.includes(end);
  if (hasBlock && (!existing || current.indexOf(begin) !== current.lastIndexOf(begin)
      || current.indexOf(end) !== current.lastIndexOf(end))) {
    throw new Error('Studio instructions edited or duplicated. Preserving ' + agents);
  }
  const next = enable
    ? (existing ? current.replace(existing, () => block) : current + nl + block)
    : existing ? current.replace(nl + existing, '').replace(existing, '') : current;
  return () => update(agents, current, next);
}

export function configureStudioSkill(action, userHome, codexHome) {
  if (!['install', 'uninstall'].includes(action)) throw new Error('Use install or uninstall.');
  const install = action === 'install';
  const skillDir = path.join(userHome, '.agents', 'skills', 'codex-studio');
  const skill = path.join(skillDir, 'SKILL.md');
  const override = path.join(codexHome, 'AGENTS.override.md');
  const standard = path.join(codexHome, 'AGENTS.md');
  const agents = read(override).trim() ? override : standard;
  const previous = read(skill);
  if (fs.existsSync(skill) && !previous.includes(owned)) throw new Error('Another skill owns ' + skill);
  // An override may appear between installation and removal. Validate both before writing.
  // A moved checkout can replace the exact command installed from its previous location.
  const previousLauncher = previous.match(/^ +powershell\.exe -NoProfile -File '(.+)' -CodexDesktop\r?$/m)?.[1];
  const plans = [standard, override].map(file => planInstructions(file, install && file === agents, previousLauncher));
  if (install) {
    const template = read(path.join(root, 'plugin', 'codex-studio', 'SKILL.md'));
    if (!template.includes(owned)) throw new Error('Missing Studio skill template');
    const body = template.replace('__STUDIO_START_PS1__', () => launcher);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.mkdirSync(codexHome, { recursive: true });
    update(skill, previous, body);
  }
  for (const apply of plans) apply();
  if (!install && previous) fs.renameSync(skill, skill + '.studio-' + randomUUID() + '.bak');
  return { skill, agents };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const home = os.homedir();
  const result = configureStudioSkill(process.argv[2], home, process.env.CODEX_HOME || path.join(home, '.codex'));
  console.log('Studio skill ' + process.argv[2] + ' complete.', result);
}
