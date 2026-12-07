import _ from 'lodash';
import type { IRequirement } from 'herp-types';
import { CORE_ON_OWN_FEATURE } from './deliveryMessages.js';
import { ownedBundlesOf, unitKey, type DeliveredDocument, type IDeliveryUnit, type UnitNames } from './deliveryUnits.js';
import { FEATURE_TYPE } from 'herp-types';

/**
 * @file The graph of `requires`. A unit is the core of a bundle (its bundle
 * yml declares what it needs) or one feature of it (its feature yml declares it). An entry names the
 * core of a bundle, or one feature of a bundle, which brings the core of that bundle along. A feature
 * always needs the core of its own bundle: that edge is never written.
 *
 * What a unit declares is read from the first place that holds its yml (requirementSourceOf): the
 * package of the run, then the packages of the other apps the run switches on, then the tree.
 *
 * What a unit may point at (allowedUnitsOf): itself, the core of its bundle, and every unit the
 * requires of these reach, transitively. A reached feature brings its core along. Requiring a
 * bundle reaches its core only. The core never reaches a feature of its own bundle: that entry is
 * refused instead, and the graph leaves it out.
 *
 * The problems of the graph, found on the whole package whatever a run selects
 * (requirementGraphProblems):
 * - an entry names a feature of the package under another bundle;
 * - units need each other in a circle that runs through a unit of the package. The units
 *   that need each other are named once, by the shortest circle from the first of them in package
 *   order;
 * - the core requires a feature of its own bundle, a line of the strict rule.
 * The resolution of a run (requirementResolution.ts) shows the same lines on the refused entries,
 * so both build them here (wrongBundleLine, coreNeedsOwnFeatureLine), and both name a required unit
 * alike: by the label of its entry, else by its name, else by its hid.
 * Pure: the caller hands in the package and the documents of the tree.
 */

/** A document as a package or the tree holds it. */
type UnitDocument = Readonly<Record<string, unknown>>;

/** The requires of a bundle yml or a feature yml as it states them: its entries with a bundle. */
export function requirementsOf(document: UnitDocument): Array<IRequirement> {
    if (!Array.isArray(document.requires)) {
        return [];
    }
    return (document.requires as Array<unknown>)
        .filter((entry): entry is Record<string, unknown> => _.isPlainObject(entry))
        .map((entry) => ({
            bundle: String(entry.bundle),
            ...entry.feature === undefined ? {} : { feature: String(entry.feature) },
            ...entry.label === undefined ? {} : { label: String(entry.label) },
        }));
}

/** Where the requires of every unit are read. */
export interface IRequirementSource {
    /**
     * What a unit declares, by the yml of the first place that holds it: its bundle yml for a core,
     * its feature yml in the bundle the unit names for a feature. Undefined when no place holds one.
     */
    requiresOf(unit: IDeliveryUnit): ReadonlyArray<IRequirement> | undefined;
    /** The bundle a feature belongs to, by the first place that holds its yml. */
    bundleOfFeature(feature: string): string | undefined;
}

export interface IRequirementSourceInput {
    /** The package of the run first, then the packages of the other apps the run switches on. */
    packages: ReadonlyArray<ReadonlyArray<UnitDocument>>;
    /** The documents of the tree. A yml marked deleted declares nothing. */
    documents: ReadonlyArray<UnitDocument>;
}

/** Where the requires of every unit are read: the packages in their order, then the tree. */
export function requirementSourceOf(input: IRequirementSourceInput): IRequirementSource {
    const ymls = new Map<string, UnitDocument>();
    const featureBundles = new Map<string, string>();
    const take = (key: string, document: UnitDocument): void => {
        if (!ymls.has(key)) {
            ymls.set(key, document);
        }
    };
    for (const layer of [...input.packages, input.documents]) {
        for (const document of layer) {
            if (document.deleted === true || typeof document._hid !== 'string') {
                continue;
            }
            if (document.type === 'bundle') {
                take(unitKey({ bundle: document._hid }), document);
            } else if (document.type === FEATURE_TYPE) {
                const bundle = String(document.bundle ?? '');
                take(unitKey({ bundle, feature: document._hid }), document);
                if (!featureBundles.has(document._hid)) {
                    featureBundles.set(document._hid, bundle);
                }
            }
        }
    }
    return {
        requiresOf: (unit) => {
            const yml = ymls.get(unitKey(unit));
            return yml === undefined ? undefined : requirementsOf(yml);
        },
        bundleOfFeature: (feature) => featureBundles.get(feature),
    };
}

/**
 * The unit an entry names. A feature lies in the bundle its yml names: an entry that names it under
 * another bundle is refused on its own (wrongBundleLine), and the graph follows the feature itself.
 */
function targetOf(entry: IRequirement, bundleOfFeature: (feature: string) => string | undefined): IDeliveryUnit {
    if (entry.feature === undefined) {
        return { bundle: entry.bundle };
    }
    return { bundle: bundleOfFeature(entry.feature) ?? entry.bundle, feature: entry.feature };
}

/** Whether the unit is the core and the target a feature of its own bundle: a refused entry. */
function isCoreToOwnFeature(unit: IDeliveryUnit, target: IDeliveryUnit): boolean {
    return unit.feature === undefined && target.feature !== undefined && target.bundle === unit.bundle;
}

/**
 * The units a unit needs: what it declares, and the core of its bundle for a feature. The entry of
 * a core that names a feature of its own bundle is left out (coreNeedsOwnFeatureLine refuses it).
 */
function edgesOf(
    unit: IDeliveryUnit,
    requires: ReadonlyArray<IRequirement>,
    bundleOfFeature: (feature: string) => string | undefined,
): Array<IDeliveryUnit> {
    const targets = requires.map((entry) => targetOf(entry, bundleOfFeature)).filter((target) => !isCoreToOwnFeature(unit, target));
    return unit.feature === undefined ? targets : [...targets, { bundle: unit.bundle }];
}

/**
 * The units a unit may point at or dock into, each as unitKey: itself, the core of its bundle, and
 * every unit the requires of these reach, transitively. A reached feature brings the core of its
 * bundle and what that core requires (the edge of edgesOf). Requiring a bundle reaches its core,
 * never its features. A circle of requires ends; refusing it is the graph's (requirementGraphProblems).
 */
export function allowedUnitsOf(unit: IDeliveryUnit, source: IRequirementSource): Set<string> {
    const allowed = new Set<string>();
    const queue: Array<IDeliveryUnit> = [];
    const reach = (reached: IDeliveryUnit): void => {
        if (!allowed.has(unitKey(reached))) {
            allowed.add(unitKey(reached));
            queue.push(reached);
        }
    };
    reach(unit);
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const from = next;
        for (const target of edgesOf(from, source.requiresOf(from) ?? [], (feature) => source.bundleOfFeature(feature))) {
            reach(target);
        }
    }
    return allowed;
}

export interface IRequirementGraphInput {
    /** The whole package, whatever a run selects. */
    whole: ReadonlyArray<DeliveredDocument>;
    /** The bundle hid of the app's manifest. */
    ownBundle: string;
    /** The names of the units, with those of the tree and of the other packages of the run. */
    names: UnitNames;
    /** Where the requires of the units that are not the package's are read. */
    source: IRequirementSource;
}

/** The problems of the graph of `requires`. */
export interface IRequirementGraphProblems {
    /** Lines that refuse every run: a feature named under another bundle, a circle. */
    problems: Array<string>;
    /** Lines of the strict rule: the core requires a feature of its own bundle. */
    strict: Array<string>;
}

/** A unit of the package, with the yml that declares what it needs (none for a manifest bundle without one). */
interface IPackageUnit {
    unit: IDeliveryUnit;
    yml?: DeliveredDocument;
}

/**
 * The units of the package in package order: the core of every bundle it owns and every feature yml
 * of an own bundle. The core of the manifest bundle comes first when the package ships no yml of it.
 */
function packageUnitsOf(whole: ReadonlyArray<DeliveredDocument>, ownBundle: string): Array<IPackageUnit> {
    const owned = ownedBundlesOf(whole, ownBundle);
    const units: Array<IPackageUnit> = [];
    if (!whole.some((document) => document.type === 'bundle' && String(document._hid) === ownBundle)) {
        units.push({ unit: { bundle: ownBundle } });
    }
    for (const document of whole) {
        if (document.type === 'bundle' && owned.has(String(document._hid))) {
            units.push({ unit: { bundle: String(document._hid) }, yml: document });
        } else if (document.type === FEATURE_TYPE && owned.has(String(document.bundle)) && typeof document._hid === 'string') {
            units.push({ unit: { bundle: String(document.bundle), feature: document._hid }, yml: document });
        }
    }
    return _.uniqBy(units, (own) => unitKey(own.unit));
}

/** How a line names the feature an entry requires: its label, else its name, else its hid. */
export function requiredFeatureName(entry: IRequirement, names: UnitNames): string {
    return entry.label === undefined ? names.feature(String(entry.feature)) : JSON.stringify(entry.label);
}

/** How a line names the unit an entry requires: its label, else the name of the feature or the bundle, else its hid. */
export function requiredUnitName(entry: IRequirement, names: UnitNames): string {
    if (entry.label !== undefined) {
        return JSON.stringify(entry.label);
    }
    return entry.feature === undefined ? names.bundle(entry.bundle) : names.feature(entry.feature);
}

/** The line for a unit that requires a feature under a bundle the feature does not belong to. */
export function wrongBundleLine(unit: string, entry: IRequirement, belongsTo: string, names: UnitNames): string {
    return `${unit} requires feature ${requiredFeatureName(entry, names)} under bundle ${names.bundle(entry.bundle)}, but it belongs to ${names.bundle(belongsTo)} — `
        + 'name the bundle the feature belongs to';
}

/** The line for a core that requires a feature of its own bundle, a line of the strict rule. */
export function coreNeedsOwnFeatureLine(unit: string, entry: IRequirement, names: UnitNames): string {
    return `${unit} requires feature ${requiredFeatureName(entry, names)} of its own bundle — ${CORE_ON_OWN_FEATURE}; move what the core needs into the core`;
}

/** The edges of the graph: the units a unit needs. */
type Edges = (unit: IDeliveryUnit) => Array<IDeliveryUnit>;

/**
 * The strongly connected parts of the graph that the units in `starts` reach (Tarjan): each part
 * holds the units that reach each other. A unit in no circle is a part of its own.
 */
function stronglyConnectedParts(starts: ReadonlyArray<IDeliveryUnit>, edges: Edges): Array<Array<IDeliveryUnit>> {
    const index = new Map<string, number>();
    const stack: Array<IDeliveryUnit> = [];
    const onStack = new Set<string>();
    const parts: Array<Array<IDeliveryUnit>> = [];

    /** Visits a unit and answers the lowest index it reaches on the stack. */
    const connect = (unit: IDeliveryUnit): number => {
        const key = unitKey(unit);
        const own = index.size;
        index.set(key, own);
        stack.push(unit);
        onStack.add(key);
        let lowest = own;
        for (const target of edges(unit)) {
            const seen = index.get(unitKey(target));
            if (seen === undefined) {
                lowest = Math.min(lowest, connect(target));
            } else if (onStack.has(unitKey(target))) {
                lowest = Math.min(lowest, seen);
            }
        }
        if (lowest === own) {
            // The unit is the root of its part: the part is what lies on the stack above it.
            const part = stack.splice(stack.findIndex((onTop) => unitKey(onTop) === key));
            part.forEach((member) => onStack.delete(unitKey(member)));
            parts.push(part);
        }
        return lowest;
    };
    for (const unit of starts) {
        if (!index.has(unitKey(unit))) {
            connect(unit);
        }
    }
    return parts;
}

/**
 * The shortest circle from `start` back to it inside a part of the graph, as its path without the
 * return to `start`. Among circles of one length the edges decide, in the order a unit declares
 * them. Undefined when there is none: `start` is a part of its own and does not need itself.
 */
function circleThrough(start: IDeliveryUnit, part: ReadonlySet<string>, edges: Edges): Array<IDeliveryUnit> | undefined {
    const startKey = unitKey(start);
    const cameFrom = new Map<string, IDeliveryUnit>();
    const queue: Array<IDeliveryUnit> = [start];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        for (const target of edges(next)) {
            const targetKey = unitKey(target);
            if (targetKey === startKey) {
                const path = [next];
                for (let step = cameFrom.get(unitKey(next)); step !== undefined; step = cameFrom.get(unitKey(step))) {
                    path.unshift(step);
                }
                return path;
            }
            if (part.has(targetKey) && !cameFrom.has(targetKey)) {
                cameFrom.set(targetKey, next);
                queue.push(target);
            }
        }
    }
    return undefined;
}

/**
 * The circles of `requires` that run through a unit of the package, each with its path from its
 * first unit in package order. The units that need each other form a strongly connected part of
 * the graph. A part that holds a unit of the package is named once, by the shortest circle through
 * its first unit in package order. So a circle is found whichever unit the search enters it at. The
 * graph is what every unit declares (the package for its own units, else the source) and the edge
 * from a feature to the core of its bundle.
 */
function circlesOf(own: ReadonlyArray<IPackageUnit>, edges: Edges): Array<Array<IDeliveryUnit>> {
    const order = new Map(own.map((entry, index) => [unitKey(entry.unit), index]));
    const position = (unit: IDeliveryUnit): number => order.get(unitKey(unit)) ?? Number.POSITIVE_INFINITY;
    const circles: Array<{ position: number; circle: Array<IDeliveryUnit> }> = [];
    for (const part of stronglyConnectedParts(own.map((entry) => entry.unit), edges)) {
        const first = _.minBy(part, position);
        if (first === undefined || position(first) === Number.POSITIVE_INFINITY) {
            // A circle of the tree or of other apps only: theirs to refuse.
            continue;
        }
        const circle = circleThrough(first, new Set(part.map(unitKey)), edges);
        if (circle !== undefined) {
            circles.push({ position: position(first), circle });
        }
    }
    return _.sortBy(circles, (entry) => entry.position).map((entry) => entry.circle);
}

/**
 * The problems of the graph of `requires` of a package, whatever a run selects: a feature of the
 * package named under another bundle, a circle through a unit of the package, and the core
 * requiring a feature of its own bundle (apart, as a line of the strict rule).
 */
export function requirementGraphProblems(input: IRequirementGraphInput): IRequirementGraphProblems {
    const { whole, ownBundle, names, source } = input;
    const own = packageUnitsOf(whole, ownBundle);
    const packageFeatures = new Map<string, string>();
    for (const { unit } of own) {
        if (unit.feature !== undefined && !packageFeatures.has(unit.feature)) {
            packageFeatures.set(unit.feature, unit.bundle);
        }
    }
    const bundleOfFeature = (feature: string): string | undefined => packageFeatures.get(feature) ?? source.bundleOfFeature(feature);
    const ownYmls = new Map(own.map((entry) => [unitKey(entry.unit), entry.yml]));
    const requiresOf = (unit: IDeliveryUnit): ReadonlyArray<IRequirement> => {
        const yml = ownYmls.get(unitKey(unit));
        return yml === undefined ? source.requiresOf(unit) ?? [] : requirementsOf(yml);
    };

    const problems: Array<string> = [];
    const strict: Array<string> = [];
    for (const { unit, yml } of own) {
        if (yml === undefined) {
            continue;
        }
        for (const entry of requirementsOf(yml)) {
            if (entry.feature === undefined) {
                continue;
            }
            const belongsTo = packageFeatures.get(entry.feature);
            if (belongsTo !== undefined && belongsTo !== entry.bundle) {
                problems.push(wrongBundleLine(names.unit(unit), entry, belongsTo, names));
            }
            if (isCoreToOwnFeature(unit, targetOf(entry, bundleOfFeature))) {
                strict.push(coreNeedsOwnFeatureLine(names.unit(unit), entry, names));
            }
        }
    }

    for (const circle of circlesOf(own, (unit) => edgesOf(unit, requiresOf(unit), bundleOfFeature))) {
        const path = [...circle, circle[0]].map((unit) => names.unit(unit)).join(' → ');
        problems.push(`${names.unit(circle[0])} needs itself: ${path} — units may not need each other in a circle`);
    }
    return { problems, strict };
}
