import { CLOUD_MAX_CLOCK_OFFSET_MS } from 'herp-core/cloud';
import { CloudClock } from './cloudClock.js';

/**
 * @file Spec of the corrected clock: taking over a peer's time, and ignoring one beyond the
 * protocol limit.
 */

const LOCAL_NOW = Date.parse('2026-10-15T12:00:00.000Z');
const MINUTE = 60_000;

function at(offsetMs: number): string {
    return new Date(LOCAL_NOW + offsetMs).toISOString();
}

describe('CloudClock', () => {
    let clock: CloudClock;

    beforeEach(() => {
        clock = new CloudClock(() => LOCAL_NOW);
    });

    it('runs on the local clock until a peer reports its own', () => {
        expect(clock.now('relay')).toBe(LOCAL_NOW);
        expect(clock.nowSeconds('api')).toBe(Math.floor(LOCAL_NOW / 1000));
        expect(clock.offsets()).toEqual({});
        expect(clock.problems()).toEqual([]);
    });

    it('takes over a server time per peer', () => {
        expect(clock.applyServerTime(at(5 * MINUTE), 'relay')).toBe(true);
        expect(clock.applyServerTime(at(-30_000), 'api')).toBe(true);
        expect(clock.now('relay')).toBe(LOCAL_NOW + 5 * MINUTE);
        expect(clock.now('api')).toBe(LOCAL_NOW - 30_000);
        expect(clock.offsets()).toEqual({ relay: 5 * MINUTE, api: -30_000 });
    });

    it('ignores an offset beyond the protocol limit, keeps the last good one and reports it', () => {
        clock.applyServerTime(at(2_000), 'relay');
        expect(clock.applyServerTime(at(24 * 60 * MINUTE), 'relay')).toBe(false);
        expect(clock.now('relay')).toBe(LOCAL_NOW + 2_000);
        expect(clock.problems()).toEqual([expect.stringContaining("The relay's clock is 24 hours ahead of this server's")]);

        expect(clock.applyServerTime(at(-(CLOUD_MAX_CLOCK_OFFSET_MS + 1)), 'api')).toBe(false);
        expect(clock.problems()).toEqual(expect.arrayContaining([expect.stringContaining("cloud-api's clock is 10 minutes behind this server's")]));
    });

    it('keeps the next token within the bound after a far-off report', () => {
        clock.applyServerTime(at(7 * 24 * 60 * MINUTE), 'relay');
        expect(Math.abs(clock.nowSeconds('relay') * 1000 - LOCAL_NOW)).toBeLessThanOrEqual(CLOUD_MAX_CLOCK_OFFSET_MS);
    });

    it('accepts exactly the protocol limit', () => {
        expect(clock.applyServerTime(at(CLOUD_MAX_CLOCK_OFFSET_MS), 'relay')).toBe(true);
    });

    it('drops the problem once the peer reports a believable time again', () => {
        clock.applyServerTime(at(60 * MINUTE), 'relay');
        expect(clock.problems()).toHaveLength(1);
        clock.applyServerTime(at(1_000), 'relay');
        expect(clock.problems()).toEqual([]);
        expect(clock.offsets()).toEqual({ relay: 1_000 });
    });

    it('ignores an unreadable time', () => {
        expect(clock.applyServerTime(undefined, 'relay')).toBe(false);
        expect(clock.applyServerTime('yesterday', 'relay')).toBe(false);
        expect(clock.offsets()).toEqual({});
    });

    it("reads cloud-api's Date header, moving only beyond its one-second resolution", () => {
        const header = (offsetMs: number): string => new Date(LOCAL_NOW + offsetMs).toUTCString();
        expect(clock.applyDateHeader(header(1_500))).toBe(false);
        expect(clock.offsets()).toEqual({});
        expect(clock.applyDateHeader(header(5_000))).toBe(true);
        expect(clock.offsets()).toEqual({ api: 5_000 });
        expect(clock.applyDateHeader(header(6_000))).toBe(false);
        expect(clock.applyDateHeader(header(11 * MINUTE))).toBe(false);
        expect(clock.offsets()).toEqual({ api: 5_000 });
        expect(clock.applyDateHeader(null)).toBe(false);
    });

    it('forgets everything on reset', () => {
        clock.applyServerTime(at(MINUTE), 'relay');
        clock.applyServerTime(at(60 * MINUTE), 'api');
        clock.reset();
        expect(clock.offsets()).toEqual({});
        expect(clock.problems()).toEqual([]);
    });
});
