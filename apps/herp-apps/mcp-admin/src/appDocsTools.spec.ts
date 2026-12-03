import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type HerpConnect from "herp-connect";
import { buildAdminServer } from "./adminServer.js";

/**
 * @file Specs of the app docs tools through a real MCP client, on a fake `rest`: the lean rows of
 * list_apps with what docs to expect (a managed app is read through its container or its image),
 * get_app_docs by name and by hid, the readme with the list of
 * pages, one page, images left out of every answer, the plain text answer when herp has no docs,
 * the refusal of an unknown app or page, and a failed call to herp as readable tool error text.
 */

const PDF_APP = "App.6b0eba9646095b29c8f216e0";
const MAIL_APP = "App.6b0eba9743276f773de13db3";
const DEV_APP = "App.6b0eba9c9c435eefc88b63a7";
const GONE_APP = "App.6b0eba9d37ab179b7412267d";

/** Fails like axios: its config holds the key and signature of the call, so it must never be passed on. */
function coreFailure(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

const LONG_DESCRIPTION = "Builds PDF documents. ".repeat(20);

/** The app list as the core answers it, with keys the tools must not pass on. */
const APPS = {
    data: [
        { _hid: PDF_APP, name: "pdf.herp.app", label: "PDF", version: "1.2.0", description: LONG_DESCRIPTION, installed: true, managed: true, image: "registry/pdf:latest", host: "pdf", port: 7000 },
        { _hid: MAIL_APP, name: "mail.herp.app", label: "Mail", version: "0.4.0", installed: true, managed: true },
        { _hid: DEV_APP, name: "dev-app", label: "Dev", version: "0.0.1", installed: true, host: "localhost", port: 7999 },
        { _hid: GONE_APP, name: "old-app", label: "Old", version: "0.1.0", installed: false, managed: true, image: "registry/old:1" },
    ],
    length: 4,
};

const README_BODY = "# PDF\n\nBuilds documents.\n\n![Screenshot of the editor](images/editor.png)\n\nSee the docs.";

/** The docs of the pdf app as the core answers them, images as bytes. */
const PDF_DOCS = {
    readme: { name: "Readme.md", title: "PDF", body: README_BODY },
    documentation: {
        pages: [
            { name: "index.md", title: "Overview", body: "# Overview\n\nTemplates are records." },
            { name: "blocks/qr-code.md", title: "QR code", body: "# QR code\n\n<img src=\"qr.png\" alt=\"A QR code\">\n\nA block with `value`." },
            { name: "no-title.md", body: "Plain text." },
        ],
    },
    release: { version: "1.2.0", title: "1.2.0", breaking: false, attributes: {}, body: "Fixes." },
    images: [{ path: "readme/images/editor.png", mimeType: "image/png", content: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" }],
};

/** A fake connector: answers per path, records every call. `failing` paths fail with the given error. */
async function setup(answers: Record<string, unknown> = {}, failing: Record<string, Error> = {}) {
    const calls: string[] = [];
    const fake = {
        rest: {
            get: async (path: string) => {
                calls.push(path);
                if (Object.hasOwn(failing, path)) throw failing[path];
                if (!Object.hasOwn(answers, path)) throw coreFailure(404, { message: `Route GET:/api${path} not found` });
                return { data: answers[path] };
            },
        },
    } as unknown as HerpConnect;

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "spec", version: "1.0.0" });
    await Promise.all([buildAdminServer(fake).connect(serverSide), client.connect(clientSide)]);

    const call = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await client.callTool({ name, arguments: args });
        const content = result.content as Array<{ type: string; text: string }>;
        expect(content).toHaveLength(1);
        return { isError: result.isError === true, text: content[0].text };
    };
    /** The parsed answer of a tool that must not fail. */
    const ok = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await call(name, args);
        expect(result).toMatchObject({ isError: false });
        return JSON.parse(result.text) as unknown;
    };
    /** The error text of a tool that must fail. */
    const refused = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await call(name, args);
        expect(result.isError).toBe(true);
        return result.text;
    };
    return { client, calls, call, ok, refused };
}

describe("the app docs tools in the tool list", () => {
    it("are marked read only", async () => {
        const { client } = await setup();

        const tools = (await client.listTools()).tools;

        expect(tools.find((tool) => tool.name === "list_apps")?.annotations).toEqual({ readOnlyHint: true });
        expect(tools.find((tool) => tool.name === "get_app_docs")?.annotations).toEqual({ readOnlyHint: true });
    });
});

describe("list_apps", () => {
    it("lists the installed apps as lean rows with what docs to expect", async () => {
        const { ok, calls } = await setup({ "/apps": APPS });

        const rows = await ok("list_apps") as Array<Record<string, unknown>>;

        expect(calls).toEqual(["/apps"]);
        expect(rows).toEqual([
            { _hid: PDF_APP, name: "pdf.herp.app", label: "PDF", version: "1.2.0", description: expect.stringMatching(/^Builds PDF documents\./), docs: "expected" },
            { _hid: MAIL_APP, name: "mail.herp.app", label: "Mail", version: "0.4.0", docs: "none" },
            { _hid: DEV_APP, name: "dev-app", label: "Dev", version: "0.0.1", docs: "maybe" },
        ]);
    });

    it("expects docs of a managed app that has a container but no image, as herp reads them through the container", async () => {
        const running = { _hid: MAIL_APP, name: "mail.herp.app", installed: true, managed: true, containerId: "4f1c2d3e5a6b" };
        const { ok } = await setup({ "/apps": { data: [running], length: 1 } });

        const rows = await ok("list_apps") as Array<Record<string, unknown>>;

        expect(rows).toEqual([{ _hid: MAIL_APP, name: "mail.herp.app", docs: "expected" }]);
    });

    it("cuts a long description", async () => {
        const { ok } = await setup({ "/apps": APPS });

        const rows = await ok("list_apps") as Array<{ description?: string }>;

        expect(rows[0].description?.length).toBeLessThanOrEqual(201);
        expect(rows[0].description?.endsWith("…")).toBe(true);
    });

    it("explains the docs values in its description", async () => {
        const { client } = await setup();

        const description = (await client.listTools()).tools.find((tool) => tool.name === "list_apps")?.description ?? "";

        expect(description).toMatch(/expected/);
        expect(description).toMatch(/maybe/);
        expect(description).toMatch(/none/);
        expect(description).toMatch(/"none" for a managed app with neither a container nor an image/);
    });

    it("passes herp's reason on as a tool error", async () => {
        const { refused } = await setup({}, { "/apps": coreFailure(403, { message: "You have no permission to read App" }) });

        expect(await refused("list_apps")).toBe("Error: herp answered HTTP 403: You have no permission to read App");
    });
});

describe("get_app_docs", () => {
    it("answers the readme and the list of pages, by the app's name", async () => {
        const { ok, calls } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: PDF_DOCS });

        const result = await ok("get_app_docs", { app: "pdf.herp.app" }) as Record<string, unknown>;

        expect(calls).toEqual(["/apps", `/apps/${PDF_APP}/docs`]);
        expect(result).toEqual({
            app: { _hid: PDF_APP, name: "pdf.herp.app", label: "PDF", version: "1.2.0" },
            readme: { name: "Readme.md", title: "PDF", body: "# PDF\n\nBuilds documents.\n\n[image left out: Screenshot of the editor]\n\nSee the docs." },
            pages: [
                { name: "index.md", title: "Overview" },
                { name: "blocks/qr-code.md", title: "QR code" },
                { name: "no-title.md" },
            ],
            imagesLeftOut: 1,
            note: expect.stringMatching(/image/),
        });
    });

    it("finds the app by its hid too", async () => {
        const { ok, calls } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: PDF_DOCS });

        await ok("get_app_docs", { app: PDF_APP });

        expect(calls).toEqual(["/apps", `/apps/${PDF_APP}/docs`]);
    });

    it("never answers the images or their bytes", async () => {
        const { call } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: PDF_DOCS });

        for (const args of [{ app: PDF_APP }, { app: PDF_APP, page: "blocks/qr-code.md" }]) {
            const { text } = await call("get_app_docs", args);
            expect(text).not.toContain("iVBORw0KGgo");
            expect(text).not.toContain("images/editor.png");
            expect(text).not.toContain("qr.png");
            expect(text).not.toContain("\"images\"");
        }
    });

    it("answers one page, with or without .md", async () => {
        const { ok } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: PDF_DOCS });

        const expected = {
            app: { _hid: PDF_APP, name: "pdf.herp.app", label: "PDF", version: "1.2.0" },
            page: { name: "blocks/qr-code.md", title: "QR code", body: "# QR code\n\n[image left out: A QR code]\n\nA block with `value`." },
            imagesLeftOut: 1,
            note: expect.stringMatching(/image/),
        };

        expect(await ok("get_app_docs", { app: "pdf.herp.app", page: "blocks/qr-code.md" })).toEqual(expected);
        expect(await ok("get_app_docs", { app: "pdf.herp.app", page: "blocks/qr-code" })).toEqual(expected);
    });

    it("answers a page without images without a note", async () => {
        const { ok } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: PDF_DOCS });

        expect(await ok("get_app_docs", { app: PDF_APP, page: "index.md" })).toEqual({
            app: { _hid: PDF_APP, name: "pdf.herp.app", label: "PDF", version: "1.2.0" },
            page: { name: "index.md", title: "Overview", body: "# Overview\n\nTemplates are records." },
        });
    });

    it("refuses an unknown page and names the pages", async () => {
        const { refused } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: PDF_DOCS });

        const text = await refused("get_app_docs", { app: PDF_APP, page: "nope.md" });

        expect(text).toContain("no page \"nope.md\"");
        expect(text).toContain("index.md, blocks/qr-code.md, no-title.md");
    });

    it("answers a clear text, no error, when herp has no docs for the app", async () => {
        const { call } = await setup({ "/apps": APPS, [`/apps/${DEV_APP}/docs`]: { images: [] } });

        const result = await call("get_app_docs", { app: "dev-app" });

        expect(result.isError).toBe(false);
        expect(result.text).toMatch(/^herp has no docs for the app dev-app/);
        expect(result.text).toMatch(/image/);
        expect(result.text).toMatch(/pnpm dev/);
    });

    it("refuses a page of an app that has no docs pages", async () => {
        const { refused } = await setup({ "/apps": APPS, [`/apps/${PDF_APP}/docs`]: { readme: PDF_DOCS.readme, images: [] } });

        expect(await refused("get_app_docs", { app: PDF_APP, page: "index.md" })).toContain("has no docs pages");
    });

    it.each(["nope", "App.6b0eba9646095b29c8f216e1", `${PDF_APP}/settings`, "../apps", ""])("refuses the unknown app %j and reads no docs", async (app) => {
        const { refused, calls } = await setup({ "/apps": APPS });

        expect(await refused("get_app_docs", { app })).toContain("list_apps");
        expect(calls).toEqual(["/apps"]);
    });

    it("never puts a hid that would leave its path segment into a path", async () => {
        const bad = "App.x/../../content";
        const { refused, calls } = await setup({ "/apps": { data: [{ _hid: bad, name: "bad", installed: true }], length: 1 } });

        expect(await refused("get_app_docs", { app: "bad" })).toContain("cannot be read");
        expect(calls).toEqual(["/apps"]);
    });

    it("passes herp's reason on as a tool error", async () => {
        const { refused } = await setup(
            { "/apps": APPS },
            { [`/apps/${PDF_APP}/docs`]: coreFailure(400, { message: "\"manifest.yml\" declares paths.docs as \"docs\", but that directory does not exist" }) },
        );

        expect(await refused("get_app_docs", { app: PDF_APP })).toContain("herp answered HTTP 400: \"manifest.yml\" declares paths.docs");
    });
});
