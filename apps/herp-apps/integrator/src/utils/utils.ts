export type DeepPartial<T> = T extends Function ? T : (T extends object ? { [P in keyof T]?: DeepPartial<T[P]>; } : T);

export function priceRound(price: number): number {
    return Math.ceil(price * 100) / 100;
}

export interface RetryOptions {
    /** Total attempts including the first one. Default 3. */
    attempts?: number;
    /** Delay before the first retry; doubles per attempt. Default 250 ms. */
    baseDelayMs?: number;
}

/**
 * Run `fn`, retrying with exponential backoff on failure.
 * Every error is treated as potentially transient — the bound on attempts is
 * the safety valve, callers dead-letter whatever still fails afterwards.
 */
export async function retryWithBackoff<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
    const attempts = Math.max(1, options.attempts ?? 3);
    const baseDelayMs = options.baseDelayMs ?? 250;
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
        try {
            return await fn();
        } catch (e) {
            lastError = e;
            if (attempt < attempts - 1) {
                await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** attempt));
            }
        }
    }
    throw lastError;
}