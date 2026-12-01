/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview CLI beta gate: exit 0 pass, 1 unmet gate, 2 invalid input. */

import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { checkAcceptance, type AcceptanceReport } from './acceptance.js';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { model: { type: 'string', default: 'gemma4:12b,gemma4:e4b' } },
  });
  if (positionals.length !== 1) {
    throw new Error(
      'Usage: npm run eval:gemmo:check -- report.json [--model tag,...]',
    );
  }
  const report = JSON.parse(
    fs.readFileSync(positionals[0], 'utf8'),
  ) as AcceptanceReport;
  const verdict = checkAcceptance(
    report,
    values.model
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`);
  process.exitCode = verdict.pass ? 0 : 1;
} catch (error) {
  process.stderr.write(
    `eval gate: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 2;
}
