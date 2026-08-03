import type { IMigrationOperation } from 'herp-types';

/**
 * Operations that change a config object without being named after its type.
 *
 * The verb usually carries the type — `ensureMenu` is a menu, `removeView` is a view — but the field
 * operations are the exception: they act on an entity's field list, so what changed for anyone
 * watching is the *entity*.
 */
const TYPE_BY_ACTION: Record<string, string> = {
    ensureFieldInEntity: 'entity',
    addField: 'entity',
    removeField: 'entity',
    renameField: 'entity',
    changeFieldType: 'entity',
    setDefault: 'entity',
};

/** Operations whose identity is not a `name`. A translation is one file per bundle and language. */
const NAME_PARAM_BY_TYPE: Record<string, string> = {
    translation: 'language',
};

/**
 * The event source for a config operation: `[type, bundleName, name]`.
 *
 * This is the one pattern the whole system uses to say "this configuration changed", and it is
 * hierarchical on purpose — `useSystemEvents` matches a prefix, so a listener chooses its own
 * granularity: every menu, one bundle's menus, or a single one.
 *
 * Everything comes out of the operation's own parameters. `bundle` is the bundle *name* there, not
 * its hid: the operations file configs under `<configurations>/<bundle>/…`, so they carry the name
 * they need for the path. That also keeps this free of any registry lookup, which matters because
 * the bundle may have been created moments ago by an earlier operation of the same run.
 *
 * Returns undefined for an operation that names no config object — a data migration, or an unknown
 * verb. Announcing those under a made-up name would be worse than staying quiet.
 */
export function configEventSource(operation: IMigrationOperation): Array<string> | undefined {
    const params = operation.params as Record<string, unknown> | undefined;
    if (!params) {
        return undefined;
    }

    const mapped = TYPE_BY_ACTION[operation.action];
    const derived = operation.action.replace(/^(ensure|remove|create|add|rename|change|set)/, '');
    const type = mapped
        ?? (derived ? derived.charAt(0).toLowerCase() + derived.slice(1) : '');
    if (!type || type === operation.action) {
        // The verb carried no type — `script`, `databaseScript` and the other data-tier operations.
        return undefined;
    }

    const source: Array<string> = [type];

    // A bundle has no bundle above it; its own name is the second segment, which keeps
    // `["bundle", "shipping"]` readable as "this bundle".
    const bundle = type === 'bundle' ? params.name : params.bundle;
    if (typeof bundle !== 'string' || !bundle) {
        return source;
    }
    source.push(bundle);

    if (type === 'bundle') {
        return source;
    }

    // Field operations name the field, but the entity is what changed.
    const nameParam = NAME_PARAM_BY_TYPE[type] ?? (mapped === 'entity' ? 'entity' : 'name');
    const name = params[nameParam];
    if (typeof name === 'string' && name) {
        source.push(name);
    }

    return source;
}
