import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import { errorResult, type ToolResult } from "herp-mcp";
import { answer, recordOf, rowsOf } from "./introspectionTools.js";

/**
 * @file The app docs tools of the admin server. list_apps lists the installed apps the caller may
 * see (GET /apps, which needs the permission to read App) and says per app what docs to expect.
 * get_app_docs reads the docs of one app (GET /apps/<hid>/docs, the same permission): without a
 * page the readme and the list of docs pages, with a page that page. The core reads them out of the
 * image the app's container runs or out of the app's image, or asks an app it does not manage on its
 * own docs route.
 *
 * Answers stay lean: the images the core sends as bytes are never passed on, and an image in the
 * markdown becomes "[image left out: <alt>]" with a count. The app is always looked up in the list
 * first, by name or hid, so only a hid the core listed, and of a path-safe shape, goes into a path.
 * When the core has no docs for an app, the answer is a plain text that says so and why.
 */

const READ_ONLY = { readOnlyHint: true };

const APPS_PATH = "/apps";

/** How long a description in list_apps may be. */
const MAX_DESCRIPTION = 200;

/** An app hid that cannot change a URL path. */
const APP_HID = /^App\.[a-zA-Z0-9_-]+$/;

/** A markdown image (`![alt](src)`) and an html image tag. Plain character classes, no backtracking over the line. */
const MARKDOWN_IMAGE = /!\[([^\]\n]*)\]\([^)\n]*\)/g;
const HTML_IMAGE = /<img\b[^>]*>/gi;
const HTML_ALT = /\balt\s*=\s*"([^"]*)"|\balt\s*=\s*'([^']*)'/i;

/** What docs a caller can expect of an app. */
type DocsExpectation = "expected" | "maybe" | "none";

type Values = Record<string, unknown>;

function textOf(value: unknown): string | undefined {
    return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * Whether herp can give docs for the app. A managed app's docs are read out of the image its
 * container runs, or out of its image when there is no container (appDocs.ts in the core). So one
 * with a container or an image has them, if it ships any. An app herp does not manage (one started
 * by hand, for example with pnpm dev) is asked for them while it runs.
 */
function docsExpectationOf(app: Values): DocsExpectation {
    if (app.managed === true) return textOf(app.containerId) || textOf(app.image) ? "expected" : "none";
    return "maybe";
}

function shortDescription(description: unknown): string | undefined {
    const text = textOf(description)?.trim();
    if (!text) return undefined;
    return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION).trimEnd()}…` : text;
}

/** The installed apps the caller may see, as the core lists them. */
async function installedApps(connector: HerpConnect): Promise<Values[]> {
    const rows = rowsOf((await connector.rest.get<unknown>(APPS_PATH)).data);
    if (!rows) throw new Error("herp answered no list of apps.");
    return rows.map(recordOf).filter((row) => row !== undefined).filter((row) => row.installed === true);
}

/** The keys that name an app in an answer. */
function appRef(app: Values) {
    return {
        _hid: app._hid,
        ...(app.name !== undefined ? { name: app.name } : {}),
        ...(app.label !== undefined ? { label: app.label } : {}),
        ...(app.version !== undefined ? { version: app.version } : {}),
    };
}

async function listApps(connector: HerpConnect) {
    return (await installedApps(connector)).map((app) => {
        const description = shortDescription(app.description);
        return { ...appRef(app), ...(description ? { description } : {}), docs: docsExpectationOf(app) };
    });
}

/** One page of the core's docs answer: a name, maybe a title, and the markdown body. */
interface IDocPage {
    name: string;
    title?: string;
    body: string;
}

function pageOf(value: unknown): IDocPage | undefined {
    const page = recordOf(value);
    if (!page || typeof page.name !== "string" || typeof page.body !== "string") return undefined;
    return { name: page.name, ...(typeof page.title === "string" ? { title: page.title } : {}), body: page.body };
}

/** The body with every image replaced by a short mark, and how many were left out. */
function withoutImages(body: string): { body: string; left: number } {
    let left = 0;
    const mark = (alt: string | undefined) => {
        left += 1;
        return `[image left out${alt?.trim() ? `: ${alt.trim()}` : ""}]`;
    };
    const text = body
        .replace(MARKDOWN_IMAGE, (_match, alt: string) => mark(alt))
        .replace(HTML_IMAGE, (tag) => {
            const found = HTML_ALT.exec(tag);
            return mark(found?.[1] ?? found?.[2]);
        });
    return { body: text, left };
}

const IMAGES_NOTE = "Images are left out of this answer. Each one is marked as [image left out: <alt text>].";

/** The app of the list by its hid or its name. Its hid must be path-safe, it goes into the docs path. */
async function findApp(connector: HerpConnect, nameOrHid: string): Promise<Values> {
    const app = (await installedApps(connector)).find((row) => row._hid === nameOrHid || row.name === nameOrHid);
    if (!app) throw new Error(`There is no installed app ${JSON.stringify(nameOrHid)} that you may see. Use list_apps for the names.`);
    if (typeof app._hid !== "string" || !APP_HID.test(app._hid)) {
        throw new Error(`The docs of the app ${JSON.stringify(nameOrHid)} cannot be read: herp listed it with a hid that does not fit into a path.`);
    }
    return app;
}

/** The plain text answer when herp has no docs, with the reason that fits the app. */
function noDocsResult(app: Values): ToolResult {
    const name = textOf(app.name) ?? String(app._hid);
    const reason = app.managed === true
        ? "herp reads the docs of a managed app out of the image its container runs, or out of its image. Either the image holds no readme and no docs folder, or neither a container nor the image is on the host."
        : "herp does not manage this app and has no image of it (it runs on its own, for example started with pnpm dev), so herp asks the running app for its docs. "
            + "It gave none: it does not answer, its SDK is older, or it ships no readme and no docs folder.";
    return { content: [{ type: "text", text: `herp has no docs for the app ${name}. ${reason} Ask the admin, or read the app's source if you have it.` }] };
}

async function getAppDocs(connector: HerpConnect, nameOrHid: string, page?: string | null): Promise<ToolResult> {
    const app = await findApp(connector, nameOrHid);
    const docs = recordOf((await connector.rest.get<unknown>(`${APPS_PATH}/${String(app._hid)}/docs`)).data) ?? {};
    const readme = pageOf(docs.readme);
    const documentation = recordOf(docs.documentation)?.pages;
    const pages = (Array.isArray(documentation) ? documentation : []).map(pageOf).filter((entry) => entry !== undefined);

    if (!page) {
        if (!readme && pages.length === 0) return noDocsResult(app);
        const cleaned = readme ? withoutImages(readme.body) : undefined;
        return answer(() => ({
            app: appRef(app),
            ...(readme && cleaned ? { readme: { ...readme, body: cleaned.body } } : {}),
            pages: pages.map(({ name, title }) => ({ name, ...(title !== undefined ? { title } : {}) })),
            ...(cleaned && cleaned.left > 0 ? { imagesLeftOut: cleaned.left, note: IMAGES_NOTE } : {}),
        }));
    }

    if (pages.length === 0) {
        throw new Error(`The app ${String(app.name ?? app._hid)} has no docs pages. Call get_app_docs without a page for its readme.`);
    }
    const found = pages.find((entry) => entry.name === page || entry.name === `${page}.md`);
    if (!found) {
        throw new Error(`The app has no page ${JSON.stringify(page)}. Its pages: ${pages.map((entry) => entry.name).join(", ")}.`);
    }
    const cleaned = withoutImages(found.body);
    return answer(() => ({
        app: appRef(app),
        page: { ...found, body: cleaned.body },
        ...(cleaned.left > 0 ? { imagesLeftOut: cleaned.left, note: IMAGES_NOTE } : {}),
    }));
}

/** Puts the app docs tools on the server. They run on the given connector, as its caller. */
export function registerAppDocsTools(server: McpServer, connector: HerpConnect): void {
    server.registerTool(
        "list_apps",
        {
            title: "List installed apps",
            description: "Lists the installed apps you may see: _hid, name, label, version, a short description and docs. "
                + "docs is \"expected\" when herp reads the docs out of the app's container or image, \"maybe\" when herp asks the running app for them (an app herp does not manage), "
                + "and \"none\" for a managed app with neither a container nor an image. Read the docs with get_app_docs.",
            annotations: READ_ONLY,
        },
        () => answer(() => listApps(connector)),
    );

    server.registerTool(
        "get_app_docs",
        {
            title: "Get the docs of an app",
            description: "Reads the docs of an installed app. Without a page: the readme and the list of docs pages. With a page: that page. "
                + "Read them before you build with the entities or workflow nodes of an app. Images are left out and marked in the text.",
            annotations: READ_ONLY,
            inputSchema: {
                app: z.string().describe("The name or the _hid of the app, as list_apps shows it"),
                page: z.string().nullish().describe("A page name from the list of pages, e.g. index.md (.md may be left out)"),
            },
        },
        async ({ app, page }) => {
            try {
                return await getAppDocs(connector, app, page);
            } catch (error) {
                return errorResult(error);
            }
        },
    );
}
