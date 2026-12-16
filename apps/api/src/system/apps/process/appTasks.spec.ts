import { jest } from '@jest/globals';
import Axios, { AxiosError, type AxiosResponse } from 'axios';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import { startTask } from './appTasks.js';

/**
 * @file Tests the start of an app task: an unknown task, an app that answers with an error and an
 * app that does not answer each give their own error.
 */

const TASK = { name: 'article-import', path: '/tasks/article-import' };

function serviceWith(endpoints: Array<{ task?: { name: string; path: string } }>): AppService {
    return {
        requireAppById: () => ({ host: 'example-app', port: 6100, endpoints }),
    } as unknown as AppService;
}

function answered(status: number, data: unknown): AxiosError {
    const response = { status, data, statusText: '', headers: {}, config: {} } as unknown as AxiosResponse;
    return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', undefined, undefined, response);
}

async function failure(run: Promise<unknown>): Promise<AppError> {
    try {
        await run;
    } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        return error as AppError;
    }
    throw new Error('expected the start to fail');
}

describe('starting an app task', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('refuses a task the app does not offer', async () => {
        const error = await failure(startTask(serviceWith([]), 'App.1', 'missing'));
        expect(error.status).toBe('badData');
        expect(error.message).toContain('"missing"');
    });

    it('returns what the app answered', async () => {
        jest.spyOn(Axios, 'post').mockResolvedValue({ data: { done: false, percentage: 0 } });
        await expect(startTask(serviceWith([{ task: TASK }]), 'App.1', TASK.name)).resolves.toEqual({ done: false, percentage: 0 });
        expect(Axios.post).toHaveBeenCalledWith('http://example-app:6100/tasks/article-import', {}, expect.objectContaining({ timeout: 15000 }));
    });

    // The app was reachable and failed on its own side: the operator has to read that as the
    // app's error, not go looking for a network problem.
    it('reports an error answer of the app as the app failing, with what it sent', async () => {
        jest.spyOn(Axios, 'post').mockRejectedValue(answered(500, { statusCode: 500, error: 'Internal Server Error', message: "Cannot read properties of undefined (reading 'fileServer')" }));
        const error = await failure(startTask(serviceWith([{ task: TASK }]), 'App.1', TASK.name));
        expect(error.status).toBe('runtimeError');
        expect(error.message).toContain('HTTP 500');
        expect(error.message).toContain("reading 'fileServer'");
    });

    it('reports an app that did not answer as unreachable', async () => {
        jest.spyOn(Axios, 'post').mockRejectedValue(new AxiosError('connect ECONNREFUSED', 'ECONNREFUSED'));
        const error = await failure(startTask(serviceWith([{ task: TASK }]), 'App.1', TASK.name));
        expect(error.status).toBe('noConnection');
        expect(error.message).toBe('no connection to app');
    });
});
