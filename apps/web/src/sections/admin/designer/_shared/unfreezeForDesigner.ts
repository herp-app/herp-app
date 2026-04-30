/**
 * Deep-clone loaded backend data so it can enter Immer / history atoms safely.
 *
 * Loaded BaseCollection / ReferenceValue objects are frozen and shared across
 * the field tree; mutating them via Immer triggers proxy invariant violations.
 * Apply once at the DataLoader boundary. Raw loaded objects must never enter
 * history atoms.
 */
export function unfreezeForDesigner<T>(loaded: T): T {
    if (loaded === null || loaded === undefined) return loaded;
    return structuredClone(loaded);
}
