/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Gemmo wordmarks for the startup header. Original artwork
 * (replaces the upstream Gemini logos, which are Google branding). Variants
 * are chosen by terminal width in Header.tsx.
 */

export const longAsciiLogo = `
▄▀▀▀  █▀▀▀  █▄ ▄█  █▄ ▄█  ▄▀▀▄
█     █     █ ▀ █  █ ▀ █  █  █
█ ▀█  █▀▀   █   █  █   █  █  █
█  █  █     █   █  █   █  █  █
▀▄▄▀  ▀▀▀▀  ▀   ▀  ▀   ▀   ▀▀
`;

export const shortAsciiLogo = `
▄▀▀▀ █▀▀▀ █▄ ▄█ █▄ ▄█ ▄▀▀▄
█    █    █ ▀ █ █ ▀ █ █  █
█ ▀█ █▀▀  █   █ █   █ █  █
█  █ █    █   █ █   █ █  █
▀▄▄▀ ▀▀▀▀ ▀   ▀ ▀   ▀  ▀▀
`;

export const tinyAsciiLogo = `
▄▀▀▀
█
█ ▀█
█  █
▀▄▄▀
`;

// Compact 3-row wordmark (G monogram followed by EMMO), used by the app
// header where vertical space is limited.
export const compactAsciiLogo = `
▄▀▀▀▄ █▀▀▀ █▄ ▄█ █▄ ▄█ ▄▀▀▄
█  ▄▄ █▄▄  █ ▀ █ █ ▀ █ █  █
▀▄▄▄▀ █▄▄▄ ▀   ▀ ▀   ▀ ▀▄▄▀
`;

export const shortAsciiLogoCompactText = compactAsciiLogo;

export const longAsciiLogoCompactText = compactAsciiLogo;

export const tinyAsciiLogoCompactText = tinyAsciiLogo;
