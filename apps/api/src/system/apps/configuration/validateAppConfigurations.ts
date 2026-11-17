import _ from 'lodash';
import type { IAppInstallationData, IValues } from 'herp-types';
import { isHid, isHidOfType } from 'herp-types';
import SchemaService from '../../schemas/SchemaService.js';
import FieldService from '../../fields/FieldService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { configNameProblems } from '../../configTypes/configNames.js';
import { globalNameClashes, stateOnlyNameClashes } from '../../configTypes/globalNames.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import AppError from '../AppError.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Validation of the configurations an app delivers, before they are written: types an app may
 * never ship (those a capture never ships: app, appInstance, appSettings), duplicate hids, a workflow
 * `runAs` (never an app's to ship), a name that is no config name (configTypes/configNames: the name
 * of a document or a bundle, a translation's language, the key an entity docks a field under), a
 * build through each type's schema, the rules of a globally named type (configTypes/globalNames: a
 * counter name another bundle already defines, or one that already holds state without a definition
 * of the delivering bundle), and references to hids that neither the delivery nor the system knows.
 * A delivered type, name or hid is shown escaped, and every problem is one line of the message — a
 * line break a schema or a name clash carries into it from a delivered value is escaped too — so none
 * can forge another entry.
 */

type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

/**
 * A delivered value shown unquoted in a message: JSON-escaped, so a line break in it cannot start
 * another entry of the message. An ordinary type or hid reads as it is.
 */
function escaped(value: unknown): string {
    return JSON.stringify(String(value)).slice(1, -1);
}

const LINE_BREAKS: Record<string, string> = { '\r': '\\r', '\n': '\\n', '\u2028': '\\u2028', '\u2029': '\\u2029' };

/**
 * A problem as one entry of the message: a line break in it — from a schema error or a name clash
 * that quotes a delivered value as it is — is escaped, so it cannot start another entry.
 */
function oneLine(problem: string): string {
    return problem.replace(/[\r\n\u2028\u2029]/g, (lineBreak) => LINE_BREAKS[lineBreak]);
}

/**
 * How a configuration is named in a message — not every type has a `name`: its type escaped, its
 * identifier JSON-quoted as configNameProblems quotes a value, so `menu "parcels"` for an ordinary one.
 */
function describe(configuration: ServiceConfiguration): string {
    const identifier = configuration.name ?? configuration.language ?? configuration._hid;
    return `${escaped(configuration.type)} ${JSON.stringify(String(identifier))}`;
}

/**
 * The types a capture never ships (`capture: 'never'`), as their registered descriptors say. They
 * belong to this installation: an app's registration, where it runs and its settings. The core
 * alone writes them, so no app may deliver one. This holds although some of them have a schema
 * that a delivered document would build through.
 */
function notShippableTypes(): ReadonlySet<string> {
    return ConfigTypeRegistry.getInstance().notCapturedTypes();
}

/**
 * The type a delivered document builds as: SchemaService lower-cases the first letter, so an
 * `AppInstance` builds through the schema of `appInstance` and is refused like one.
 */
function schemaTypeOf(configuration: ServiceConfiguration): string {
    return _.lowerFirst(String(configuration.type ?? ''));
}

/**
 * Build a configuration through the schema of its type.
 *
 * A field is the one type without a schema of its own: it is validated by the schema of its
 * `fieldType`, which also rejects an unknown type outright.
 */
function buildThroughSchema(configuration: ServiceConfiguration): void {
    if (configuration.type === 'field') {
        const fieldType = String(configuration.fieldType ?? '');
        if (!fieldType) {
            throw new Error('field without fieldType');
        }
        FieldService.getInstance().getFieldSchemaByName(fieldType).build(configuration as unknown as IValues);
        return;
    }

    const schema = SchemaService.getInstance().getSchemaGeneric(configuration.type);
    if (!schema) {
        throw new Error(`unknown configuration type ${JSON.stringify(String(configuration.type))}`);
    }
    schema.build(configuration as unknown as IValues);
}

/**
 * Every hid a configuration points at.
 *
 * Values are collected, keys are not: a nested block carries its own `_hid`, which belongs to the
 * configuration rather than being a reference to something else. Everything else that is
 * hid-shaped — an entity's field map, a form's layout, a menu's parent — is a reference.
 */
function collectReferences(value: unknown, into: Set<string>): void {
    if (typeof value === 'string') {
        // `Type.<24 hex>` — a hid, whatever the type in front of the dot looks like.
        if (isHid(value)) {
            into.add(value);
        }
        return;
    }
    if (Array.isArray(value)) {
        for (const entry of value) {
            collectReferences(entry, into);
        }
        return;
    }
    if (value && typeof value === 'object') {
        for (const [key, entry] of Object.entries(value)) {
            if (key === '_hid') {
                continue;
            }
            collectReferences(entry, into);
        }
    }
}

/**
 * Validate the configuration an app delivers, before anything is written.
 *
 * Two questions, both of which the ensure writers leave unanswered. Is each configuration
 * well-formed — the writers whitelist the keys they know and drop the rest, but never check what
 * they keep, so an invalid value reaches the operator's configuration tree unnoticed and surfaces
 * much later in the UI. And does everything it points at exist — a schema says nothing about
 * whether a `parent` hid resolves, yet a dangling reference is what an app delivered to an
 * instance without the bundles it builds on produces.
 *
 * Reusing the schemas that already validate a configuration created through the designer holds a
 * app to the same standard as a person.
 *
 * This is a system-level guard, deliberately not the operator-facing install review: it asks whether
 * the delivery is sound at all, not whether the operator wants it.
 *
 * Everything is checked so one call reports every problem — fixing an app one error per attempt
 * is a guessing game. Any finding aborts the installation before the first write: a half-written
 * bundle is worse than one that was never installed.
 */
export async function validateAppConfigurations(configurations?: Array<ServiceConfiguration>): Promise<void> {
    if (!configurations?.length) {
        return;
    }

    const problems: Array<string> = [];

    // Refused outright, and left out of every other check: what such a document would build to or
    // point at is beside the point.
    const notShippable = notShippableTypes();
    const refused = configurations.filter((configuration) => notShippable.has(schemaTypeOf(configuration)));
    for (const configuration of refused) {
        problems.push(`${describe(configuration)}: an app may not ship ${schemaTypeOf(configuration)} configurations — the core alone writes them`);
    }
    configurations = configurations.filter((configuration) => !notShippable.has(schemaTypeOf(configuration)));

    // The same object delivered twice is always an authoring mistake — typically a stray copy of a
    // file that was meant to be edited in place. Applied, the later one wins by parse order; in the
    // review, the object appears twice. Both silently confusing, so it fails loudly here instead.
    const seenHids = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid !== 'string') {
            continue;
        }
        if (seenHids.has(configuration._hid)) {
            problems.push(`${describe(configuration)} is delivered twice (${escaped(configuration._hid)}) — one of its files is a stray copy`);
        }
        seenHids.add(configuration._hid);
    }

    // `runAs` names a user of this installation — a hid no app can know, and never an app's to
    // choose: every job of the workflow runs with that user's rights, and the app's own nodes in
    // it would act as a user who never delegated anything. Setting and clearing are both the
    // operator's (an empty value would wipe theirs on the next apply), so the key is refused
    // whatever it holds — by key on every type, so the refusal never hinges on a type's spelling.
    for (const configuration of configurations) {
        if (configuration.runAs !== undefined) {
            problems.push(`${describe(configuration)}: an app may not ship runAs — the operator alone picks the user a workflow runs as`);
        }
    }

    // The value a document is named by — a bundle's name, a translation's language — becomes part of
    // the path the operations derived from the delivery file it under, and an entity's field keys are
    // the keys its fields are docked under. One that is no config name is refused here, before the
    // first write, instead of by that write half-way through the installation.
    const registry = ConfigTypeRegistry.getInstance();
    for (const configuration of configurations) {
        const nameParam = registry.nameParamOf(String(configuration.type));
        const docked = configuration.type === 'entity' && _.isPlainObject(configuration.fields) ? Object.keys(configuration.fields) : [];
        const nameProblems = [
            ...nameParam ? configNameProblems(configuration, [nameParam]) : [],
            ...docked.flatMap((key) => configNameProblems({ key }, ['key'])),
        ];
        for (const problem of nameProblems) {
            problems.push(`${describe(configuration)}: ${problem}`);
        }
    }

    // A `fieldWidget` resolves its `widgetType` through the registry while it is built. An app that
    // ships the widget type next to the widget would fail on its own delivery, so the delivered
    // types are registered for the duration of this validation; the real registration follows the
    // write. A type that does not build is reported like any other configuration and not registered.
    const deliveredWidgetTypes: Array<IFieldWidgetType> = [];
    for (const configuration of configurations) {
        if (configuration.type !== 'fieldWidgetType') {
            continue;
        }
        try {
            buildThroughSchema(configuration);
            deliveredWidgetTypes.push(configuration as unknown as IFieldWidgetType);
        } catch (e) {
            problems.push(`${describe(configuration)}: ${errorMessage(e)}`);
        }
    }

    await FieldWidgetTypeService.getInstance().withPendingTypes(deliveredWidgetTypes, async () => {
        for (const configuration of configurations) {
            if (configuration.type === 'fieldWidgetType') {
                continue;
            }
            try {
                buildThroughSchema(configuration);
            } catch (e) {
                problems.push(`${describe(configuration)}: ${errorMessage(e)}`);
            }
        }
    });

    // A name a globally named type addresses its documents by may stand for one document only, and a
    // delivered definition may not take over the state a name already holds.
    const installed = await ConfigurationDAO.getInstance().getAll();
    problems.push(...globalNameClashes(configurations, installed));
    problems.push(...await stateOnlyNameClashes(configurations, installed));

    // What the app brings along and what this instance already has on disk.
    const delivered = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid === 'string') {
            delivered.add(configuration._hid);
        }
    }
    for (const configuration of installed) {
        if (typeof configuration._hid === 'string') {
            delivered.add(configuration._hid);
        }
    }

    /**
     * Deliberately conservative: a reference counts as resolvable unless no source knows it.
     *
     * Not everything referenceable lives in the configurations folder. Layouts and the base fields
     * every entity docks are seeded in code, and widget types live in their own in-memory registry.
     * Missing a source here would reject a perfectly valid app, which is far worse than letting
     * a dangling reference through — the installation is not the last line of defence.
     */
    const isKnown = (hid: string): boolean => {
        if (delivered.has(hid)) { return true; }
        if (SystemConfigurationService.getInstance().hasHid(hid)) { return true; }
        if (isHidOfType(hid, 'FieldWidgetType')) {
            try {
                return FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid) !== undefined;
            } catch {
                // An unreachable registry says nothing about the reference — reporting it as
                // dangling would turn our own problem into the app's.
                return true;
            }
        }
        return false;
    };

    // Reported per configuration rather than as one list of hids: knowing that a reference dangles
    // is only half the answer, the other half is which object points at it.
    for (const configuration of configurations) {
        const references = new Set<string>();
        collectReferences(configuration, references);

        const missing = [...references].filter((hid) => !isKnown(hid));
        if (missing.length) {
            problems.push(`${describe(configuration)} points at ${missing.length} unknown reference(s): ${missing.join(', ')}`);
        }
    }

    if (problems.length) {
        throw new AppError(
            'badData',
            `The app delivers ${problems.length} invalid configuration(s):\n- ${problems.map(oneLine).join('\n- ')}`,
        );
    }
}
