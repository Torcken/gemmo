/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** Conservative recovery must preserve explicit no-edit and path constraints. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  missingRequestedFileFollowUp,
  requestedCreationPath,
} from './requestedFile.js';

describe('direct file creation recovery', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-requested-file-'));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  it('recognizes literal file requests without relying on fixture names', () => {
    expect(
      requestedCreationPath('Create src/parser.py with a parse() function.'),
    ).toBe('src/parser.py');
    expect(
      requestedCreationPath('Please create the file `docs/guide.md`.'),
    ).toBe('docs/guide.md');
    expect(
      requestedCreationPath('Create a file named "test.js" using node:test.'),
    ).toBe('test.js');
  });
  it.each([
    'How do I create src/parser.py?',
    'Create src/parser.py but show code only.',
    'Create src/parser.py but just show me its contents.',
    'Create src/parser.py to demonstrate the approach.',
    'Create src/parser.py without writing files.',
    'Create src/parser.py as a hypothetical example.',
    'Create src/parser.py; do not edit anything.',
    'Create ../../private.txt',
    'Create /tmp/private.txt',
    'Create a function to parse dates.',
  ])(
    'leaves ambiguous, explanatory or prohibited requests alone: %s',
    (prompt) => {
      expect(requestedCreationPath(prompt)).toBeUndefined();
    },
  );
  it('reminds only for an absent permitted workspace file', () => {
    const canWrite = vi.fn().mockReturnValue(true);
    const reminder = missingRequestedFileFollowUp(
      'src/parser.py',
      root,
      canWrite,
    );
    expect(reminder).toContain('respecting all approvals');
    expect(reminder).toContain('textual or XML imitation of a tool call');
    expect(canWrite).toHaveBeenCalledWith(path.join(root, 'src/parser.py'));
    fs.writeFileSync(path.join(root, 'parser.py'), 'existing');
    expect(
      missingRequestedFileFollowUp('parser.py', root, canWrite),
    ).toBeUndefined();
  });
  it('does not probe a rejected or escaped path', () => {
    const probe = vi.spyOn(fs, 'lstatSync');
    expect(
      missingRequestedFileFollowUp('private.json', root, () => false),
    ).toBeUndefined();
    expect(
      missingRequestedFileFollowUp('../private.json', root, () => true),
    ).toBeUndefined();
    expect(probe).not.toHaveBeenCalled();
    probe.mockRestore();
  });
  it('leaves broken symlinks alone', () => {
    fs.symlinkSync('missing-target', path.join(root, 'link.txt'));
    expect(
      missingRequestedFileFollowUp('link.txt', root, () => true),
    ).toBeUndefined();
  });
});
