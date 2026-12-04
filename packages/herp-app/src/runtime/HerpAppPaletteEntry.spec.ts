import { describe, expect, it } from "@jest/globals";
import type { IApp, IAppInstallationData } from "herp-types";
import type HerpConnect from "herp-connect";
import HerpAppInstance from "./HerpAppInstance.js";

/**
 * @file Specs of `app.paletteEntry(...)`: an entry of the search palette travels with the app
 * registration as a `paletteEntry` endpoint next to the tasks and nodes, two entries of one app
 * cannot share a name or a command, and an entry without a label or a bundle path, with a path that
 * leaves the app's UI root, or with a command that is no short lowercase word, is refused at once.
 */
describe("HerpAppInstance palette entries", () => {

    function createInstance() {
        const posts: Array<{ path: string; body: unknown }> = [];
        const connector = {
            rest: {
                post: async (path: string, body: unknown) => {
                    posts.push({ path, body });
                    return { data: {}, status: 200 };
                },
            },
        } as unknown as HerpConnect;
        const config: IApp = {
            _hid: "App.657b2407a7c3fb2008e1c2aa",
            type: "app",
            bundle: "spec",
            name: "helper",
            label: "Helper",
            host: "http://localhost",
            port: 4999,
            version: "1.0.0",
        } as unknown as IApp;
        const instance = new HerpAppInstance(connector, config, {} as IAppInstallationData);
        return { instance, posts };
    }

    it("sends a palette entry with the registration, next to the nodes", async () => {
        const { instance, posts } = createInstance();
        instance.node({ name: "calculate" });
        instance.paletteEntry({
            name: "ask",
            label: "Ask the helper",
            description: "Answers a question",
            icon: "help",
            entry: "widgets/palette.js",
            export: "Panel",
        });

        await instance.register();

        expect(posts).toHaveLength(1);
        expect(posts[0].path).toBe("/apps/register");
        const registration = posts[0].body as IApp;
        expect(registration.endpoints).toEqual([
            { node: { path: "/nodes/calculate" } },
            {
                paletteEntry: {
                    name: "ask",
                    label: "Ask the helper",
                    description: "Answers a question",
                    icon: "help",
                    entry: "widgets/palette.js",
                    export: "Panel",
                },
            },
        ]);
    });

    it("refuses a second entry with the same name", () => {
        const { instance } = createInstance();
        instance.paletteEntry({ name: "ask", label: "Ask", entry: "widgets/palette.js" });

        expect(() => instance.paletteEntry({ name: "ask", label: "Ask again", entry: "widgets/other.js" }))
            .toThrow('The palette entry "ask" is declared twice.');
    });

    it("refuses an entry without a name, a label or a bundle path", () => {
        const { instance } = createInstance();

        expect(() => instance.paletteEntry({ name: "", label: "Ask", entry: "widgets/palette.js" })).toThrow("needs a name");
        expect(() => instance.paletteEntry({ name: "ask", label: "", entry: "widgets/palette.js" })).toThrow("needs a label");
        expect(() => instance.paletteEntry({ name: "ask", label: "Ask", entry: "" })).toThrow("needs an entry");
    });

    // The entry becomes the tail of /apps/<app>/ui/<entry>?v=<version>: the core refuses the same.
    it.each(["/widgets/palette.js", "../palette.js", "%2e%2e/x.js", "widgets/palette.js?v=1", "./palette.js"])("refuses the entry %s at once", (entry) => {
        const { instance } = createInstance();

        expect(() => instance.paletteEntry({ name: "ask", label: "Ask", entry }))
            .toThrow(`The palette entry "ask": "${entry}" must be a path inside the app's UI root`);
    });

    it("sends the command of an entry with the registration", async () => {
        const { instance, posts } = createInstance();
        instance.paletteEntry({ name: "ask", label: "Ask", entry: "widgets/palette.js", command: "ask" });

        await instance.register();

        expect((posts[0].body as IApp).endpoints).toEqual([{ paletteEntry: { name: "ask", label: "Ask", entry: "widgets/palette.js", command: "ask" } }]);
    });

    it.each(["Ask", "/ask", "ask me", "2ask", "x".repeat(25)])("refuses the command %s at once", (command) => {
        const { instance } = createInstance();

        expect(() => instance.paletteEntry({ name: "ask", label: "Ask", entry: "widgets/palette.js", command }))
            .toThrow(`The palette entry "ask": the command "${command}" must be a short lowercase word`);
    });

    it("refuses a second entry with the same command", () => {
        const { instance } = createInstance();
        instance.paletteEntry({ name: "ask", label: "Ask", entry: "widgets/palette.js", command: "ask" });

        expect(() => instance.paletteEntry({ name: "other", label: "Other", entry: "widgets/other.js", command: "ask" }))
            .toThrow('The palette entry "other": the command "ask" is used by another entry.');
    });

    it("sends the weight of an entry with the registration", async () => {
        const { instance, posts } = createInstance();
        instance.paletteEntry({ name: "note", label: "Note", entry: "widgets/palette.js", weight: 250 });

        await instance.register();

        expect((posts[0].body as IApp).endpoints).toEqual([{ paletteEntry: { name: "note", label: "Note", entry: "widgets/palette.js", weight: 250 } }]);
    });

    it.each([-1, 801, 2.5, Number.NaN])("refuses the weight %s at once", (weight) => {
        const { instance } = createInstance();

        expect(() => instance.paletteEntry({ name: "note", label: "Note", entry: "widgets/palette.js", weight }))
            .toThrow(`The palette entry "note": the weight ${weight} must be a whole number from 0 to 800`);
    });
});
