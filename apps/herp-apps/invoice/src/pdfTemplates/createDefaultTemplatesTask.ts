import type { IAppTask, IAppTaskResponse } from "herp-types";
import type { IDefaultTemplatesResult, IPdfTemplatesClient } from "./createDefaultTemplates.js";
import { createDefaultTemplates, versionKeyOf } from "./createDefaultTemplates.js";
import type { IDefaultTemplate } from "./defaultTemplates.js";
import { DEFAULT_TEMPLATES, GERMAN_TEMPLATES } from "./defaultTemplates.js";

/**
 * @file The app tasks "Create default PDF template" and "Create German PDF template" on the app
 * page. Each asks first, then creates the invoice template in the pdf app (createDefaultTemplates.ts),
 * in English or in German, and answers with what it did. Both use the key `invoice`, so an admin runs
 * the one for the language their invoices print in. The status answers the last run, so the page
 * shows it again when it is opened. A second start while a run is in flight joins that run instead
 * of creating the template twice.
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

/** The text of the confirmation dialog: what the task creates and that it never changes a template. */
function confirmText(templates: ReadonlyArray<IDefaultTemplate>, version: string, language: string): string {
    const [template] = templates;
    if (!template) throw new Error("A template task needs a template");
    return `Creates the PDF template "${template.key}"${language} in the PDF Documents app. It prints invoices, credit notes, corrected, prepayment and partial invoices. `
        + `An existing template is never changed: when its key is taken, the new version is created inactive next to it, under the key with the app version ("${versionKeyOf(template, version)}").`;
}

/** Registers a task that creates `templates`. */
function registerTemplatesTask(host: ITaskHost, client: IPdfTemplatesClient, version: string, configuration: IAppTask, templates: ReadonlyArray<IDefaultTemplate>): void {
    const task = host.task<IDefaultTemplatesResult | null>(configuration);

    let last: TaskResponse = { done: true, data: null };
    let running: Promise<TaskResponse> | undefined;

    task.onStart(() => {
        running ??= createDefaultTemplates(client, version, templates)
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

/** The task that creates the English invoice template. */
export function registerCreateDefaultTemplatesTask(host: ITaskHost, client: IPdfTemplatesClient, version: string): void {
    registerTemplatesTask(host, client, version, {
        name: "createDefaultPdfTemplate",
        title: "Create default PDF template",
        path: "/tasks/create-default-pdf-template",
        confirmDialogTitle: "Create default PDF template?",
        confirmDialogText: confirmText(DEFAULT_TEMPLATES, version, ""),
        confirmDialogButtonText: "Create",
    }, DEFAULT_TEMPLATES);
}

/** The task that creates the German invoice template: German texts, dates and numbers. */
export function registerCreateGermanTemplatesTask(host: ITaskHost, client: IPdfTemplatesClient, version: string): void {
    registerTemplatesTask(host, client, version, {
        name: "createGermanPdfTemplate",
        title: "Create German PDF template",
        path: "/tasks/create-german-pdf-template",
        confirmDialogTitle: "Create German PDF template?",
        confirmDialogText: confirmText(GERMAN_TEMPLATES, version, " with German texts, dates and numbers"),
        confirmDialogButtonText: "Create",
    }, GERMAN_TEMPLATES);
}
