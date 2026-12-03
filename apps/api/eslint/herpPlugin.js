import noModuleGetInstance from './rules/noModuleGetInstance.js';
import noModuleState from './rules/noModuleState.js';

/**
 * @file The local eslint plugin of the api. Its rules keep new code ready for one process that
 * serves several herp instances. No mutable state and no `getInstance()` at the top level of a module.
 * The rules are tested in `rules.test.js` (`pnpm run test:lint-rules`).
 */
export default {
    meta: { name: 'herp' },
    rules: {
        'no-module-get-instance': noModuleGetInstance,
        'no-module-state': noModuleState,
    },
};
