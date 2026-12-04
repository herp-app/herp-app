import type { ConfigTypeName } from 'herp-types';
import { FEATURE_TYPE } from 'herp-types';

/**
 * @file LIFECYCLE_SLOTS — the one ordered table of every participant of the boot and of a
 * configuration reload: one slot per configuration type with a service of its own, plus the
 * content schemas, which are no configuration type but rebuild between them. Table order is the boot
 * order of bootstrap.ts; a reload takes the `inOrder` slots in table order, then the `last` ones
 * (ConfigTypeRegistry.reloadPlan). Every slot boots through its explicit line in bootstrap.ts today;
 * the lifecycle order spec holds the table, bootstrap.ts and ConfigurationReloadService together.
 * Types without a slot of their own are loaded by another type's service (LIFECYCLE_OWNERS). Pure.
 */

/** The block of bootstrap.ts a slot boots in; the boot steps between the blocks stay where they are. */
export type LifecyclePhase = 'database' | 'structure' | 'host' | 'apps' | 'presentation';

/**
 * How a slot takes part in a reload: `'inOrder'` = at its table position, `'last'` = after every
 * `inOrder` slot, `'never'` = not reloaded (the reason stands next to the slot).
 */
export type LifecycleReload = 'inOrder' | 'last' | 'never';

/** One row of LIFECYCLE_SLOTS; `reloadName` is the name a reload logs a failure of the slot under. */
export type ILifecycleSlot = {
    readonly slot: string;
    readonly phase: LifecyclePhase;
    /** `'explicit'`: booted by its own line in bootstrap.ts. */
    readonly boot: 'explicit';
} & (
    | { readonly reload: 'inOrder' | 'last'; readonly reloadName: string }
    | { readonly reload: 'never' }
);

export const LIFECYCLE_SLOTS = [
    // phase "database" — with the database connection, before the system configurations and the
    // boot migrations, which draw from counters. Never reloaded: CounterService reads the
    // definitions from the snapshot on every call.
    { slot: 'counter', phase: 'database', boot: 'explicit', reload: 'never' },
    // phase "structure" — right after the configuration snapshot is read.
    // Lists are never reloaded. A rebuild gives every list a new hid, so a hand-edited list needs a restart.
    { slot: 'list', phase: 'structure', boot: 'explicit', reload: 'never' },
    { slot: 'field', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'fields' },
    { slot: 'fieldWidgetType', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'widget types' },
    { slot: 'fieldWidget', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'field widgets' },
    { slot: 'bundle', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'bundles' },
    // Right after the bundles they belong to: which features are installed is known before the
    // entities and everything after them load.
    { slot: FEATURE_TYPE, phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'features' },
    { slot: 'entity', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'entities' },
    { slot: 'menu', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'menus' },
    { slot: 'persona', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'personas' },
    { slot: 'contentSchemas', phase: 'structure', boot: 'explicit', reload: 'inOrder', reloadName: 'content schemas' },
    // phase "host" — after the cron and notification services.
    { slot: 'timeline', phase: 'host', boot: 'explicit', reload: 'inOrder', reloadName: 'timelines' },
    { slot: 'workflow', phase: 'host', boot: 'explicit', reload: 'inOrder', reloadName: 'workflows' },
    // phase "apps" — once the system resolver context is set. Never reloaded on purpose: AppService
    // keeps its registry current at every write and holds runtime state no reload could reproduce.
    { slot: 'app', phase: 'apps', boot: 'explicit', reload: 'never' },
    // phase "presentation" — after the core update service; layouts after the blob and asset services.
    { slot: 'translation', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'translations' },
    { slot: 'form', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'forms' },
    { slot: 'display', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'displays' },
    { slot: 'dashboard', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'dashboards' },
    { slot: 'assetType', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'asset types' },
    { slot: 'layout', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'layouts' },
    { slot: 'view', phase: 'presentation', boot: 'explicit', reload: 'inOrder', reloadName: 'views' },
] as const satisfies ReadonlyArray<ILifecycleSlot>;

/** A slot of LIFECYCLE_SLOTS: a configuration type's own, or `contentSchemas`. */
export type LifecycleSlot = (typeof LIFECYCLE_SLOTS)[number]['slot'];

/** The configuration types loaded by another type's service, which boots and reloads them with its own. */
export const LIFECYCLE_OWNERS: Readonly<Partial<Record<ConfigTypeName, ConfigTypeName>>> = {
    // LayoutService holds both registries.
    layoutEmbedded: 'layout',
    // AppService merges the instance documents into the app records.
    appInstance: 'app',
    // AppSettingsService reads the settings documents on demand, for the app records AppService holds.
    appSettings: 'app',
};

/** One step of a configuration reload: the registry's name in the log, and its rebuild. */
export interface IReloadStep {
    readonly name: string;
    readonly reload: () => Promise<void>;
}

/** Whether `name` is a slot of LIFECYCLE_SLOTS. */
export function isLifecycleSlot(name: string): name is LifecycleSlot {
    return LIFECYCLE_SLOTS.some((row) => row.slot === name);
}

/** A slot a reload rebuilds. */
export type IReloadedSlot = Extract<ILifecycleSlot, { readonly reloadName: string }>;

/** The slots a reload rebuilds, in reload order: the `inOrder` ones in table order, then the `last` ones. */
export function reloadSlots(): Array<IReloadedSlot> {
    const rows: ReadonlyArray<ILifecycleSlot> = LIFECYCLE_SLOTS;
    const reloaded = rows.filter((row): row is IReloadedSlot => row.reload !== 'never');
    return [...reloaded.filter((row) => row.reload === 'inOrder'), ...reloaded.filter((row) => row.reload === 'last')];
}
