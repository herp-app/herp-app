import type { FieldPath, IBundle, IEntity, IListResponse } from 'herp-types';
import { contentTypeOf } from 'herp-types';
import { getHid } from '../../../../../utils/helper';

/**
 * @file Conversion between the entity picker of the field editor and the persisted
 * `references` of a `referenceMultiple` field.
 *
 * The picker works on Entity hids (a list of `Entity` references); the field stores the content
 * types they stand for — `references: [{ type: 'Content__<bundleName>__<entityName>', path? }]`,
 * the string `FieldReferenceMultiple` compares a value's hid type against. An empty or missing
 * list means "a record of any content entity", so clearing the picker widens the field instead
 * of locking it.
 *
 * Nothing stored gets lost on the way through the picker: an entry whose type matches no known
 * entity (a removed entity, a hand-written yml) is carried along unchanged, and an entry that
 * stays picked keeps its optional `path`. An entity whose bundle name is not known (its bundle hid
 * missing from `/bundles`) has no content type: it matches no entry and is never written.
 */

/**
 * One allowed target of a `referenceMultiple` field (`IFieldReferenceMultiple['references']`).
 * `path` is passed through untouched: herp-types declares a FieldPath, the api schema a string.
 */
export type ReferenceTarget = { type: string; path?: FieldPath | string };

/** True when the field accepts a record of any content entity — no `references`, or none listed. */
export function acceptsAnyEntity(references: ReadonlyArray<ReferenceTarget> | null | undefined): boolean {
    return !Array.isArray(references) || references.length === 0;
}

/** The stored `references` as a clean list: entries without a type string are dropped. */
export function normalizeReferences(value: unknown): ReferenceTarget[] {
    if (!Array.isArray(value)) return [];
    const out: ReferenceTarget[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const { type, path } = entry as { type?: unknown; path?: unknown };
        if (typeof type !== 'string' || type === '') continue;
        out.push(isPath(path) ? { type, path } : { type });
    }
    return out;
}

/** A stored `path` worth keeping: a non-empty string or a non-empty list of strings. */
function isPath(path: unknown): path is FieldPath | string {
    if (typeof path === 'string') return path !== '';
    return Array.isArray(path) && path.length > 0 && path.every((segment) => typeof segment === 'string');
}

/** `/entities` and `/bundles` answer a raw array or an `IListResponse` envelope — normalize. */
export function unwrapList<T>(response: T[] | IListResponse<T> | null | undefined): T[] {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    return response.data ?? [];
}

/** Bundle hid → bundle name, the segment a content type carries. */
export function bundleNamesByHid(bundles: ReadonlyArray<IBundle>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const bundle of bundles) out[String(bundle._hid)] = bundle.name;
    return out;
}

/**
 * The content type (`Content__<bundleName>__<entityName>`) of an entity; undefined when its bundle
 * name is not known (a bundle hid missing from `bundleNameByHid`, no bundle, no entity name) — a
 * bundle hid in its place would make a type no record carries.
 */
export function entityContentType(entity: IEntity, bundleNameByHid: Readonly<Record<string, string>>): string | undefined {
    const bundle = entity.bundle;
    const bundleHid = String(bundle ?? '');
    const bundleName = bundle && typeof bundle === 'object'
        ? bundle.name
        : Object.prototype.hasOwnProperty.call(bundleNameByHid, bundleHid) ? bundleNameByHid[bundleHid] : undefined;
    if (!bundleName || !entity.name) return undefined;
    return contentTypeOf(bundleName, entity.name);
}

/**
 * The picker's view of the stored `references`: the hids of the entities they name (stored order,
 * no duplicates) and the entries no known entity stands for — those stay as they are.
 */
export function referencesToEntityHids(
    references: ReadonlyArray<ReferenceTarget>,
    entities: ReadonlyArray<IEntity>,
    bundleNameByHid: Readonly<Record<string, string>>,
): { entityHids: string[]; unmatched: ReferenceTarget[] } {
    const hidByType = new Map<string, string>();
    for (const entity of entities) {
        const type = entityContentType(entity, bundleNameByHid);
        if (type !== undefined) hidByType.set(type, String(entity._hid));
    }
    const entityHids: string[] = [];
    const unmatched: ReferenceTarget[] = [];
    for (const reference of references) {
        const hid = hidByType.get(reference.type);
        if (hid === undefined) unmatched.push(reference);
        else if (!entityHids.includes(hid)) entityHids.push(hid);
    }
    return { entityHids, unmatched };
}

/**
 * The `references` for a picker selection. `picked` holds what the entity list widget writes —
 * hid strings, populated entities, or empty rows (`''` / null) — in the order shown. An entity
 * whose bundle name is not known is skipped (see `entityContentType`); an entity picked twice
 * counts once; an entry of `previous` that stays picked keeps its `path`; the
 * entries of `previous` no known entity stands for are appended unchanged. Nothing picked and
 * nothing unmatched gives `[]`: any content entity.
 */
export function entityHidsToReferences(
    picked: ReadonlyArray<unknown>,
    entities: ReadonlyArray<IEntity>,
    bundleNameByHid: Readonly<Record<string, string>>,
    previous: ReadonlyArray<ReferenceTarget>,
): ReferenceTarget[] {
    const entityByHid = new Map<string, IEntity>();
    for (const entity of entities) entityByHid.set(String(entity._hid), entity);
    const previousByType = new Map<string, ReferenceTarget>();
    for (const reference of previous) {
        if (!previousByType.has(reference.type)) previousByType.set(reference.type, reference);
    }

    const out: ReferenceTarget[] = [];
    const seen = new Set<string>();
    for (const item of picked) {
        const entity = entityByHid.get(getHid(item));
        if (!entity) continue;
        const type = entityContentType(entity, bundleNameByHid);
        if (type === undefined || seen.has(type)) continue;
        seen.add(type);
        const kept = previousByType.get(type);
        out.push(kept?.path ? { type, path: kept.path } : { type });
    }

    const { unmatched } = referencesToEntityHids(previous, entities, bundleNameByHid);
    for (const reference of unmatched) {
        if (seen.has(reference.type)) continue;
        seen.add(reference.type);
        out.push(reference);
    }
    return out;
}

/** True when two `references` lists allow the same targets in the same order. */
export function sameReferences(a: ReadonlyArray<ReferenceTarget>, b: ReadonlyArray<ReferenceTarget>): boolean {
    if (a.length !== b.length) return false;
    return a.every((reference, index) => reference.type === b[index].type
        && JSON.stringify(reference.path ?? null) === JSON.stringify(b[index].path ?? null));
}
