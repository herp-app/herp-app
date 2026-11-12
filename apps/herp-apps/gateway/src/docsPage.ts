import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { FastifyInstance } from "fastify";

/**
 * @file The api docs page the app serves on its ui side (`GET /docs`), which the core shows in the
 * API Docs dashboard through an embedded layout. It is Swagger UI from the files `@fastify/swagger-ui`
 * ships, served from this app, so the page loads nothing from outside. Its document is the ui-side
 * `openapi.json` next to it. The page tells the embedding layout its height, so the frame grows with
 * the docs instead of scrolling inside.
 */

/** The Swagger UI files the page loads, by the name it asks for. Nothing else is served from the folder. */
const SWAGGER_FILES: Readonly<Record<string, string>> = {
    "swagger-ui.css": "text/css; charset=utf-8",
    "swagger-ui-bundle.js": "text/javascript; charset=utf-8",
};

// Its own file, not inline: a content security policy in front of the app may refuse inline scripts.
const INIT_SCRIPT = `
window.ui = SwaggerUIBundle({ url: "openapi.json", dom_id: "#docs", deepLinking: false, tryItOutEnabled: false });
new ResizeObserver(function () {
    window.parent.postMessage({ type: "changeHeight", height: document.documentElement.scrollHeight }, "*");
}).observe(document.body);
`;

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>API Docs</title>
<link rel="stylesheet" href="docs/assets/swagger-ui.css">
<style>body { margin: 0; } .swagger-ui .topbar { display: none; }</style>
</head>
<body>
<div id="docs"></div>
<script src="docs/assets/swagger-ui-bundle.js"></script>
<script src="docs/assets/init.js"></script>
</body>
</html>
`;

function swaggerFolder(): string {
    return join(dirname(createRequire(import.meta.url).resolve("@fastify/swagger-ui/package.json")), "static");
}

export function registerDocsPage(instance: FastifyInstance): void {
    const folder = swaggerFolder();
    const files = new Map<string, Buffer>();

    instance.get("/docs", async (_request, reply) => reply.type("text/html; charset=utf-8").send(PAGE));

    instance.get<{ Params: { file: string } }>("/docs/assets/:file", async (request, reply) => {
        const name = request.params.file;
        if (name === "init.js") {
            return reply.type("text/javascript; charset=utf-8").send(INIT_SCRIPT);
        }
        const type = SWAGGER_FILES[name];
        if (type === undefined) {
            return reply.status(404).send({ message: "Not found." });
        }
        const content = files.get(name) ?? readFileSync(join(folder, name));
        files.set(name, content);
        return reply.type(type).header("cache-control", "public, max-age=86400").send(content);
    });
}
