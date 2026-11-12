import type { IEntity, IField } from "herp-types";

/**
 * @file What the field selector widgets offer: where they read the entity reference (as a form
 * field state key, the full path joined with "."), and the fields of that entity. `entityField` is
 * a sibling's name (in the same document as the edited field), a path from the form root with a
 * leading slash (`/targetEntity`, for an app whose field lists sit deeper than the entity
 * reference), or a dotted path, which is read from the root as well.
 */

/** One field of the entity as a selector offers it. */
export interface IFieldOption {
    key: string;
    label: string;
}
export function entityPathOf(entityField: string, fieldPath: ReadonlyArray<string>): string {
    if (entityField.startsWith("/")) return entityField.slice(1);
    if (entityField.includes(".")) return entityField;
    return [...fieldPath.slice(0, -1), entityField].join(".");
}

/** The top-level fields of an entity by key, labelled with their label (or their key without one). */
export function fieldOptionsOf(entity: IEntity | undefined): IFieldOption[] {
    if (!entity?.fields) return [];
    return Object.entries(entity.fields).map(([key, field]) => {
        const label = typeof field === "object" && field !== null ? (field as IField).label : undefined;
        return { key, label: label || key };
    });
}

/**
 * What a multiple selection changed: the keys to add (in the order of `next`) and the indexes of
 * the items to remove from `previous`, highest first, so removing one never shifts the next.
 */
export function selectionChanges(previous: ReadonlyArray<string>, next: ReadonlyArray<string>): { added: string[]; removedIndexes: number[] } {
    const added = next.filter((key) => !previous.includes(key));
    const removedIndexes = previous
        .map((key, index) => (next.includes(key) ? -1 : index))
        .filter((index) => index >= 0)
        .reverse();
    return { added, removedIndexes };
}
