import type { IAppInstallationData, IValues } from 'herp-types';
import { isHid } from 'herp-types';
import SchemaService from '../../schemas/SchemaService.js';
import FieldService from '../../fields/FieldService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import AppError from '../AppError.js';

/**
 * @file Validation of the configurations an app delivers, before they are written: duplicate
 * hids, a workflow `runAs` (never an app's to ship), a build through each type's schema, and
 * references to hids that neither the delivery nor the system knows.
 */

type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

/** How a configuration is named in a message — not every type has a `name`. */
function describe(configuration: ServiceConfiguration): string {
    const identifier = configuration.name ?? configuration.language ?? configuration._hid;
    return `${configuration.type} "${identifier}"`;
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
        throw new Error(`unknown configuration type "${configuration.type}"`);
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

    // The same object delivered twice is always an authoring mistake — typically a stray copy of a
    // file that was meant to be edited in place. Applied, the later one wins by parse order; in the
    // review, the object appears twice. Both silently confusing, so it fails loudly here instead.
    const seenHids = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid !== 'string') {
            continue;
        }
        if (seenHids.has(configuration._hid)) {
            problems.push(`${describe(configuration)} is delivered twice (${configuration._hid}) — one of its files is a stray copy`);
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
            problems.push(`${describe(configuration)}: ${e instanceof Error ? e.message : String(e)}`);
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
                problems.push(`${describe(configuration)}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
    });

    // What the app brings along and what this instance already has on disk.
    const delivered = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid === 'string') {
            delivered.add(configuration._hid);
        }
    }
    for (const configuration of await ConfigurationDAO.getInstance().getAll()) {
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
        if (delivered.has(hid)) return true;
        if (SystemConfigurationService.getInstance().hasHid(hid)) return true;
        if (hid.startsWith('FieldWidgetType.')) {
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
            `The app delivers ${problems.length} invalid configuration(s):\n- ${problems.join('\n- ')}`,
        );
    }
}
