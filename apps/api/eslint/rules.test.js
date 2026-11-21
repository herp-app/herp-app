import { describe, it } from 'node:test';
import tsParser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import noModuleGetInstance from './rules/noModuleGetInstance.js';
import noModuleState from './rules/noModuleState.js';

/**
 * @file Tests of the local eslint rules (`pnpm run test:lint-rules`). They run with the test
 * runner of node, because the rules are plain javascript outside `src`.
 */

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module' },
});

tester.run('herp/no-module-state', noModuleState, {
    valid: [
        // Constant tables: filled where they are declared.
        `const KINDS = new Set(['a', 'b']);`,
        `export const LABELS = new Map([['a', 'A']]);`,
        `const FIELDS = ['host', 'port'] as const;`,
        `const DEFAULTS = { size: 1 };`,
        // An empty container that is typed read-only or marked const is a constant too.
        `const NONE: ReadonlyArray<string> = [];`,
        `const NOTHING: ReadonlySet<string> = new Set();`,
        `const EMPTY: Readonly<Record<string, string>> = {};`,
        `const NO_NAMES: readonly string[] = [];`,
        `const EMPTY_LIST = [] as const;`,
        // State inside a function or a class is not module state.
        `function count() { let total = 0; const seen = new Set(); return total + seen.size; }`,
        `class Registry { private entries = new Map<string, string>(); }`,
        `export default class Service { private static instance: Service; }`,
        // A type declaration is not a value.
        `declare let injected: string;`,
    ],
    invalid: [
        { code: `let cached: string | undefined;`, errors: [{ messageId: 'mutableBinding', data: { kind: 'let', name: 'cached' } }] },
        { code: `export let counter = 0;`, errors: [{ messageId: 'mutableBinding' }] },
        { code: `var legacy = 1;`, errors: [{ messageId: 'mutableBinding', data: { kind: 'var', name: 'legacy' } }] },
        { code: `let a = 1, b = 2;`, errors: [{ messageId: 'mutableBinding' }, { messageId: 'mutableBinding' }] },
        { code: `const writesInFlight = new Map<string, Promise<void>>();`, errors: [{ messageId: 'emptyContainer', data: { name: 'writesInFlight' } }] },
        { code: `export const seen = new Set<string>();`, errors: [{ messageId: 'emptyContainer' }] },
        { code: `const cache = new WeakMap<object, string>();`, errors: [{ messageId: 'emptyContainer' }] },
        { code: `const marks = new WeakSet();`, errors: [{ messageId: 'emptyContainer' }] },
        { code: `const queue: Array<string> = [];`, errors: [{ messageId: 'emptyContainer', data: { name: 'queue' } }] },
        { code: `const registry: Record<string, string> = {};`, errors: [{ messageId: 'emptyContainer' }] },
        { code: `const list = [] as Array<string>;`, errors: [{ messageId: 'emptyContainer' }] },
        { code: `const table = {} satisfies Record<string, string>;`, errors: [{ messageId: 'emptyContainer' }] },
    ],
});

tester.run('herp/no-module-get-instance', noModuleGetInstance, {
    valid: [
        // Asked at call time.
        `function load() { return ConfigurationService.getInstance().getAll(); }`,
        `const load = () => ConfigurationService.getInstance();`,
        `class Flow { run() { return UserService.getInstance(); } }`,
        `class Flow { private users = UserService.getInstance(); }`,
        `export default class Flow { constructor() { this.users = UserService.getInstance(); } }`,
        // A definition registry on the allow list.
        { code: `const read = PermissionService.getInstance().createPermission('App', 'read');`, options: [{ allow: ['PermissionService'] }] },
        // Not the singleton accessor.
        `const value = registry.get('getInstance');`,
        `const instance = factory['getInstance']();`,
        `const made = factory[getInstance]();`,
    ],
    invalid: [
        { code: `const users = UserService.getInstance();`, errors: [{ messageId: 'moduleLevel', data: { name: 'UserService' } }] },
        { code: `export const all = ConfigurationService.getInstance().getAll();`, errors: [{ messageId: 'moduleLevel' }] },
        { code: `UserService.getInstance().init();`, errors: [{ messageId: 'moduleLevel' }] },
        { code: `class Flow { static users = UserService.getInstance(); }`, errors: [{ messageId: 'moduleLevel' }] },
        { code: `class Flow { static { UserService.getInstance(); } }`, errors: [{ messageId: 'moduleLevel' }] },
        { code: `const table = { users: UserService.getInstance() };`, errors: [{ messageId: 'moduleLevel' }] },
        // The allow list names classes, so another class still fails.
        { code: `const users = UserService.getInstance();`, options: [{ allow: ['PermissionService'] }], errors: [{ messageId: 'moduleLevel' }] },
    ],
});
