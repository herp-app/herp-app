import { CLOUD_TUNNEL_LIMITS } from 'herp-core/cloud';
import { CLOUD_TUNNEL_REQUEST_RATE, CloudRequestRate } from './requestRate.js';

/**
 * @file Spec of the sliding window that limits the requests taken from the tunnel.
 */

/** Notes `count` events and answers how many were within the limit. */
function noteMany(rate: CloudRequestRate, count: number): number {
    let within = 0;
    for (let index = 0; index < count; index++) {
        within += rate.note() ? 1 : 0;
    }
    return within;
}

/** The rate of `request` events on one socket, counted in a sliding window. */
describe('CloudRequestRate', () => {
    let now: number;
    const limit = { windowMs: 1_000, maxRequests: 10 };

    beforeEach(() => {
        now = 5_000;
    });

    it('takes up to the limit within a window, and refuses from the next one on', () => {
        const rate = new CloudRequestRate(limit, () => now);
        expect(noteMany(rate, 10)).toBe(10);
        expect(rate.note()).toBe(false);
    });

    it("counts the previous window's events by the share the sliding window still covers", () => {
        const rate = new CloudRequestRate(limit, () => now);
        expect(noteMany(rate, 10)).toBe(10);
        // Halfway into the next window, half of the last one still counts: room for five.
        now += 1_500;
        expect(noteMany(rate, 6)).toBe(5);
    });

    it('forgets everything after a whole window without events', () => {
        const rate = new CloudRequestRate(limit, () => now);
        expect(noteMany(rate, 10)).toBe(10);
        now += 2_000;
        expect(noteMany(rate, 10)).toBe(10);
    });

    it('lies far above what the slots let a core serve', () => {
        // Every slot turned over at least sixty times a second.
        expect(CLOUD_TUNNEL_REQUEST_RATE.maxRequests / (CLOUD_TUNNEL_REQUEST_RATE.windowMs / 1_000)).toBeGreaterThanOrEqual(60 * CLOUD_TUNNEL_LIMITS.maxInFlight);
    });
});
