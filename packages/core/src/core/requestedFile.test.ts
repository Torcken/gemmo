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
  announcesTargetRead,
  missingRequestedFileFollowUp,
  requestedCreationPath,
  requestedEditTarget,
  requestsChange,
} from './requestedFile.js';

describe('pending edit recovery', () => {
  it('distinguishes an explicit target from a reference in the request', () => {
    expect(requestedEditTarget('Task: Please update `lib/parser.py`.')).toEqual(
      {
        file: 'lib/parser.py',
        direct: true,
      },
    );
    expect(
      requestedEditTarget(
        'Requirements first: add to lib/api.go a public method.',
      ),
    ).toEqual({
      file: 'lib/api.go',
      direct: true,
    });
    expect(requestedEditTarget('Fix the bug described in notes.md.')).toEqual({
      file: 'notes.md',
      direct: false,
    });
    expect(
      requestedEditTarget(
        'Extend this reporting application. Add groupTotals to src/report.js and wire bin/report.js.',
      ),
    ).toEqual({
      file: 'src/report.js',
      direct: false,
    });
  });

  it.each([
    'Explain how to fix lib/api.go.',
    'Example: update lib/api.go.',
    'Task: change lib/api.go only after approval.',
    'Update lib/api.go. Do not edit `lib/api.go`.',
    'Update lib/api.go without changing the files.',
    'Update @request.txt.',
    'Change ../../private.txt.',
    'Change /tmp/private.txt.',
  ])('does not promote an ambiguous or restricted request: %s', (request) => {
    expect(requestedEditTarget(request)).toBeUndefined();
  });

  it.each([
    "Some of this project's tests are failing. Find the bug in src/ and fix it, then run the project's tests. Do not modify the tests.",
    'The build is broken; fix the error in the loader.',
    'Please add a --json flag to the CLI.',
  ])(
    'recognizes a change request without a literal file path: %s',
    (request) => {
      expect(requestsChange(request)).toBe(true);
    },
  );

  it.each([
    'Explain why the tests are failing.',
    'Show me how to fix the bug in src/.',
    'Review the failing test setup.',
    'Do not change anything; just describe the bug.',
    'What would happen if we edited the loader?',
    'Fix math.js. Do not edit math.js.',
    'Fix the bug described in @notes.txt.',
  ])('leaves explanatory or prohibited requests alone: %s', (request) => {
    expect(requestsChange(request)).toBe(false);
  });

  it('only recognizes a promise to inspect the exact target', () => {
    const target = 'lib/api.go';
    expect(
      announcesTargetRead(
        'Now I will read `lib/api.go` to find the insertion point.',
        target,
      ),
    ).toBe(true);
    expect(
      announcesTargetRead("I'll open lib/api.go.bak instead.", target),
    ).toBe(false);
    expect(announcesTargetRead('I will inspect lib/other.go.', target)).toBe(
      false,
    );
    expect(
      announcesTargetRead('I will read lib/api.go if you agree.', target),
    ).toBe(false);
    expect(announcesTargetRead('May I read lib/api.go?', target)).toBe(false);
  });
});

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
