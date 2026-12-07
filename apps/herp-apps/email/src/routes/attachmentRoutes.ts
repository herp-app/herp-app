import type { FastifyInstance, FastifyRequest } from "fastify";
import type { MailAttachments } from "../attachments/mailAttachments.js";
import { callerOf } from "herp-types/utils";
import { hidPattern } from "herp-types";
import { MAIL_TYPE } from "../mails/herpSource.js";
import { readFailure } from "../attachments/mailGone.js";

/**
 * @file The attachment widget's routes: the list of a mail's attachments and
 * one of them as a download, both loaded from the mail server — and the
 * guards every route about a mail uses (bodyRoutes too). A mail gone from
 * its server answers 410 with `gone: true`; any other failure answers 404.
 *
 * Only for a logged-in user: the core's `/apps/<app>/api` proxy names the
 * user it authenticated in `x-herp-caller` (and strips one a client sends);
 * a request without it came another way — the core's unauthenticated
 * `/apps/<app>/ui` proxy reaches the same routes — and is refused. The app
 * reads the mail with its own rights: a logged-in user who knows a mail's
 * hid gets its attachments, even without the right to read that mail. This
 * is still open and must be settled before a deploy.
 */

export interface IMailParams {
    mail: string;
}

interface IAttachmentParams extends IMailParams {
    index: string;
}

export interface ITenantQuery {
    tenant?: string;
}

export const MAIL_HID = hidPattern(MAIL_TYPE);

export function tenantOf(query: ITenantQuery | undefined): string | undefined {
    return typeof query?.tenant === "string" && query.tenant.trim().length > 0 ? query.tenant.trim() : undefined;
}

/** A Content-Disposition that carries any file name: ASCII fallback plus the UTF-8 form (RFC 6266). */
export function contentDisposition(filename: string): string {
    const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    // RFC 5987 leaves fewer characters bare than encodeURIComponent: ' ( ) * are escaped too.
    const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Refuses a request that did not come through the core's authenticated proxy. */
export function anonymous(request: FastifyRequest): boolean {
    return callerOf(request.headers) === undefined;
}

export function registerAttachmentRoutes(fastify: FastifyInstance, attachments: MailAttachments): void {

    fastify.get<{ Params: IMailParams; Querystring: ITenantQuery }>("/api/mails/:mail/attachments", async (request, reply) => {
        if (anonymous(request)) return reply.code(401).send({ error: "Login required" });
        if (!MAIL_HID.test(request.params.mail)) return reply.code(400).send({ error: "Not a mail" });
        try {
            return reply.send({ attachments: await attachments.list(request.params.mail, tenantOf(request.query)) });
        } catch (e) {
            const failure = readFailure(e);
            return reply.code(failure.status).send(failure.body);
        }
    });

    fastify.get<{ Params: IAttachmentParams; Querystring: ITenantQuery }>("/api/mails/:mail/attachments/:index", async (request, reply) => {
        if (anonymous(request)) return reply.code(401).send({ error: "Login required" });
        const index = Number(request.params.index);
        if (!MAIL_HID.test(request.params.mail) || !Number.isInteger(index) || index < 0) return reply.code(400).send({ error: "Not an attachment" });
        try {
            const { info, content } = await attachments.open(request.params.mail, index, tenantOf(request.query));
            return reply
                .header("content-type", info.contentType)
                .header("content-disposition", contentDisposition(info.filename))
                // Served as a download, never rendered: an html attachment must not run on herp's origin.
                .header("x-content-type-options", "nosniff")
                .header("content-security-policy", "sandbox")
                .send(content);
        } catch (e) {
            const failure = readFailure(e);
            return reply.code(failure.status).send(failure.body);
        }
    });
}
