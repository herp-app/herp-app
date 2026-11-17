import stylistic from '@stylistic/eslint-plugin';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import herp from './eslint/herpPlugin.js';

/**
 * @file The eslint configuration of the api (`pnpm run lint`).
 *
 * It has three parts:
 * 1. The checks tslint did before (braces, `===`, semicolons, spacing, no bitwise, ...), and an
 *    indentation of four spaces.
 * 2. `no-explicit-any`.
 * 3. The rules for new code of the multi-instance plan (notes/SAAS_MULTI_INSTANCE_PLAN.md,
 *    section 4): no state and no `getInstance()` at module level, server configuration only in
 *    `serverconfig/`, files only through the adapters, no raw `setInterval`.
 *
 * The spots that broke a rule when it was switched on are listed in `eslint-suppressions.json`.
 * They stay allowed, a new spot fails. When you fix a listed spot, run `pnpm run lint:prune`, so
 * the list gets shorter. Never add to the list by hand to get new code through.
 */

/** The singletons that may be asked at module level: they hold definitions, the same for every instance. */
const DEFINITION_REGISTRIES = ['PermissionService'];

/** Why `nconf` is restricted. */
const NCONF_MESSAGE = 'Read server configuration through the functions of src/serverconfig (plan rule 4).';

/** Why the file adapter is restricted. */
const FILE_ADAPTER_MESSAGE = 'Find and write configuration by type + bundle + name, not by path. Only adapters and the config store use the FileAdapter (plan rule 3).';

const restrictNconf = { name: 'nconf', message: NCONF_MESSAGE };
const restrictFileAdapter = { group: ['**/adapters/FileAdapter.js', '**/adapters/FileAdapter'], message: FILE_ADAPTER_MESSAGE };

export default [
    {
        ignores: ['build/**', 'coverage/**', 'node_modules/**', 'data/**', 'logs/**'],
    },
    {
        files: ['src/**/*.ts'],
        languageOptions: {
            parser: tsParser,
            ecmaVersion: 2022,
            sourceType: 'module',
        },
        linterOptions: {
            reportUnusedDisableDirectives: 'error',
        },
        plugins: {
            '@typescript-eslint': tsPlugin,
            '@stylistic': stylistic,
            herp,
        },
        rules: {
            // --- What tslint checked ---
            'curly': ['error', 'all'],
            'eqeqeq': ['error', 'always', { null: 'ignore' }],
            'guard-for-in': 'error',
            'no-bitwise': 'error',
            'no-caller': 'error',
            'no-console': ['error', { allow: ['log', 'warn', 'error'] }],
            'no-debugger': 'error',
            'no-eval': 'error',
            'no-labels': ['error', { allowLoop: true, allowSwitch: true }],
            'no-new-wrappers': 'error',
            'radix': 'error',
            '@typescript-eslint/no-redeclare': 'error',
            '@stylistic/block-spacing': 'error',
            '@stylistic/brace-style': ['error', '1tbs', { allowSingleLine: true }],
            '@stylistic/comma-spacing': 'error',
            '@stylistic/indent': ['error', 4, { SwitchCase: 1 }],
            '@stylistic/keyword-spacing': 'error',
            '@stylistic/max-len': ['error', { code: 800 }],
            '@stylistic/no-tabs': 'error',
            '@stylistic/semi': ['error', 'always'],
            '@stylistic/semi-spacing': 'error',
            '@stylistic/space-before-blocks': 'error',
            '@stylistic/space-infix-ops': 'error',
            '@stylistic/type-annotation-spacing': 'error',

            // --- Typing ---
            '@typescript-eslint/no-explicit-any': 'error',
        },
    },
    {
        // The rules for new code. Specs are left out: a spec may keep its fixtures at module
        // level and set server configuration for a test.
        files: ['src/**/*.ts'],
        ignores: ['src/**/*.spec.ts'],
        rules: {
            'herp/no-module-state': 'error',
            'herp/no-module-get-instance': ['error', { allow: DEFINITION_REGISTRIES }],
            'no-restricted-imports': ['error', { paths: [restrictNconf], patterns: [restrictFileAdapter] }],
            'no-restricted-globals': ['error', {
                name: 'setInterval',
                message: 'Start repeating work through the scheduler helper, so that it runs once in a cluster (plan rule 5).',
            }],
        },
    },
    {
        // The one place that reads the server configuration.
        files: ['src/serverconfig/**/*.ts'],
        ignores: ['src/**/*.spec.ts'],
        rules: {
            'no-restricted-imports': ['error', { patterns: [restrictFileAdapter] }],
        },
    },
    {
        // The adapters are the layer that may touch files.
        files: ['src/adapters/**/*.ts'],
        ignores: ['src/**/*.spec.ts'],
        rules: {
            'no-restricted-imports': ['error', { paths: [restrictNconf] }],
        },
    },
];
