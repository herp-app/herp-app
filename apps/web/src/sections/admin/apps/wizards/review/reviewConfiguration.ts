import type { ConfigChangeKind, IAppInstallationData, IConfigChange, IMigrationOperation } from "herp-types";
import { getHid, getLabel } from "../../../../../utils/helper";
import { FEATURE_KEY } from "herp-types";

/**
 * @file Pure helpers of the install review: the delivered configuration grouped by bundle, the
 * kinds of change with their chips and order, the summaries of a bundle, the label of one object
 * and the short text of a migration operation. The change of each document is found by its
 * position, so two documents with one hid (an owner and a feature's dock) keep their own change. A
 * dock is an object of another unit the app only adds entries to: it gets a chip of its own and a
 * line that says what is added.
 */

/** One object of the configuration an app delivers. */
export type AppConfiguration = NonNullable<IAppInstallationData["configurations"]>[number];

/** The delivered objects of one bundle. */
export interface IConfigurationBundle {
    hid: string;
    /** Set only when the app ships the bundle config itself, i.e. when it owns the bundle. */
    name?: string;
    configurations: Array<AppConfiguration>;
}

/**
 * What installing each document would do, by the document itself. A hid is not enough: an owner and
 * a feature's dock into it share one hid. Empty when the core did not work it out.
 */
export type ChangeLookup = Map<AppConfiguration, IConfigChange>;

/**
 * The change of each document. The core answers `changes[i]` for `configurations[i]`. A change
 * whose hid is not the hid of the document at its position is left out, so a document never gets
 * the change of another one.
 */
export const changesOf = (configurations: Array<AppConfiguration>, changes: Array<IConfigChange>): ChangeLookup => {
    const lookup: ChangeLookup = new Map();
    configurations.forEach((configuration, index) => {
        const change = changes[index];
        if (change && change.hid === getHid(configuration._hid)) {
            lookup.set(configuration, change);
        }
    });
    return lookup;
};

/** The kind of change of one document, or undefined when the core did not work it out. */
export const kindOf = (changes: ChangeLookup, configuration: AppConfiguration): ConfigChangeKind | undefined =>
    changes.get(configuration)?.kind;

/** Whether the document is a dock: it only adds entries to an object of another unit. */
export const isDock = (changes: ChangeLookup, configuration: AppConfiguration): boolean =>
    changes.get(configuration)?.dock === true;

/**
 * The readable text of one object. Config types keep it in different places: a view has `label`,
 * others have `title` or only a `name`, and a translation has none of them. getLabel resolves it
 * the same way as for reference fields. Without any text the hid is shown.
 */
export const configurationLabel = (configuration: AppConfiguration): string =>
    getLabel({ ...configuration, _hid: getHid(configuration._hid) }) || getHid(configuration._hid);

/**
 * The second line of one object: the description when there is one. Otherwise the technical
 * name, but only when it differs from the label. Several menus labelled "Add" can only be told
 * apart by their name.
 */
export const configurationDetail = (configuration: AppConfiguration, label: string): string | undefined => {
    if (typeof configuration.description === "string" && configuration.description) {
        return configuration.description;
    }
    const name = typeof configuration.name === "string" ? configuration.name : undefined;
    return name && name !== label ? name : undefined;
};

/**
 * The chip of each kind of change. "unchanged" and "unknown" are plain outlined chips, so the
 * new and changed objects stand out. On an update most objects of a package are unchanged.
 */
export const CHANGE_CHIP: Record<ConfigChangeKind, { label: string; color: "success" | "warning" | "default"; variant: "filled" | "outlined" }> = {
    create: { label: "new", color: "success", variant: "filled" },
    update: { label: "changed", color: "warning", variant: "filled" },
    unchanged: { label: "unchanged", color: "default", variant: "outlined" },
    unknown: { label: "unknown", color: "default", variant: "outlined" },
};

/** The chip of a dock that still has entries to add; any other dock shows the chip of its kind. */
const DOCK_ADDS_CHIP = { label: "adds entries", color: "warning", variant: "filled" } as const;

/** The chip of one object: of its kind of change, or "adds entries" for a dock that adds some. */
export const changeChipOf = (kind: ConfigChangeKind, dock: boolean): (typeof CHANGE_CHIP)[ConfigChangeKind] =>
    (dock && kind === "update" ? DOCK_ADDS_CHIP : CHANGE_CHIP[kind]);

/**
 * The keys of a dock that only name its target or the feature it belongs to. Every other key is a
 * list it adds entries to.
 */
const DOCK_IDENTITY_KEYS = new Set(["_hid", "type", "bundle", "name", FEATURE_KEY, "fieldType"]);

/**
 * The second line of a dock: the fields it docks into an entity by their keys, or the lists of
 * a document it adds entries to.
 */
export const dockDetail = (configuration: AppConfiguration, t: (text: string) => string): string => {
    if (configuration.type === "entity") {
        return `${t("Docks fields")}: ${Object.keys((configuration.fields ?? {}) as Record<string, unknown>).join(", ")}`;
    }
    return `${t("Adds entries to")}: ${Object.keys(configuration).filter((key) => !DOCK_IDENTITY_KEYS.has(key)).join(", ")}`;
};

/** The order of the kinds in a list: new and changed objects come first. */
const CHANGE_ORDER: Record<ConfigChangeKind, number> = { create: 0, update: 1, unknown: 2, unchanged: 3 };

/** The counts of the kinds as one line, like "3 new · 2 changed · 24 unchanged". */
export const changeSummary = (kinds: Array<ConfigChangeKind>, t: (text: string) => string): string => {
    const counts = new Map<ConfigChangeKind, number>();
    for (const kind of kinds) {
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    return (Object.keys(CHANGE_ORDER) as Array<ConfigChangeKind>)
        .filter((kind) => counts.get(kind))
        .map((kind) => `${counts.get(kind)} ${t(CHANGE_CHIP[kind].label)}`)
        .join(" · ");
};

/** The counts of the config types as one line, like "2 entity · 10 field · 3 menu". */
export const typeSummary = (configurations: Array<AppConfiguration>): string => {
    const counts = new Map<string, number>();
    for (const configuration of configurations) {
        counts.set(configuration.type, (counts.get(configuration.type) ?? 0) + 1);
    }
    return [...counts.entries()].map(([type, count]) => `${count} ${type}`).join(" · ");
};

/**
 * Groups the delivered configuration by bundle. The core applies the owner documents of a bundle
 * together and the docks of each unit after them; this view groups by bundle only. An app may write
 * into bundles it does not own, and the groups show the operator
 * which bundles the install touches. The groups hold the delivered objects themselves, so the
 * change of each one can still be looked up (see changesOf).
 */
export const groupByBundle = (configurations: Array<AppConfiguration>): Array<IConfigurationBundle> => {
    const groups = new Map<string, IConfigurationBundle>();

    for (const configuration of configurations) {
        const hid = String(
            (configuration.type === "bundle" ? configuration._hid : configuration.bundle) ?? "",
        );
        const group = groups.get(hid) ?? { hid, configurations: [] };
        if (configuration.type === "bundle") {
            group.name = configuration.name;
        }
        group.configurations.push(configuration);
        groups.set(hid, group);
    }

    return [...groups.values()];
};

/** One object of a bundle with its kind of change and its place in the delivered order. */
export interface IOrderedConfiguration {
    configuration: AppConfiguration;
    kind?: ConfigChangeKind;
    index: number;
}

/**
 * The objects of a bundle in the order the review lists them: by kind of change (see
 * CHANGE_ORDER), and inside one kind in the delivered order, which is the order of the author.
 * `kinds[i]` is the kind of `configurations[i]`. An object without a kind ranks like "unknown".
 */
export const orderByChange = (
    configurations: Array<AppConfiguration>,
    kinds: Array<ConfigChangeKind | undefined>,
): Array<IOrderedConfiguration> => {
    const rank = (kind?: ConfigChangeKind) => (kind ? CHANGE_ORDER[kind] : CHANGE_ORDER.unknown);
    return configurations
        .map((configuration, index) => ({ configuration, kind: kinds[index], index }))
        .sort((a, b) => rank(a.kind) - rank(b.kind) || a.index - b.index);
};

/** The short text of a migration operation: the entity, field and key it touches. */
export const operationSummary = (operation: IMigrationOperation): string => {
    const params = operation.params as Record<string, unknown>;
    return [params.entity, params.name ?? params.field, params.key]
        .filter(Boolean)
        .map(String)
        .join(" · ");
};
