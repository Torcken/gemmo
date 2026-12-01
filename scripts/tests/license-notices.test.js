/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Attribution must survive aliases, nested versions and bundling. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('fs');
vi.unmock('node:fs');
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  collectLicenseNotices,
  writeLicenseNotices,
} from '../license-notices.js';

describe('bundled license notices', () => {
  let root;
  const write = (filename, text) => {
    const target = path.join(root, filename);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  function dependency(location, name, version = '1.0.0') {
    write(
      `${location}/package.json`,
      JSON.stringify({ name, version, license: 'MIT' }),
    );
    write(`${location}/index.js`, 'export const value = 1;');
    write(
      `${location}/LICENSE`,
      `MIT license text for ${name}\nCopyright Original Author\n`,
    );
    return `${location}/index.js`;
  }
  const metadata = (...inputs) => ({
    inputs: Object.fromEntries(inputs.map((input) => [input, {}])),
  });
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-licenses-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('retains full original license and NOTICE texts, deduplicating build inputs', () => {
    const input = dependency('node_modules/example', 'example');
    write('node_modules/example/NOTICE', 'Required upstream attribution\n');
    const entries = collectLicenseNotices(metadata(input, 'src/app.ts'), root);
    const output = path.join(root, 'output');
    expect(writeLicenseNotices(output, [entries, entries])).toBe(1);
    const text = fs.readFileSync(
      path.join(output, 'THIRD_PARTY_NOTICES.txt'),
      'utf8',
    );
    expect(text).toContain(
      'MIT license text for example\nCopyright Original Author\n',
    );
    expect(text).toContain('Required upstream attribution\n');
    const manifest = JSON.parse(
      fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'),
    );
    expect(manifest.packages).toHaveLength(1);
    expect(manifest.noticesSha256).toBe(
      createHash('sha256').update(text).digest('hex'),
    );
    expect(JSON.stringify(manifest)).not.toContain(root);
  });
  it('keeps distinct nested package versions and skips type-only manifests', () => {
    const first = dependency('node_modules/example', 'example');
    dependency('node_modules/parent/node_modules/example', 'example', '2.0.0');
    write(
      'node_modules/parent/node_modules/example/dist/package.json',
      '{"type":"module"}',
    );
    write('node_modules/parent/node_modules/example/dist/index.js', '');
    const entries = collectLicenseNotices(
      metadata(first, 'node_modules/parent/node_modules/example/dist/index.js'),
      root,
    );
    expect(entries.map((entry) => entry.version)).toEqual(['1.0.0', '2.0.0']);
  });
  it('uses the original package name behind an npm alias', () => {
    const input = dependency('node_modules/alias', '@original/component');
    expect(collectLicenseNotices(metadata(input), root)[0].name).toBe(
      '@original/component',
    );
  });
  it('includes namespace-prefixed WASM package paths', () => {
    dependency('node_modules/parser', 'parser');
    write('node_modules/parser/parser.wasm', '');
    const input = `wasm-embedded:${path.join(root, 'node_modules/parser/parser.wasm')}`;
    expect(collectLicenseNotices(metadata(input), root)[0].name).toBe('parser');
  });
  it('fails when SPDX metadata has no license text', () => {
    const input = dependency('node_modules/example', 'example');
    fs.unlinkSync(path.join(root, 'node_modules/example/LICENSE'));
    write('node_modules/example/NOTICE', 'Attribution alone is insufficient');
    expect(() => collectLicenseNotices(metadata(input), root)).toThrow(
      'Missing license text',
    );
  });
  it('does not silently ignore unidentifiable dependency inputs', () => {
    write('package.json', '{"name":"root-project","version":"1.0.0"}');
    expect(() =>
      collectLicenseNotices(metadata('node_modules/missing/index.js'), root),
    ).toThrow('Cannot identify bundled dependency');
  });
  it('pins supplements to an exact package version and preserves provenance', () => {
    const input = dependency('node_modules/example', 'example');
    fs.unlinkSync(path.join(root, 'node_modules/example/LICENSE'));
    write('legal/licenses/example.txt', 'Full original legal text');
    write(
      'legal/licenses.json',
      JSON.stringify({
        'example@1.0.0': {
          files: ['licenses/example.txt'],
          source: 'https://example.test/v1/LICENSE',
        },
      }),
    );
    const options = { fallbackDirectory: path.join(root, 'legal') };
    const entries = collectLicenseNotices(metadata(input), root, options);
    expect(entries[0].files[0].text).toBe('Full original legal text');
    expect(entries[0].licenseSource).toBe('https://example.test/v1/LICENSE');
    write(
      'node_modules/example/package.json',
      '{"name":"example","version":"2.0.0","license":"MIT"}',
    );
    expect(() => collectLicenseNotices(metadata(input), root, options)).toThrow(
      'Missing license text for example@2.0.0',
    );
  });
  it('preserves legal files next to prebundled code without absorbing nested dependencies', () => {
    const input = dependency('node_modules/example', 'example');
    write(
      'node_modules/example/dist/browser.js.LICENSE.txt',
      'Embedded upstream attributions',
    );
    write(
      'node_modules/example/node_modules/unrelated/LICENSE',
      'Must belong to its own component',
    );
    const files = collectLicenseNotices(metadata(input), root)[0].files;
    expect(
      files.some((file) => file.text === 'Embedded upstream attributions'),
    ).toBe(true);
    expect(files.some((file) => file.text.includes('Must belong'))).toBe(false);
  });
  it('rejects empty license texts', () => {
    const input = dependency('node_modules/example', 'example');
    write('node_modules/example/LICENSE', '');
    expect(() => collectLicenseNotices(metadata(input), root)).toThrow(
      'Empty legal text',
    );
  });
  it('refuses to publish an empty notice bundle', () => {
    expect(() => writeLicenseNotices(path.join(root, 'output'), [[]])).toThrow(
      'No bundled dependency',
    );
  });
  it('merges CLI, worker and embedded UI notices deterministically', () => {
    const a = collectLicenseNotices(
      metadata(dependency('node_modules/z-worker', 'z-worker')),
      root,
    );
    const b = collectLicenseNotices(
      metadata(dependency('node_modules/a-browser', 'a-browser')),
      root,
    );
    const first = path.join(root, 'first');
    const second = path.join(root, 'second');
    writeLicenseNotices(first, [a, b]);
    writeLicenseNotices(second, [b, a]);
    expect(
      fs.readFileSync(path.join(first, 'THIRD_PARTY_NOTICES.txt'), 'utf8'),
    ).toBe(
      fs.readFileSync(path.join(second, 'THIRD_PARTY_NOTICES.txt'), 'utf8'),
    );
  });
});
