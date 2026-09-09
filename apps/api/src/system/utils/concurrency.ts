/**
 * Maps `items` through an asynchronous `task`, running at most `limit` tasks
 * at a time, and resolves to the results in input order.
 *
 * `Promise.all` over a list of hundreds of rows would open every database
 * round-trip at once; a sequential `for … await` opens one at a time. This is
 * the middle: enough in flight to overlap the latency, bounded so one request
 * cannot flood the connection pool.
 */
export async function mapWithConcurrency<T, R>(
    items: ReadonlyArray<T>,
    limit: number,
    task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    const workers = Math.max(1, Math.min(Math.floor(limit), items.length));
    let next = 0;

    const worker = async (): Promise<void> => {
        while (next < items.length) {
            const index = next++;
            results[index] = await task(items[index], index);
        }
    };

    await Promise.all(Array.from({ length: workers }, worker));
    return results;
}
