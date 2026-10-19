import nconf from 'nconf';
import type { ISystemLogMessage } from '../systemLogMessages/SystemLogMessageService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import { reportCloudConfigWarnings } from './cloudSettings.js';

describe('reportCloudConfigWarnings', () => {
    const logged: Array<ISystemLogMessage> = [];
    const listener = (log: ISystemLogMessage): void => {
        logged.push(log);
    };

    beforeEach(() => {
        logged.length = 0;
        SystemLogMessageService.getInstance().onLog(listener);
    });

    afterEach(() => {
        SystemLogMessageService.getInstance().offLog(listener);
        nconf.set('cloud', undefined);
    });

    it('logs every warning of the cloud settings as an administration warning', () => {
        nconf.set('cloud', { enabled: 'nein', auditRetentionDays: 0 });
        reportCloudConfigWarnings();
        expect(logged).toEqual([
            expect.objectContaining({ variant: 'warning', category: 'administration', source: 'server', message: expect.stringContaining('cloud.enabled is "nein"') }),
            expect.objectContaining({ variant: 'warning', category: 'administration', message: expect.stringContaining('cloud.auditRetentionDays') }),
        ]);
    });

    it('logs nothing for sound settings', () => {
        nconf.set('cloud', { enabled: 'off' });
        reportCloudConfigWarnings();
        expect(logged).toEqual([]);
    });
});
