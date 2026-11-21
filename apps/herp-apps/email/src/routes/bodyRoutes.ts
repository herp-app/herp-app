import type { FastifyInstance } from "fastify";
import type { MailBodies } from "../bodies/mailBodies.js";
import type { IMailParams, ITenantQuery } from "./attachmentRoutes.js";
import { anonymous, MAIL_HID, tenantOf } from "./attachmentRoutes.js";
import { readFailure } from "../attachments/mailGone.js";

/**
 * @file The route of the `mailHtmlBody` widget: a mail's html, read from the mail server with its
 * inline pictures written in (MailBodies). The same guards as the attachment routes: only a
 * request through the core's authenticated proxy, only a mail hid, the tenant as a query
 * parameter. A mail without html answers `{}` — the widget shows the text. A mail gone from its
 * server answers 410 with `gone: true` (or 200 with `gone: true` when herp stored its html); any
 * other failure answers 404.
 */

export function registerBodyRoutes(fastify: FastifyInstance, bodies: MailBodies): void {

    fastify.get<{ Params: IMailParams; Querystring: ITenantQuery }>("/api/mails/:mail/body", async (request, reply) => {
        if (anonymous(request)) return reply.code(401).send({ error: "Login required" });
        if (!MAIL_HID.test(request.params.mail)) return reply.code(400).send({ error: "Not a mail" });
        try {
            return reply.send(await bodies.body(request.params.mail, tenantOf(request.query)));
        } catch (e) {
            const failure = readFailure(e);
            return reply.code(failure.status).send(failure.body);
        }
    });
}
