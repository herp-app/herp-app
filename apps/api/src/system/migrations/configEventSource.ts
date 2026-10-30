import type { IMigrationOperation } from 'herp-types';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';

/**
 * @file What a migration operation changed, as config events: one `[type, bundle, name, hid?]`
 * announcement per changed configuration object, which MigrationService emits after a run. A
 * document of a type registered in ConfigTypeRegistry is named by its descriptor's identity param.
 */

/** One announcement: which object changed, where it lives, and how. */
export interface IConfigEvent {
    /** `[type, bundleName, name, hid?]` — the path locates, the hid identifies. */
    source: Array<string>;
    action: 'create' | 'update' | 'delete';
    /** The changed object's hid, where the operation names one. */
    hid?: string;
}

/** Operations that act on a field inside an entity — they change two objects, not one. */
const FIELD_IN_ENTITY_ACTIONS = new Set([
    'ensureField', 'ensureFieldInEntity', 'addField', 'removeField',
    'renameField', 'changeFieldType', 'setDefault',
]);

/**
 * Operations whose identity is not a `name`. A translation is one file per bundle and language.
 * The legacy rows: a type registered in ConfigTypeRegistry is named by its descriptor instead.
 */
const NAME_PARAM_BY_TYPE: Record<string, string> = {
    translation: 'language',
};

const asString = (value: unknown): string | undefined =>
    typeof value === 'string' && value ? value : undefined;

/** `[type, bundle, name, hid?]`, dropping the tail from the first segment that is missing. */
function path(type: string, bundle?: string, name?: string, hid?: string): Array<string> {
    const source = [type];
    if (!bundle) return source;
    source.push(bundle);
    if (!name) return source;
    source.push(name);
    if (hid) source.push(hid);
    return source;
}

/**
 * What a config operation changed, as one announcement per changed object.
 *
 * The source is hierarchical on purpose — `useSystemEvents` matches a prefix, so a listener chooses
 * its own granularity: every menu, one bundle's menus, or a single one. The hid rides along as the
 * last segment (and in the payload), the way content events have always carried it: the path is what
 * you subscribe to, the hid is what a cache is keyed by. Each consumer takes what it needs.
 *
 * An operation that touches two objects produces two events, because it did two things. Adding a
 * field writes a *field* and changes the *entity* that lists it, and a listener watching entities
 * would otherwise never hear about a field it now has. Renaming produces two as well — a delete on
 * the name that is gone and an update on the new one. The old cache entry is then dropped and never
 * rebuilt, because nothing answers to that name any more.
 *
 * Everything is read from the operation's own parameters, with no lookup in the loaded
 * configuration: the bundle may have been created moments ago by an earlier operation of the same
 * run. Only which parameter names the object comes from its type's descriptor, for a type registered
 * in ConfigTypeRegistry. Where a parameter is absent the source is simply shorter — a less specific
 * announcement is still worth making, an invented one is not.
 */
export function configEvents(operation: IMigrationOperation): Array<IConfigEvent> {
    const params = operation.params as Record<string, unknown> | undefined;
    if (!params) {
        return [];
    }

    const bundle = asString(params.bundle);
    const entity = asString(params.entity);
    const entityHid = asString(params.entityHid);
    const hid = asString(params._hid);

    // `ensure` is create-or-update and cannot tell which it was; the verbs that know say so.
    const action: IConfigEvent['action'] = operation.action.startsWith('remove') ? 'delete'
        : operation.action.startsWith('create') || operation.action.startsWith('add') ? 'create'
        : 'update';

    // A field inside an entity: the field itself, and the entity that lists it.
    if (FIELD_IN_ENTITY_ACTIONS.has(operation.action)) {
        const events: Array<IConfigEvent> = [];

        if (operation.action === 'renameField') {
            const from = asString(params.from);
            const to = asString(params.to);
            if (from) events.push({ source: path('field', bundle, from), action: 'delete' });
            if (to) events.push({ source: path('field', bundle, to, hid), action: 'update', hid });
        } else {
            const name = asString(params.name);
            // `ensureFieldInEntity` names no single field — it reconciles the whole list.
            if (name) events.push({ source: path('field', bundle, name, hid), action, hid });
        }

        if (entity) {
            // The entity's field list changed, whatever happened to the field itself.
            events.push({ source: path('entity', bundle, entity, entityHid), action: 'update', hid: entityHid });
        }

        return events;
    }

    const derived = operation.action.replace(/^(ensure|remove|create|add|rename|change|set)/, '');
    const type = derived ? derived.charAt(0).toLowerCase() + derived.slice(1) : '';
    if (!type || type === operation.action) {
        // The verb carried no type — `script`, `databaseScript` and the other data-tier operations.
        return [];
    }

    // A bundle has no bundle above it; its own name is the second segment, which keeps
    // `["bundle", "shipping"]` readable as "this bundle".
    if (type === 'bundle') {
        const name = asString(params.name);
        return [{ source: path('bundle', name, hid), action, hid }];
    }

    if (operation.action.startsWith('rename')) {
        const from = asString(params.from);
        const to = asString(params.to);
        const events: Array<IConfigEvent> = [];
        if (from) events.push({ source: path(type, bundle, from), action: 'delete' });
        if (to) events.push({ source: path(type, bundle, to, hid), action: 'update', hid });
        return events;
    }

    const nameParam = ConfigTypeRegistry.getInstance().nameParamOf(type) ?? NAME_PARAM_BY_TYPE[type] ?? 'name';
    const name = asString(params[nameParam]);
    return [{ source: path(type, bundle, name, hid), action, hid }];
}
