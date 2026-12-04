import type { MigrationAction } from 'herp-types';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { isConfigName } from './configNameRule.js';

/**
 * @file The rule a config name keeps: a value that becomes part of the path of a config file — the
 * name of a document or of a bundle, a translation's language, the key a field docks under — holds
 * letters, digits, `_` and `-` only, so no separator, `..` or leading dot can steer a write into
 * another bundle's file or out of the configuration tree. The check of one value is in
 * configNameRule.ts, a file without imports, so a helper below the registry can ask it too. Which
 * params of a migration operation hold
 * such a value is answered here once (configNameParamsOf), for ConfigMigrationAdapter, which checks
 * every config operation before it writes, and MigrationService, which checks every operation of a
 * migration and its bundle before it writes the migration file. What an app delivers is checked
 * against the rule too, its configurations (validateAppConfigurations) and the operations of its
 * migrations (validateAppMigrations), so an install is refused before its first write.
 * App names are no config names: they keep their dots under registerApp's own guard.
 */

/**
 * The params of the entity and field instructions that name a config file: the bundle of each, the
 * name of the document it creates or renames to, which its next create files it under (a capture
 * delivered elsewhere), and the key a field docks under, which names the field in its entity from
 * then on — removeField takes it out by that `name`, so a key outside the rule could be docked but
 * never removed. The entity an instruction works on and the field it changes are only looked up.
 */
const INSTRUCTION_NAME_PARAMS: Partial<Record<MigrationAction, ReadonlyArray<string>>> = {
    createEntity: ['bundle', 'name'],
    renameEntity: ['bundle', 'to'],
    ensureFieldInEntity: ['bundle', 'key'],
    addField: ['bundle', 'name'],
    renameField: ['bundle', 'to'],
    changeFieldType: ['bundle'],
    setDefault: ['bundle'],
    // The document a list entry is removed from is only looked up, by its type and name.
    removeConfigurationListEntry: ['bundle'],
};

/**
 * Why the values of `keys` in `params` cannot name a config file, one problem per value outside the
 * rule; none for an absent value (undefined or null), which steers no path. A number is taken as it
 * reads, since a yml holds a name of digits as one.
 */
export function configNameProblems(params: Readonly<Record<string, unknown>>, keys: ReadonlyArray<string>): Array<string> {
    const problems: Array<string> = [];
    for (const key of keys) {
        const value = params[key];
        if (value === undefined || value === null) {
            continue;
        }
        if (isConfigName(value)) {
            continue;
        }
        const readable = typeof value === 'string' || typeof value === 'number';
        const shown = readable ? JSON.stringify(value) : `of type ${typeof value}`;
        problems.push(`${key} ${shown} is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only`);
    }
    return problems;
}

/**
 * The params of `action` that must be config names: the bundle of a registered type's ensure or
 * remove and the param its document is named by (its name, a translation's language), or an entity
 * or field instruction's above. None for an action no config operation implements, such as a data
 * store's script, which its own adapter runs unchecked.
 */
export function configNameParamsOf(action: MigrationAction): ReadonlyArray<string> {
    const registry = ConfigTypeRegistry.getInstance();
    const operation = registry.operationFor(action);
    if (operation) {
        return ['bundle', registry.nameParamOf(operation.descriptor.type) ?? 'name'];
    }
    // An own entry only: an action named like an Object.prototype member reads nothing from it.
    return Object.hasOwn(INSTRUCTION_NAME_PARAMS, action) ? INSTRUCTION_NAME_PARAMS[action] ?? [] : [];
}
