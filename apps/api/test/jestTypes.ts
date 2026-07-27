/**
 * Aliases of the legacy `@types/jest` GLOBAL namespace types. Importable from
 * modules where `import { jest } from "@jest/globals"` shadows the global
 * `jest` namespace (the @jest/globals `jest` object does not carry these
 * legacy helper types). This file must NOT import from "@jest/globals".
 */
export type SpyInstance = jest.SpyInstance;
export type FunctionPropertyNames<T> = jest.FunctionPropertyNames<T>;
