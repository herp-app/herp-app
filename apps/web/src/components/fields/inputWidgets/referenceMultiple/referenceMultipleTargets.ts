import type { IField } from 'herp-types';
import { parseContentType, typeOfHidOrType } from 'herp-types';
import { getHid } from '../../../../utils/helper';

/**
 * @file Pure helpers of the referenceMultiple widgets: which types a field links to (its
 * `references`, or any content entity when it lists none), the type of a stored hid, the request
 * body of the cross-entity record search and the grouping of picker options by type.
 */

/** Records the cross-entity search returns at most. */
export const ANY_TYPE_SEARCH_LIMIT = 30;
/** Records per entity in the cross-entity search, so one large entity cannot crowd out the rest. */
export const ANY_TYPE_SEARCH_PER_TYPE = 8;

/** One record a referenceMultiple picker offers. */
export interface ReferenceCandidate {
    /** The hid the field stores. */
    value: string;
    /** The record's label. */
    name: string;
    /** The record's type: `Content__<bundle>__<entity>`, or a config type (`Entity`, `View`, …). */
    type: string;
}

/** The body of `POST /content/search` for a record search across all search-enabled entities. */
export interface AnyTypeSearchBody {
    q: string;
    limit: number;
    perType: number;
}

/**
 * The types a referenceMultiple field accepts, deduplicated in the configured order. Empty when
 * the field lists none (unset or empty `references`): such a field accepts a record of any content
 * entity.
 */
export function referenceTypes(field: IField): string[] {
    const references = (field as IField & { references?: Array<{ type?: unknown }> | null }).references;
    if (!Array.isArray(references)) return [];
    const types: string[] = [];
    for (const reference of references) {
        const type = typeof reference?.type === 'string' ? reference.type : '';
        if (type && !types.includes(type)) types.push(type);
    }
    return types;
}

/** The type of a stored value (hid string or populated object); undefined for an empty value. */
export function referenceTypeOf(value: unknown): string | undefined {
    const hid = getHid(value);
    return hid ? typeOfHidOrType(hid) : undefined;
}

/** Fallback label of a type while its entity is not loaded (or not readable): the entity name,
 *  capitalized, for a content type; the type name itself for a config type. */
export function fallbackReferenceTypeLabel(type: string): string {
    const entity = parseContentType(type)?.entity;
    if (!entity) return type;
    return entity.charAt(0).toUpperCase() + entity.slice(1);
}

/** The search request of a picker without `references`: every search-enabled entity, a share
 *  per entity. Undefined for an empty term (nothing to search for). */
export function buildAnyTypeSearchBody(term: string): AnyTypeSearchBody | undefined {
    const q = term.trim();
    if (!q) return undefined;
    return { q, limit: ANY_TYPE_SEARCH_LIMIT, perType: ANY_TYPE_SEARCH_PER_TYPE };
}

/**
 * Orders candidates so the records of one type are contiguous (the picker groups by type): types
 * in the order they first appear (the configured order, or the search's ranking), records within a
 * type in their incoming order. A record listed twice is kept once.
 */
export function groupCandidatesByType(candidates: ReadonlyArray<ReferenceCandidate>): ReferenceCandidate[] {
    const byType = new Map<string, ReferenceCandidate[]>();
    const seen = new Set<string>();
    for (const candidate of candidates) {
        if (seen.has(candidate.value)) continue;
        seen.add(candidate.value);
        const group = byType.get(candidate.type);
        if (group) group.push(candidate);
        else byType.set(candidate.type, [candidate]);
    }
    return Array.from(byType.values()).flat();
}
