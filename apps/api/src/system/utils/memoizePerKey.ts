/**
 * The promise `compute` gives for `key`, computed once and shared by every later call for the same
 * key: concurrent first calls do not compute twice, and a burst of calls costs one computation. A
 * failure is not remembered — that call answers `fallback`, and the next call computes again.
 *
 * The memo holds its keys weakly, so an entry lives as long as its key does. Keyed by a user
 * instance, a decision lasts until a refreshed token loads a new instance of that user.
 */
export function memoizePerKey<K extends object, V>(memo: WeakMap<K, Promise<V>>, key: K, compute: () => Promise<V>, fallback: V): Promise<V> {
    const known = memo.get(key);
    if (known) {
        return known;
    }
    const pending: Promise<V> = new Promise<V>((resolve) => resolve(compute())).catch(() => {
        if (memo.get(key) === pending) {
            memo.delete(key);
        }
        return fallback;
    });
    memo.set(key, pending);
    return pending;
}
