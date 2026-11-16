import { jest } from '@jest/globals';
import EventLogService from '../../eventLogs/EventLogService.js';
import { announceAppState } from './appState.js';

/**
 * @file Spec of the `app:state` announcement: the one event a lifecycle step sends when an app's
 * state changed (installed, updated, uninstalled, container started or stopped), so an open
 * browser loads the app's page, health and container state again. It has the shape of
 * `app:update`, but its own action. Nothing is sent without a hid, and a failing emit never
 * breaks the step that announces.
 */
describe('announceAppState', () => {

    const HID = 'App.637cb3403a08a75b4489f798';

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('sends app:state under the app hid, with the hid as content', () => {
        // Emitting builds an EventLog through the schema registry, which this unit spec never
        // boots, so the emit is recorded instead.
        const emit = jest.spyOn(EventLogService.getInstance(), 'emit').mockImplementation(() => undefined);

        announceAppState(HID);

        expect(emit.mock.calls.map(([event]) => event)).toEqual([
            { source: ['app', HID], action: 'state', name: 'app:state', payload: { content: HID } },
        ]);
    });

    it('sends nothing without a hid', () => {
        const emit = jest.spyOn(EventLogService.getInstance(), 'emit').mockImplementation(() => undefined);

        announceAppState('');

        expect(emit).not.toHaveBeenCalled();
    });

    it('does not throw when the emit fails', () => {
        jest.spyOn(EventLogService.getInstance(), 'emit').mockImplementation(() => { throw new Error('no schema'); });
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        expect(() => announceAppState(HID)).not.toThrow();
    });
});
