import type { FastifyInstance } from "fastify";
import type { DocumentService } from "../documents/documentService.js";
import { readOverrides, readScopes } from "../nodes/createPdfNode.js";

interface IPreviewBody {
    /** Machine name of the template, read in `tenant`. */
    templateKey?: string;
    /** An exact template record instead of the key. */
    template?: string;
    /** Tenant to read the template, its stationery and the assets in. */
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

/**
 * The preview the editing widget shows: the SAME html the pdf is printed
 * from, with the editable slots marked.
 *
 * The record travels in the request body, it is not read here: the widget got
 * it from the workflow, which loaded it with the job's permissions. This app
 * cannot widen that, and needs no content permission to serve the preview.
 */
export function registerPreviewRoutes(fastify: FastifyInstance, documents: DocumentService): void {

    // Under /api: the web app reaches an app through the core's proxy at /apps/<app>/api/…, and the
    // proxy hands the path on WITH its /api segment (as ordermanagement's /api/price/resolve).
    fastify.post<{ Body: IPreviewBody }>("/api/preview", async (request, reply) => {
        const template = templateRef(request.body);
        if (!template) {
            return reply.code(400).send({ error: "A template key (or a pinned template) is required" });
        }
        const preview = await documents.preview({
            template,
            tenant: request.body.tenant,
            data: request.body.data,
            scopes: readScopes(request.body.scopes),
            currentUser: request.body.currentUser,
            overrides: readOverrides(request.body.overrides),
        });
        // JSON with the markup as a string: the widget puts it into a shadow
        // root itself, so nothing here is ever served as a page to render.
        return reply.send(preview);
    });

    // The pdf itself, for "download without a workflow" — the same pipeline,
    // so what a user downloads here is what the workflow would store.
    fastify.post<{ Body: IPreviewBody }>("/api/render", async (request, reply) => {
        const template = templateRef(request.body);
        if (!template) {
            return reply.code(400).send({ error: "A template key (or a pinned template) is required" });
        }
        const pdf = await documents.pdf({
            template,
            tenant: request.body.tenant,
            data: request.body.data,
            scopes: readScopes(request.body.scopes),
            currentUser: request.body.currentUser,
            overrides: readOverrides(request.body.overrides),
        });
        return reply.type("application/pdf").send(pdf);
    });
}
