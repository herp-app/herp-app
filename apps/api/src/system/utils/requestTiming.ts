import { AsyncLocalStorage } from "node:async_hooks";
import { performance } from "node:perf_hooks";

/**
 * Per-request timing accumulator, reported by the REST layer as a
 * `Server-Timing` response header (see api/rest/plugins/requestTiming.ts).
 *
 * The header is what the browser's network panel shows under "Timing", so a
 * slow request can be attributed without a profiler: `auth` (user + roles
 * load), `tenant` (default tenant resolution), `db` (every storage adapter
 * round-trip), `build` (schema validation of the read records), `populate`
 * (reference resolution) and `permission` (field-level filtering), each with
 * its accumulated duration and call count, plus `total` for the whole request.
 *
 * The accumulator travels with the request through an AsyncLocalStorage, so
 * the instrumented spots (`timed` / `timedSync`) need no request handle. Code
 * running outside a request (boot, cron, sockets) finds no store and runs
 * untimed — the helpers are free there.
 */
export class RequestTiming {
    private readonly _start = performance.now();
    private readonly _metrics = new Map<string, { duration: number; count: number }>();

    public add(name: string, durationMs: number): void {
        const metric = this._metrics.get(name);
        if (metric) {
            metric.duration += durationMs;
            metric.count += 1;
        } else {
            this._metrics.set(name, { duration: durationMs, count: 1 });
        }
    }

    /** The `Server-Timing` header value: one metric per entry, `total` last. */
    public toHeader(): string {
        const entries: string[] = [];
        for (const [name, metric] of this._metrics) {
            entries.push(`${name};dur=${metric.duration.toFixed(1)};desc="${metric.count}x"`);
        }
        entries.push(`total;dur=${(performance.now() - this._start).toFixed(1)}`);
        return entries.join(", ");
    }
}

const storage = new AsyncLocalStorage<RequestTiming>();

/** Runs `callback` with a fresh timing store; everything it triggers is timed against it. */
export function runWithRequestTiming(callback: () => void): void {
    storage.run(new RequestTiming(), callback);
}

/** The timing store of the current request, if the code runs inside one. */
export function currentRequestTiming(): RequestTiming | undefined {
    return storage.getStore();
}

/** Time an asynchronous task under `name` for the current request, if any. */
export function timed<T>(name: string, task: () => Promise<T>): Promise<T> {
    const timing = storage.getStore();
    if (!timing) {
        return task();
    }
    const start = performance.now();
    return task().finally(() => timing.add(name, performance.now() - start));
}

/** Time a synchronous task under `name` for the current request, if any. */
export function timedSync<T>(name: string, task: () => T): T {
    const timing = storage.getStore();
    if (!timing) {
        return task();
    }
    const start = performance.now();
    try {
        return task();
    } finally {
        timing.add(name, performance.now() - start);
    }
}
