/**
 * Deep-clone loaded backend data so it can enter Immer / history atoms safely.
 *
 * Loaded payloads can be frozen and shared across the field tree; mutating
 * them via Immer triggers proxy invariant violations. Apply once at the
 * DataLoader boundary. Raw loaded objects must never enter history atoms.
 *
 * Before the ReferenceValue refactor, the same call also unwrapped
 * String-subclass instances (ReferenceValue) — `structuredClone` handles
 * those by collapsing them to primitive strings, which is exactly the
 * shape we want on the wire and in atoms now.
 */
export function unfreezeForDesigner<T>(loaded: T): T {
    if (loaded === null || loaded === undefined) return loaded;
    return structuredClone(loaded);
}
