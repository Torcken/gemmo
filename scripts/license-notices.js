/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Preserve installed dependencies' license/notice texts in bundles.
 * Build metadata selects components, including embedded browser/worker inputs.
 * Missing attribution text fails the build instead of substituting an SPDX name.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const LEGAL_FILE =
  /(?:^|[._-])(?:licen[cs]e|copying|notice|copyright|third[-_ ]party)(?:$|[._ -])/i;

function legalFiles(directory, relative = '') {
  return fs
    .readdirSync(path.join(directory, relative), { withFileTypes: true })
    .flatMap((entry) => {
      const name = path.join(relative, entry.name);
      if (entry.isDirectory() && !['node_modules', '.git'].includes(entry.name))
        return legalFiles(directory, name);
      return entry.isFile() && LEGAL_FILE.test(entry.name)
        ? [
            {
              name: name.split(path.sep).join('/'),
              text: fs.readFileSync(path.join(directory, name), 'utf8'),
            },
          ]
        : [];
    });
}

/** Collect original legal texts for npm packages referenced by esbuild inputs. */
export function collectLicenseNotices(metafile, root, options = {}) {
  const packages = new Map();
  const missing = new Set();
  const fallbackDirectory =
    options.fallbackDirectory ??
    fileURLToPath(new URL('../third_party/', import.meta.url));
  const registryFile = path.join(fallbackDirectory, 'licenses.json');
  const fallbacks = fs.existsSync(registryFile)
    ? JSON.parse(fs.readFileSync(registryFile, 'utf8'))
    : {};
  for (const input of Object.keys(metafile.inputs)) {
    // esbuild's WASM plugins use namespace-prefixed filesystem paths.
    const filename = input.replace(
      /^[a-z][a-z-]+:(?=\/|[A-Za-z]:|node_modules\/)/i,
      '',
    );
    if (!filename.replaceAll('\\', '/').split('/').includes('node_modules'))
      continue;
    let directory = path.dirname(path.resolve(root, filename));
    let manifest;
    while (true) {
      if (path.basename(directory) === 'node_modules')
        throw new Error(`Cannot identify bundled dependency: ${input}`);
      const candidate = path.join(directory, 'package.json');
      if (fs.existsSync(candidate)) {
        const value = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        // Some packages put a type-only package.json in dist/esm/.
        if (value.name && value.version) {
          manifest = value;
          break;
        }
      }
      const parent = path.dirname(directory);
      if (parent === directory)
        throw new Error(`Cannot identify bundled dependency: ${input}`);
      directory = parent;
    }
    if (packages.has(directory)) continue;
    const files = legalFiles(directory).sort((a, b) =>
      a.name.localeCompare(b.name, 'en'),
    );
    const fallback = fallbacks[`${manifest.name}@${manifest.version}`];
    // Reviewed supplements also preserve extra licenses in dual-licensed
    // packages and attribution statements that only exist in README files.
    if (fallback) {
      for (const file of fallback.files ?? [fallback.file]) {
        files.push({
          name: file,
          text: fs.readFileSync(path.join(fallbackDirectory, file), 'utf8'),
        });
      }
      for (const file of fallback.installedFiles ?? []) {
        files.push({
          name: file,
          text: fs.readFileSync(path.join(directory, file), 'utf8'),
        });
      }
    }
    if (files.some((file) => !file.text.trim()))
      throw new Error(
        `Empty legal text for ${manifest.name}@${manifest.version}`,
      );
    if (
      !files.some((file) =>
        /(?:^|[/._-])(?:licen[cs]e|copying)(?:$|[._ -])/i.test(file.name),
      )
    ) {
      if (!fallback) {
        missing.add(`${manifest.name}@${manifest.version}`);
        continue;
      }
    }
    packages.set(directory, {
      name: manifest.name,
      version: manifest.version,
      license:
        manifest.license ?? manifest.licenses ?? 'See included license text',
      files,
      ...(fallbacks[`${manifest.name}@${manifest.version}`]
        ? {
            licenseSource:
              fallbacks[`${manifest.name}@${manifest.version}`].source,
          }
        : {}),
    });
  }
  if (missing.size)
    throw new Error(
      `Missing license text for ${[...missing].sort().join(', ')}`,
    );
  return [...packages.values()];
}

/** Write a deterministic, readable notice bundle and a machine-checkable index. */
export function writeLicenseNotices(directory, groups) {
  const unique = new Map();
  for (const entry of groups.flat()) {
    const key = JSON.stringify(entry);
    unique.set(key, entry);
  }
  const entries = [...unique.values()].sort((a, b) =>
    `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`, 'en'),
  );
  if (!entries.length)
    throw new Error('No bundled dependency license notices collected');
  const sections = entries.map((entry) =>
    [
      `${entry.name}@${entry.version}`,
      `Declared license: ${JSON.stringify(entry.license)}`,
      ...entry.files.map((file) => `\n--- ${file.name} ---\n${file.text}`),
    ].join('\n'),
  );
  const text = `Third-party notices for Gemmo\n\nOriginal license and attribution texts for bundled npm components.\nExternal optional packages retain their own licenses in their installed distributions.\n\n${sections.join('\n\n' + '='.repeat(72) + '\n\n')}\n`;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'THIRD_PARTY_NOTICES.txt'), text);
  fs.writeFileSync(
    path.join(directory, 'manifest.json'),
    JSON.stringify(
      {
        formatVersion: 1,
        noticesSha256: createHash('sha256').update(text).digest('hex'),
        packages: entries.map((entry) => ({
          name: entry.name,
          version: entry.version,
          license: entry.license,
          ...(entry.licenseSource
            ? { licenseSource: entry.licenseSource }
            : {}),
          files: entry.files.map((file) => ({
            name: file.name,
            sha256: createHash('sha256').update(file.text).digest('hex'),
          })),
        })),
      },
      null,
      2,
    ) + '\n',
  );
  return entries.length;
}
