import type { IAppTaskResponse } from 'herp-types';
import Axios from 'axios';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';

/**
 * @file The tasks an app offers its operator — start one, ask how it is going.
 *
 * Both calls go out to the running process over its core-facing port, and both are deliberately
 * forgiving in different ways: a status poll never fails (the manage page asks for every task at
 * once), while a start says plainly when the app named no such task or did not answer.
 */

/**
 * gets status information from a task of an app
 *
 * @param {string} id identification of an registered app
 * @return {*}  {App}
 * @memberof AppService
 */
export async function getTaskStatus(service: AppService, id: string, taskName: string): Promise<IAppTaskResponse<any>> {
    const app = service.requireAppById(id);
    const endpoints = (app.endpoints ?? []) as Array<{ task?: { name: string; path: string } }>;
    const task = endpoints.find(e => e.task && e.task.name === taskName);

    // A status poll is a soft request: the UI checks every task when
    // the manage page opens. An unknown task, an instant task with no
    // status route, or an offline app are all "nothing running"
    // here — return done:true instead of throwing, so the poll never
    // surfaces a 500 the user sees as an error toast. Genuine offline
    // is reported by the dedicated health probe instead.
    if (!task?.task?.path) {
        return { data: undefined, done: true };
    }

    try {
        const response = await Axios.get<IAppTaskResponse<any>>(
            `http://${app.host}:${app.port}${task.task.path}`,
            { timeout: 5000 },
        );
        return response.data;
    } catch (e) {
        return { data: undefined, done: true };
    }
}

/**
 * starts a task of an app
 *
 * @param {string} id identification of an registered app
 * @return {*}  {App}
 * @memberof AppService
 */
export async function startTask(service: AppService, id: string, taskName: string): Promise<IAppTaskResponse<any>> {
    const app = service.requireAppById(id);
    const task = app.endpoints.find(e => e.task && e.task.name === taskName);

    // An unknown name is the caller's mistake and deserves saying so — reading `.path` off
    // nothing turned it into a 500 with a stack trace instead.
    if (!task?.task?.path) {
        throw new AppError('badData', `The app offers no task named "${taskName}".`);
    }

    // Bounded like every other call to an app: a start answers immediately (202 for long
    // work), so an app that does not answer within this is simply not reachable. An app that DID
    // answer, with an error status, is reachable and failed on its side — say so, with what it
    // sent, instead of reporting a connection problem the operator then hunts in the network.
    const response = await Axios.post<IAppTaskResponse<any>>(
        `http://${app.host}:${app.port}${task.task.path}`,
        {},
        { timeout: 15000 },
    ).catch((error: unknown) => {
        if (Axios.isAxiosError(error) && error.response) {
            throw new AppError(
                'runtimeError',
                `The app answered the start of "${taskName}" with HTTP ${error.response.status}${describeBody(error.response.data)}.`,
            );
        }
        throw new AppError('noConnection', "no connection to app");
    });

    return response.data;
}

/** The app's error body, shortened, as a suffix — or nothing when it sent none. */
function describeBody(data: unknown): string {
    const text = typeof data === 'string' ? data : data === undefined || data === null ? '' : JSON.stringify(data);
    const trimmed = text.trim();
    return trimmed ? `: ${trimmed.slice(0, 300)}` : '';
}
