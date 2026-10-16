import { CLOUD_RECONNECT_POLICY, CloudReconnectPolicy } from './reconnectPolicy.js';

describe('CloudReconnectPolicy', () => {
    let now: number;
    let random: number;
    let policy: CloudReconnectPolicy;

    beforeEach(() => {
        now = 1_000_000;
        random = 0;
        policy = new CloudReconnectPolicy({ now: () => now, random: () => random });
    });

    /** One failed handshake after another, `gapMs` apart; answers each wait. */
    const failures = (count: number, gapMs: number = 0): Array<number> => Array.from({ length: count }, () => {
        policy.noteHandshake();
        const delay = policy.nextDelay();
        now += gapMs;
        return delay;
    });

    it('doubles the wait with every failure up to 30 s, jittered within the upper half', () => {
        // Each handshake ten minutes apart, so the cap stays out of it.
        expect(failures(7, 10 * 60_000)).toEqual([500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000]);

        policy.reset();
        random = 0.999;
        const highest = failures(7, 10 * 60_000);
        expect(highest.slice(0, 5)).toEqual([1_000, 1_999, 3_998, 7_996, 15_992]);
        expect(Math.max(...highest)).toBeLessThanOrEqual(CLOUD_RECONNECT_POLICY.maxDelayMs);
        expect(highest.at(-1)).toBeGreaterThan(29_000);
    });

    it('waits at least what the relay named, plus up to a second of jitter', () => {
        random = 0.5;
        expect(policy.nextDelay({ retryAfterSeconds: 60 })).toBe(60_500);
        expect(policy.nextDelay({ retryAfterSeconds: 5 })).toBe(5_500);
        // A named wait shorter than the backoff does not shorten it: the seventh failure waits 22.5 s.
        for (let failure = 0; failure < 4; failure++) {
            policy.nextDelay();
        }
        expect(policy.nextDelay({ retryAfterSeconds: 1 })).toBe(22_500);
    });

    it('allows at most eight handshakes in any minute', () => {
        expect(failures(7, 1_000)).toEqual([500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000]);
        // The eighth handshake fits; the ninth must wait until the first is a minute old.
        policy.noteHandshake();
        const first = 1_000_000;
        expect(policy.nextDelay()).toBe(first + 60_000 - now);
        expect(policy.startDelay()).toBe(first + 60_000 - now);

        now = first + 60_000;
        expect(policy.startDelay()).toBe(0);
    });

    it("does not count a draining relay's refusals, and follows its wait without growing the backoff", () => {
        random = 0.5;
        for (let refusal = 0; refusal < 20; refusal++) {
            policy.noteHandshake().exempt();
            expect(policy.nextDelay({ retryAfterSeconds: 1, exempt: true })).toBe(1_500);
            now += 1_500;
        }
        expect(policy.failures).toBe(0);
        expect(policy.startDelay()).toBe(0);
    });

    it('starts small again after a connection that held a minute, not after a short one', () => {
        failures(5, 10 * 60_000);
        policy.noteConnected();
        now += CLOUD_RECONNECT_POLICY.stableAfterMs - 1;
        policy.noteLost();
        expect(policy.failures).toBe(5);

        policy.noteConnected();
        now += CLOUD_RECONNECT_POLICY.stableAfterMs;
        policy.noteLost();
        expect(policy.failures).toBe(0);
        expect(policy.nextDelay()).toBe(500);
    });
});
