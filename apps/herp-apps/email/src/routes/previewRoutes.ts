import type { FastifyInstance } from "fastify";
import type { MailService } from "../mails/mailService.js";
import { callerOf } from "herp-types/utils";
import { readOverrides, readScopes } from "../nodes/sendMailNode.js";

/**
 * @file The preview the editing widget shows: the SAME html the mail is sent
 * with, its images inlined and its editable slots marked. The record travels
 * in the request body, loaded by the workflow with the job's permissions; the
 * app does not read it. The template and every image it binds are read with
 * this app's own grant, in the tenant the request names — so a logged-in user
 * sees in the preview each image asset whose hid the bound data holds. That is
 * no wider than the default User role, which reads all assets, but it does
 * pass by a role that narrows asset reads. The user the core forwards with the
 * request is the signature's `currentUser`, unless the body names one.
 */

interface IPreviewBody {
    /** Machine name of the template, read in `tenant`. */
    templateKey?: string;
    /** An exact template record instead of the key. */
    template?: string;
    /** Tenant to read the template and the images in. */
    tenant?: string;
    data?: unknown;
    scopes?: unknown;
    overrides?: unknown;
    currentUser?: unknown;
}

/** The template a request names: its key, else a pinned record. */
function templateRef(body: IPreviewBody | undefined): { key?: string; hid?: string } | undefined {
    const key = typeof body?.templateKey === "string" ? body.templateKey.trim() : "";
    const hid = typeof body?.template === "string" ? body.template.trim() : "";
    if (key) return { key };
    return hid ? { hid } : undefined;
}

export function registerPreviewRoutes(fastify: FastifyInstance, mails: MailService): void {

    // Under /api: the web app reaches an app through the core's proxy at /apps/<app>/api/…, and the
    // proxy hands the path on WITH its /api segment.
    fastify.post<{ Body: IPreviewBody }>("/api/preview", async (request, reply) => {
        const template = templateRef(request.body);
        if (!template) {
            return reply.code(400).send({ error: "A template key (or a pinned template) is required" });
        }
        const preview = await mails.preview({
            template,
            tenant: typeof request.body.tenant === "string" && request.body.tenant ? request.body.tenant : undefined,
            data: request.body.data,
            scopes: readScopes(request.body.scopes),
            currentUser: request.body.currentUser ?? undefined,
            caller: callerOf(request.headers),
            overrides: readOverrides(request.body.overrides),
        });
        // JSON with the markup as a string: the widget puts it into a shadow root itself, so
        // nothing here is ever served as a page to render.
        return reply.send(preview);
    });
}
