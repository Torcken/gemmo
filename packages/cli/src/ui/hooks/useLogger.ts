/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { Logger, type Config } from '@gemmo/core';

/**
 * Hook to manage the logger instance.
 */
export const useLogger = (config: Config): Logger | null => {
  const [logger, setLogger] = useState<Logger | null>(null);

  useEffect(() => {
    // Gemmo: only owner-controlled settings can opt out of stored-history redaction.
    const newLogger = new Logger(
      config.getSessionId(),
      config.storage,
      config.getRedactTranscripts?.() ?? true,
    );

    /**
     * Start async initialization, no need to await. Using await slows down the
     * time from launch to see the gemini-cli prompt and it's better to not save
     * messages than for the cli to hanging waiting for the logger to loading.
     */
    newLogger
      .initialize()
      .then(() => setLogger(newLogger))
      .catch(() => {});
  }, [config]);

  return logger;
};
