import AppInstallDocumentService from './AppInstallDocument.js';
import { failRun, runStep } from './runStep.js';

/**
 * @file Tests the step helper of an install, update or uninstall run: a step that works is marked
 * done, a step that fails is marked failed with the reason and ends the run.
 */

const APP = 'App.runStepSpec';
const STEPS = [{ key: 'first', label: 'First' }, { key: 'second', label: 'Second' }];

const run = () => AppInstallDocumentService.getInstance().getRun(APP);
const step = (key: string) => run()?.steps.find((entry) => entry.key === key);

describe('runStep', () => {
    beforeEach(() => {
        AppInstallDocumentService.getInstance().start(APP, 'spec', STEPS);
    });

    it('marks the step running while the work runs and done after it', async () => {
        const result = await runStep(APP, 'first', async () => {
            expect(step('first')?.status).toBe('running');
            return 42;
        });

        expect(result).toBe(42);
        expect(step('first')?.status).toBe('done');
        expect(run()?.status).toBe('running');
    });

    it('marks the step failed with the reason, ends the run and throws the same error', async () => {
        const error = new Error('disk full');

        await expect(runStep(APP, 'first', async () => { throw error; })).rejects.toBe(error);

        expect(step('first')?.status).toBe('failed');
        expect(step('first')?.error).toBe('disk full');
        expect(run()?.status).toBe('failed');
        expect(run()?.error).toBe('disk full');
    });

    it('runs the cleanup after the step is marked failed and before the run ends', async () => {
        const seen: Array<string> = [];

        await expect(runStep(APP, 'first', async () => { throw new Error('no'); }, async () => {
            seen.push(`${step('first')?.status}/${run()?.status}`);
        })).rejects.toThrow('no');

        expect(seen).toEqual(['failed/running']);
        expect(run()?.status).toBe('failed');
    });

    it('uses the text of a thrown value that is no Error', async () => {
        await expect(runStep(APP, 'second', async () => { throw 'plain text'; })).rejects.toBe('plain text');

        expect(step('second')?.error).toBe('plain text');
    });
});

describe('failRun', () => {
    beforeEach(() => {
        AppInstallDocumentService.getInstance().start(APP, 'spec', STEPS);
    });

    it('ends the run with the reason and throws the same error, without an error on a step', () => {
        const error = new Error('broken');
        AppInstallDocumentService.getInstance().setStep(APP, 'first', 'running');

        expect(() => failRun(APP, error)).toThrow(error);

        expect(run()?.status).toBe('failed');
        expect(run()?.error).toBe('broken');
        expect(step('first')?.error).toBeUndefined();
    });

    it('marks the named step failed with the reason', () => {
        expect(() => failRun(APP, new Error('broken'), 'second')).toThrow('broken');

        expect(step('second')?.status).toBe('failed');
        expect(step('second')?.error).toBe('broken');
    });
});
