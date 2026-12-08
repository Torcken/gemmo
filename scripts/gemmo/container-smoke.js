/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Verify the installed container artifact, non-root user and prebuilt PTY with networking disabled. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const runtime = process.env.GEMINI_SANDBOX ?? 'docker';
if (!['docker', 'podman'].includes(runtime))
  throw new Error('Container smoke requires docker or podman.');
const image = 'gemmo-sandbox:local';
const manifest = JSON.parse(
  fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);
const run = (args) =>
  execFileSync(runtime, ['run', '--rm', '--network', 'none', ...args], {
    encoding: 'utf8',
    timeout: 60_000,
  });
const version = run([image, '--version']).trim();
if (version !== manifest.version)
  throw new Error(
    `Container version ${version} differs from source ${manifest.version}.`,
  );
const checks = `
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const os = require('node:os');
  const root = '/usr/local/share/npm-global/lib/node_modules/gemmo';
  assert.notEqual(process.getuid(), 0, 'sandbox must run as non-root');
  fs.writeFileSync('/workspace/.gemmo-smoke', 'writable by node');
  fs.unlinkSync('/workspace/.gemmo-smoke');
  const pkg = require(root + '/package.json');
  assert.equal(pkg.name, 'gemmo');
  assert.equal(pkg.version, ${JSON.stringify(manifest.version)});
  for (const file of ['bundle/policies/read-only.toml', 'bundle/third_party/manifest.json', 'LICENSE', 'NOTICE']) assert(fs.existsSync(root + '/' + file), 'missing ' + file);
  assert(!fs.existsSync('/usr/local/share/npm-global/lib/node_modules/@gemmo'), 'workspace packages must not ship');
  assert(!fs.existsSync(root + '/node_modules/@google/genai'), 'Google runtime SDK must not ship');
  for (const addresses of Object.values(os.networkInterfaces())) for (const address of addresses) assert(address.internal, 'network none must expose only loopback');
  const pty = require(root + '/node_modules/@lydell/node-pty');
  const terminal = pty.spawn('/bin/sh', ['-c', 'printf gemmo-pty-ok'], { name: 'xterm', cols: 80, rows: 24, cwd: '/tmp', env: process.env });
  let output = '';
  const timeout = setTimeout(() => { terminal.kill(); process.exit(1); }, 5000);
  terminal.onData(chunk => output += chunk);
  terminal.onExit(({ exitCode }) => { clearTimeout(timeout); assert.equal(exitCode, 0); assert(output.includes('gemmo-pty-ok')); });
`;
run(['--entrypoint', 'node', image, '-e', checks]);
console.log(
  `Container ${version}: non-root, loopback-only, legal assets and PTY passed.`,
);
