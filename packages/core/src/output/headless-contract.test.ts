/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Versioned wire envelopes are checked against the shipped schema. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';
import { JsonFormatter } from './json-formatter.js';
import { StreamJsonFormatter } from './stream-json-formatter.js';
import { JsonStreamEventType, type JsonStreamEvent } from './types.js';

it('validates JSON and every stream event kind; rejects missing/unsupported versions', () => {
  const schema = JSON.parse(
    fs.readFileSync(
      fileURLToPath(
        new URL(
          '../../../../schemas/headless-output.schema.json',
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  );
  const validate = new Ajv2020({ strict: false }).compile(schema);
  expect(
    validate(JSON.parse(new JsonFormatter().format('session', 'answer'))),
  ).toBe(true);
  expect(
    validate(JSON.parse(new JsonFormatter().formatError(new Error('bad')))),
  ).toBe(true);
  const timestamp = new Date(0).toISOString();
  const events: JsonStreamEvent[] = [
    {
      type: JsonStreamEventType.INIT,
      timestamp,
      session_id: 's',
      model: 'gemma4:12b',
    },
    {
      type: JsonStreamEventType.MESSAGE,
      timestamp,
      role: 'assistant',
      content: 'ok',
    },
    {
      type: JsonStreamEventType.TOOL_USE,
      timestamp,
      tool_name: 'read_file',
      tool_id: 't',
      parameters: {},
    },
    {
      type: JsonStreamEventType.TOOL_RESULT,
      timestamp,
      tool_id: 't',
      status: 'success',
    },
    {
      type: JsonStreamEventType.ERROR,
      timestamp,
      severity: 'error',
      message: 'bad',
    },
    {
      type: JsonStreamEventType.RESULT,
      timestamp,
      status: 'error',
      error: { type: 'bad', message: 'failed' },
    },
  ];
  const formatter = new StreamJsonFormatter();
  for (const event of events)
    expect(validate(JSON.parse(formatter.formatEvent(event)))).toBe(true);
  expect(validate({ response: 'no version' })).toBe(false);
  expect(validate({ schema_version: 2 })).toBe(false);
  expect(validate({ schema_version: 1, type: 'tool_use', timestamp })).toBe(
    false,
  );
});
