import { getCloudConfig } from '../../serverconfig/index.js';
import type { ICloudSettings } from '../../serverconfig/index.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';

/**
 * Puts what the `cloud` server config could not read, or reads as risky, into the system log. Once
 * per boot: `getCloudConfig` itself never logs, because every caller reads the settings anew.
 */
export function reportCloudConfigWarnings(settings: ICloudSettings = getCloudConfig()): void {
    for (const message of settings.warnings) {
        SystemLogMessageService.getInstance().log({ message, variant: 'warning', source: 'server', category: 'administration' });
    }
}
