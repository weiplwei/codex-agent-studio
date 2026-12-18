import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStudioSkill } from '../scripts/codex-skill.mjs';

const begin = '<!-- codex-studio:begin -->';
const end = '<!-- codex-studio:end -->';
const launcher = fileURLToPath(new URL('../scripts/start.ps1', import.meta.url)).replaceAll("'", "''");
let fixture: string;
let userHome: string;
let codexHome: string;
let agents: string;
let skill: string;

beforeEach(() => {
  fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-skill-'));
  userHome = path.join(fixture, 'home');
  codexHome = path.join(fixture, 'custom-codex');
  agents = path.join(codexHome, 'AGENTS.md');
  skill = path.join(userHome, '.agents', 'skills', 'codex-studio', 'SKILL.md');
  fs.mkdirSync(codexHome);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(fixture, { recursive: true, force: true });
});

function backupContents(file: string) {
  const folder = path.dirname(file);
  return fs.readdirSync(folder)
    .filter(name => name.startsWith(path.basename(file) + '.studio-') && name.endsWith('.bak'))
    .map(name => fs.readFileSync(path.join(folder, name), 'utf8'));
}

describe('Codex Studio skill setup', () => {
  it('installs the launcher and desktop instructions once', () => {
    expect(configureStudioSkill('install', userHome, codexHome)).toEqual({ skill, agents });
    const instructions = fs.readFileSync(agents, 'utf8');
    const installedSkill = fs.readFileSync(skill, 'utf8');
    expect(instructions).toContain(begin);
    expect(instructions).toContain(end);
    expect(instructions).toContain('$codex-studio');
    expect(instructions).toContain('open_in_codex');
    expect(installedSkill).toMatch(/^---\r?\nname: codex-studio\r?\n/);
    expect(installedSkill).toContain(`powershell.exe -NoProfile -File '${launcher}' -CodexDesktop`);
    expect(installedSkill).not.toContain('__STUDIO_START_PS1__');

    configureStudioSkill('install', userHome, codexHome);
    expect(fs.readFileSync(agents, 'utf8')).toBe(instructions);
    expect(fs.readFileSync(skill, 'utf8')).toBe(installedSkill);
    expect(backupContents(agents)).toEqual([]);
    expect(backupContents(skill)).toEqual([]);
  });

  it('uses a nonempty override and preserves user instructions and backups on uninstall', () => {
    const override = path.join(codexHome, 'AGENTS.override.md');
    const defaultInstructions = 'Default instructions\n';
    const originalOverride = '# 我的设置\r\nKeep this line';
    const userAddition = '\r\nAdded after installation\r\n';
    fs.writeFileSync(agents, defaultInstructions);
    fs.writeFileSync(override, originalOverride);
    vi.spyOn(Date, 'now').mockReturnValue(1000);

    expect(configureStudioSkill('install', userHome, codexHome)).toEqual({ skill, agents: override });
    const installedSkill = fs.readFileSync(skill, 'utf8');
    const installedOverride = fs.readFileSync(override, 'utf8');
    expect(installedOverride.startsWith(originalOverride + '\r\n' + begin + '\r\n')).toBe(true);
    expect(installedOverride.endsWith('\r\n' + end + '\r\n')).toBe(true);
    expect(installedOverride.replaceAll('\r\n', '')).not.toContain('\n');
    expect(backupContents(override)).toEqual([originalOverride]);
    fs.appendFileSync(override, userAddition);

    expect(configureStudioSkill('uninstall', userHome, codexHome)).toEqual({ skill, agents: override });
    const restored = fs.readFileSync(override, 'utf8');
    expect(restored).toBe(originalOverride + userAddition);
    expect(fs.readFileSync(agents, 'utf8')).toBe(defaultInstructions);
    expect(fs.existsSync(skill)).toBe(false);
    expect(backupContents(skill)).toEqual([installedSkill]);
    expect(backupContents(override).sort()).toEqual([originalOverride, installedOverride + userAddition].sort());

    configureStudioSkill('uninstall', userHome, codexHome);
    expect(fs.readFileSync(override, 'utf8')).toBe(restored);
    expect(backupContents(override)).toHaveLength(2);
    expect(backupContents(skill)).toEqual([installedSkill]);
  });

  it('uses the default instructions when the override contains only whitespace', () => {
    const override = path.join(codexHome, 'AGENTS.override.md');
    const whitespace = '  \r\n\t';
    fs.writeFileSync(override, whitespace);
    expect(configureStudioSkill('install', userHome, codexHome).agents).toBe(agents);
    expect(fs.readFileSync(agents, 'utf8')).toContain(begin);
    expect(fs.readFileSync(override, 'utf8')).toBe(whitespace);
  });

  it('removes the managed instructions when the user creates an override after installing', () => {
    const defaultInstructions = 'Default instructions\n';
    const override = path.join(codexHome, 'AGENTS.override.md');
    const overrideInstructions = 'My active instructions\n';
    fs.writeFileSync(agents, defaultInstructions);
    configureStudioSkill('install', userHome, codexHome);
    fs.writeFileSync(override, overrideInstructions);

    configureStudioSkill('uninstall', userHome, codexHome);
    expect(fs.existsSync(skill)).toBe(false);
    expect(fs.readFileSync(override, 'utf8')).toBe(overrideInstructions);
    expect(fs.readFileSync(agents, 'utf8')).toBe(defaultInstructions);
  });

  it.each(['install', 'uninstall'])('preserves a user-owned skill on %s', action => {
    const userSkill = '# A user-owned skill\n';
    const userInstructions = '# User preferences\n';
    fs.mkdirSync(path.dirname(skill), { recursive: true });
    fs.writeFileSync(skill, userSkill);
    fs.writeFileSync(agents, userInstructions);

    expect(() => configureStudioSkill(action, userHome, codexHome)).toThrow('Another skill owns');
    expect(fs.readFileSync(skill, 'utf8')).toBe(userSkill);
    expect(fs.readFileSync(agents, 'utf8')).toBe(userInstructions);
    expect(backupContents(agents)).toEqual([]);
    expect(backupContents(skill)).toEqual([]);
  });

  it.each([
    ['install', `${begin}\n`],
    ['uninstall', `${begin}\nUser-edited trigger\n${end}\n`],
    ['uninstall', `${begin}\n${begin}\n${end}\n`],
  ])('preserves conflicting instructions on %s', (action, instructions) => {
    configureStudioSkill('install', userHome, codexHome);
    const installedSkill = fs.readFileSync(skill, 'utf8');
    fs.writeFileSync(agents, instructions);

    expect(() => configureStudioSkill(action, userHome, codexHome)).toThrow('Studio instructions edited or duplicated');
    expect(fs.readFileSync(agents, 'utf8')).toBe(instructions);
    expect(fs.readFileSync(skill, 'utf8')).toBe(installedSkill);
    expect(backupContents(agents)).toEqual([]);
    expect(backupContents(skill)).toEqual([]);
  });

  it('rejects invalid UTF-8 before writing either configuration file', () => {
    const invalid = Buffer.from([0xff]);
    fs.writeFileSync(agents, invalid);
    expect(() => configureStudioSkill('install', userHome, codexHome)).toThrow('Expected UTF-8');
    expect(fs.readFileSync(agents)).toEqual(invalid);
    expect(fs.existsSync(skill)).toBe(false);
    expect(backupContents(agents)).toEqual([]);
  });
});
