import { CLOUD_TUNNEL_BYTE_BUDGETS, CLOUD_TUNNEL_LIMITS } from 'herp-core/cloud';
import { CloudByteBudget } from './byteBudget.js';

/**
 * @file Spec of the byte budget of the tunnel: reserving, giving back and refilling.
 */

const MIB = 1024 * 1024;

describe('CloudByteBudget', () => {
    let now: number;
    const clock = () => now;

    beforeEach(() => {
        now = 1_000_000;
    });

    it('stays below the relay in burst and refill, with room for a full window of answers', () => {
        const { relayInbound, coreOutbound } = CLOUD_TUNNEL_BYTE_BUDGETS;
        expect(coreOutbound.capacityBytes).toBeLessThan(relayInbound.capacityBytes);
        expect(coreOutbound.refillBytesPerSecond).toBeLessThan(relayInbound.refillBytesPerSecond);
        expect(coreOutbound.capacityBytes).toBeGreaterThanOrEqual(CLOUD_TUNNEL_LIMITS.maxInFlight * CLOUD_TUNNEL_LIMITS.maxBodyBytes);
    });

    it('reserves until the bucket is spent, then names the seconds until it holds enough again', () => {
        const budget = new CloudByteBudget({ capacityBytes: 4 * MIB, refillBytesPerSecond: MIB, now: clock });
        for (let index = 0; index < 4; index++) {
            expect(budget.reserve(MIB)).toBeUndefined();
        }
        expect(budget.reserve(MIB)).toBe(1);
        expect(budget.reserve(3 * MIB)).toBe(3);

        now += 500;
        expect(budget.reserve(MIB)).toBe(1);
        now += 500;
        expect(budget.reserve(MIB)).toBeUndefined();
    });

    it('gives back what a reservation did not send, takes what it sent beyond, and never holds more than its capacity', () => {
        const budget = new CloudByteBudget({ capacityBytes: 2 * MIB, refillBytesPerSecond: MIB, now: clock });
        expect(budget.reserve(MIB)).toBeUndefined();
        budget.settle(MIB, 1024);
        expect(budget.available).toBe(2 * MIB - 1024);

        expect(budget.reserve(MIB)).toBeUndefined();
        budget.settle(MIB, MIB + 2048);
        expect(budget.available).toBe(MIB - 1024 - 2048);

        now += 10_000;
        expect(budget.available).toBe(2 * MIB);
    });

    it('does not refill on a clock that steps back', () => {
        const budget = new CloudByteBudget({ capacityBytes: 2 * MIB, refillBytesPerSecond: MIB, now: clock });
        expect(budget.reserve(2 * MIB)).toBeUndefined();
        now -= 5_000;
        expect(budget.available).toBe(0);
        now += 5_500;
        expect(budget.available).toBe(MIB / 2);
    });
});
