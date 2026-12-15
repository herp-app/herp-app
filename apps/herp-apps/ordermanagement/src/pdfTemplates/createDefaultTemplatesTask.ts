import type { IAppTask, IAppTaskResponse } from "herp-types";
import type { IDefaultTemplatesResult, IPdfTemplatesClient } from "./createDefaultTemplates.js";
import { createDefaultTemplates, versionedKey } from "./createDefaultTemplates.js";

/**
 * @file The app task "Create default PDF templates" on the app page. It asks first, then creates the
 * default templates in the pdf app (createDefaultTemplates.ts) and answers with what it did. The
 * status answers the last run, so the page shows it again when it is opened. A second start while
 * a run is in flight joins that run instead of creating the templates twice.
 */

/** The parts of a registered task the registration sets (herp-app's HerpAppTask). */
export interface ITaskHandle<Start, Status> {
    onStart(callback: () => Promise<IAppTaskResponse<Start>>): void;
    onStatus(callback: () => Promise<IAppTaskResponse<Status>>): void;
}

/** The slice of HerpApp the registration needs (mockable in specs). */
export interface ITaskHost {
    task<Start, Status = Start>(configuration: IAppTask): ITaskHandle<Start, Status>;
}

type TaskResponse = IAppTaskResponse<IDefaultTemplatesResult | null>;

export function registerCreateDefaultTemplatesTask(host: ITaskHost, client: IPdfTemplatesClient, version: string): void {
    const task = host.task<IDefaultTemplatesResult | null>({
        name: "createDefaultPdfTemplates",
        title: "Create default PDF templates",
        path: "/tasks/create-default-pdf-templates",
        confirmDialogTitle: "Create default PDF templates?",
        confirmDialogText: "Creates the PDF templates \"orderConfirmation\" and \"quote\" in the PDF Documents app, the quote only with the feature Inquiries. "
            + `An existing template is never changed: when its key is taken, the new version is created inactive next to it, under the key with the app version (for example "${versionedKey("quote", version)}").`,
        confirmDialogButtonText: "Create",
    });

    let last: TaskResponse = { done: true, data: null };
    let running: Promise<TaskResponse> | undefined;

    task.onStart(() => {
        running ??= createDefaultTemplates(client, version)
            .then((result): TaskResponse => {
                last = { done: true, data: result };
                return last;
            })
            .finally(() => {
                running = undefined;
            });
        return running;
    });
    task.onStatus(async () => last);
}
