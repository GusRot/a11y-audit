#!/usr/bin/env node

import { createProgram } from './program.js';
import {
  exitCodeFor,
  formatCliError,
  isSuccessfulCliExit,
} from './error-handling.js';

try {
  await createProgram().parseAsync();
} catch (error) {
  if (isSuccessfulCliExit(error)) {
    process.exitCode = 0;
  } else {
    process.exitCode = exitCodeFor(error);
    console.error(formatCliError(error));
  }
}
