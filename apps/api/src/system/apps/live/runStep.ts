import AppInstallDocumentService from './AppInstallDocument.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The step helper of a run (install, update, uninstall). The live document shows each step
 * as running, done or failed. `runStep` writes these states around a piece of work, so every flow
 * reports a failure the same way. `failRun` ends a run from a place that is no step of its own.
 */

/**
 * Runs the work of one step. The step is marked running, then done. When the work throws, the step
 * is marked failed with the reason, `onFailure` runs, the run ends as failed and the error is
 * thrown again. `onFailure` is for what has to be undone before the run ends.
 */
export async function runStep<T>(
    appHid: string,
    step: string,
    work: () => Promise<T> | T,
    onFailure?: () => Promise<void> | void,
): Promise<T> {
    const run = AppInstallDocumentService.getInstance();
    run.setStep(appHid, step, 'running');
    try {
        const result = await work();
        run.setStep(appHid, step, 'done');
        return result;
    } catch (error) {
        const message = errorMessage(error);
        run.setStep(appHid, step, 'failed', message);
        await onFailure?.();
        run.finish(appHid, 'failed', message);
        throw error;
    }
}

/**
 * Ends a run as failed and throws the error again. With `step` that step is marked failed with the
 * reason first. Without it, the steps that still run are marked failed by the document itself.
 */
export function failRun(appHid: string, error: unknown, step?: string): never {
    const run = AppInstallDocumentService.getInstance();
    const message = errorMessage(error);
    if (step) {
        run.setStep(appHid, step, 'failed', message);
    }
    run.finish(appHid, 'failed', message);
    throw error;
}
