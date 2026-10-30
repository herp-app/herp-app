import type { IConfigTypeDescriptor } from './defineConfigType.js';

/**
 * @file The configuration types registered at startup, one descriptor each. Empty until the first
 * type moves onto the registry (Timeline, step 3): every central place still takes its legacy path.
 * Pure: imports only the descriptor files, which reach schemas and services lazily.
 */

export const BUILT_IN_CONFIG_TYPES: ReadonlyArray<IConfigTypeDescriptor> = [];
