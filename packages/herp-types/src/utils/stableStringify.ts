/**
 * @file JSON.stringify with sorted object keys.
 * Two objects with the same content give the same string, whatever the key order.
 * A cycle is written as "[Circular]" instead of throwing.
 */

export function stableStringify(value: unknown): string {
  const seen = new WeakSet<object>();

  const sort = (v: unknown): unknown => {
    if (v === null || typeof v !== "object") return v;

    if (seen.has(v)) {
      // Avoid cycles; represent as string marker (or throw if you prefer).
      return "[Circular]";
    }
    seen.add(v);

    if (Array.isArray(v)) return v.map(sort);

    const record = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      out[key] = sort(record[key]);
    }
    return out;
  };

  return JSON.stringify(sort(value));
}
