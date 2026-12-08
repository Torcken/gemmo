/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Maps Gemmo's documented command spellings onto the
 * retained upstream flags, before yargs parses the command line:
 *
 *   gemmo run --prompt "..."     ->  --prompt "..."
 *   gemmo run "..."              ->  --prompt "..."
 *   gemmo sessions list          ->  --list-sessions
 *   gemmo sessions resume <id>   ->  --resume <id>
 *   gemmo sessions delete <id>   ->  --delete-session <id> --confirm-delete
 *   gemmo sessions delete <id> --yes -> --delete-session <id>
 *
 * Reusing the upstream code paths (instead of re-implementing session
 * storage) keeps one implementation of session loading, ordering and
 * deletion. Only the *first* positional token is inspected, so a prompt such
 * as `gemmo "run the tests"` is never rewritten. Global options may come
 * before the alias (`gemmo --debug run "..."`); they are kept as is.
 */

/**
 * Global options that take a value as the next token (with their short
 * aliases). `--worktree` and `--resume` accept an optional value; treating
 * them as value-taking is the safe reading: the next token is then never
 * mistaken for an alias.
 */
const VALUE_OPTIONS = new Set([
  '--model',
  '-m',
  '--prompt',
  '-p',
  '--prompt-interactive',
  '-i',
  '--worktree',
  '-w',
  '--approval-mode',
  '--policy',
  '--admin-policy',
  '--allowed-mcp-server-names',
  '--allowed-tools',
  '--extensions',
  '-e',
  '--resume',
  '-r',
  '--session-file',
  '--session-id',
  '--delete-session',
  '--include-directories',
  '--output-format',
  '-o',
  '--fake-responses',
  '--fake-responses-non-strict',
  '--record-responses',
]);

/** Recover the requested wire format even when startup fails before config exists. */
export function requestedHeadlessFormat(
  argv: readonly string[],
): 'json' | 'stream-json' | undefined {
  let format: 'json' | 'stream-json' | undefined;
  for (let i = 0; i < argv.length && argv[i] !== '--'; i++) {
    const [option, inlineValue] = argv[i].split('=', 2);
    if (option === '--output-format' || option === '-o') {
      const value = inlineValue ?? argv[++i];
      format = value === 'json' || value === 'stream-json' ? value : undefined;
    } else if (VALUE_OPTIONS.has(option) && inlineValue === undefined) i++;
  }
  return format;
}

/** Global boolean options that may precede an alias. */
const BOOLEAN_OPTIONS = new Set([
  '--debug',
  '-d',
  '--skip-trust',
  '--sandbox',
  '-s',
  '--yolo',
  '-y',
  '--acp',
  '--experimental-acp',
  '--list-extensions',
  '-l',
  '--list-sessions',
  '--confirm-delete',
  '--screen-reader',
  '--raw-output',
  '--accept-raw-output-risk',
]);

/** Options whose value is the user's prompt: an alias after them is text. */
const PROMPT_OPTIONS = new Set([
  '--prompt',
  '-p',
  '--prompt-interactive',
  '-i',
]);

/**
 * Gemmo: recognize only an explicit launch trust option before settings load.
 * Values, prompt text, subcommands and tokens after `--` cannot grant trust.
 * Ambiguous/unknown options fail closed rather than guessing their arity.
 */
export function requestedSessionTrust(
  rawArgv: readonly string[],
): boolean | undefined {
  const rewrite = rewriteGemmoAliases(rawArgv);
  if (rewrite.error) return undefined;
  const argv = rewrite.argv;
  let trust: boolean | undefined;
  const commands = new Set([
    'config',
    'doctor',
    'status',
    'models',
    'extensions',
    'skills',
    'hooks',
    'mcp',
  ]);
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') break;
    const equal = token.indexOf('=');
    const option = equal < 0 ? token : token.slice(0, equal);
    const value = equal < 0 ? undefined : token.slice(equal + 1);
    if (option === '--skip-trust' || option === '--no-skip-trust') {
      let flagValue = value;
      if (flagValue === undefined && ['true', 'false'].includes(argv[i + 1]))
        flagValue = argv[++i];
      if (
        flagValue !== undefined &&
        flagValue !== 'true' &&
        flagValue !== 'false'
      )
        return undefined;
      trust = option === '--no-skip-trust' ? false : flagValue !== 'false';
    } else if (VALUE_OPTIONS.has(option)) {
      if (
        value === undefined &&
        !(
          ['--worktree', '-w', '--resume', '-r'].includes(option) &&
          argv[i + 1]?.startsWith('-')
        )
      )
        i++;
    } else if (
      BOOLEAN_OPTIONS.has(option) ||
      ['--help', '-h', '--version', '-v', '--ignore-env'].includes(option)
    ) {
      if (value === undefined && ['true', 'false'].includes(argv[i + 1])) i++;
    } else if (/^-[^-].+/.test(token)) {
      // Short clusters may contain a prompt/value option. Its attached tail is
      // data, even when it spells a long trust flag.
      let known = true;
      for (let j = 1; j < token.length; j++) {
        const short = `-${token[j]}`;
        if (VALUE_OPTIONS.has(short)) {
          if (j === token.length - 1) i++;
          break;
        }
        if (!BOOLEAN_OPTIONS.has(short) && short !== '-h' && short !== '-v') {
          known = false;
          break;
        }
      }
      if (!known) return undefined;
    } else if (token.startsWith('-')) {
      return undefined;
    } else if (commands.has(token)) {
      return undefined;
    }
  }
  return trust;
}

/**
 * Returns the index of the first positional token, skipping the leading
 * global options, or -1 when there is none or when an unknown option (or a
 * prompt option) comes first. Unknown options stop the scan because their
 * arity is unknown: rewriting is skipped rather than guessed.
 */
function firstPositionalIndex(argv: readonly string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') return -1;
    if (!token.startsWith('-') || token === '-') return i;
    const name = token.split('=', 1)[0];
    if (PROMPT_OPTIONS.has(name)) return -1;
    if (token.includes('=')) {
      if (VALUE_OPTIONS.has(name) || BOOLEAN_OPTIONS.has(name)) continue;
      return -1;
    }
    if (VALUE_OPTIONS.has(token)) {
      i++;
      continue;
    }
    if (BOOLEAN_OPTIONS.has(token)) continue;
    return -1;
  }
  return -1;
}

/** Result of alias rewriting. */
export interface AliasRewrite {
  argv: string[];
  /** Usage error to print instead of running (exit code 2). */
  error?: string;
}

/**
 * Rewrites `rawArgv` (already stripped of `node` and the script path).
 */
export function rewriteGemmoAliases(rawArgv: readonly string[]): AliasRewrite {
  const index = firstPositionalIndex(rawArgv);
  if (index <= 0) {
    return rewriteAt(rawArgv);
  }
  const rewritten = rewriteAt(rawArgv.slice(index));
  return rewritten.error
    ? rewritten
    : { argv: [...rawArgv.slice(0, index), ...rewritten.argv] };
}

/** Rewrites an argument list whose first token may be an alias. */
function rewriteAt(rawArgv: readonly string[]): AliasRewrite {
  const [first, ...rest] = rawArgv;
  if (first === 'run') {
    if (
      rest.some(
        (a) => a === '--prompt' || a === '-p' || a.startsWith('--prompt='),
      )
    ) {
      return { argv: rest };
    }
    const positional = firstPositionalIndex(rest);
    if (positional === -1) {
      return {
        argv: [],
        error: 'Usage: gemmo run --prompt "<task>"  (or: gemmo run "<task>")',
      };
    }
    const copy = [...rest];
    const [prompt] = copy.splice(positional, 1);
    return { argv: ['--prompt', prompt, ...copy] };
  }

  if (first === 'sessions') {
    const [sub, ...args] = rest;
    switch (sub) {
      case undefined:
      case 'list':
        return { argv: ['--list-sessions', ...args] };
      case 'resume': {
        const [id, ...more] = args;
        return {
          argv:
            id && !id.startsWith('-')
              ? ['--resume', id, ...more]
              : ['--resume', 'latest', ...args],
        };
      }
      case 'delete': {
        const [id, ...more] = args;
        if (!id || id.startsWith('-')) {
          return {
            argv: [],
            error: 'Usage: gemmo sessions delete <id|index> [--yes]',
          };
        }
        const yes = more.includes('--yes') || more.includes('-y');
        const remaining = more.filter((a) => a !== '--yes' && a !== '-y');
        return {
          argv: [
            '--delete-session',
            id,
            ...(yes ? [] : ['--confirm-delete']),
            ...remaining,
          ],
        };
      }
      default:
        return {
          argv: [],
          error: `Unknown sessions command "${sub}". Use: list, resume <id>, delete <id>.`,
        };
    }
  }
  return { argv: [...rawArgv] };
}
