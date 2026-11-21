import { describe, expect, it } from "@jest/globals";
import { DEFAULT_TIMEOUT_MS } from "../pdf/gotenberg.js";
import type { IPdfConfiguration, IPdfSettings } from "./gotenbergOptions.js";
import { DEFAULT_GOTENBERG_URL, describeGotenberg, gotenbergOptionsFrom, resolveGotenberg } from "./gotenbergOptions.js";
import type { ISettingsSource } from "./settingsStore.js";
import { PdfSettingsStore } from "./settingsStore.js";

/**
 * @file Specs of where the app finds Gotenberg and how long a render may take. The setting wins,
 * then the sidecar the core started, then the old configuration and env, then the short name of
 * the sidecar in the app network. Also the log line about the Gotenberg in use, which never carries
 * a password, and the options function the renderer calls for every document.
 */
describe("resolveGotenberg", () => {

    const sidecar = { HERP_SIDECAR_GOTENBERG_HOST: "pdf-gotenberg", HERP_SIDECAR_GOTENBERG_PORT: "3000" };

    it("takes the url from the settings first", () => {
        const resolved = resolveGotenberg(
            { gotenbergUrl: "https://pdf.example.com/" },
            { gotenbergUrl: "http://old:3000" },
            { ...sidecar, GOTENBERG_URL: "http://env:3000" },
        );

        expect(resolved.options.url).toBe("https://pdf.example.com/");
        expect(resolved.source).toBe("setting");
    });

    it("takes the sidecar when no url is set", () => {
        const resolved = resolveGotenberg({ gotenbergUrl: "  " }, { gotenbergUrl: "http://old:3000" }, { ...sidecar, GOTENBERG_URL: "http://env:3000" });

        expect(resolved.options.url).toBe("http://pdf-gotenberg:3000");
        expect(resolved.source).toBe("sidecar");
    });

    it("uses port 3000 for a sidecar without a port in the env", () => {
        expect(resolveGotenberg(undefined, {}, { HERP_SIDECAR_GOTENBERG_HOST: "pdf-gotenberg" }).options.url)
            .toBe("http://pdf-gotenberg:3000");
    });

    it("keeps the old configuration and env when there is no setting and no sidecar", () => {
        expect(resolveGotenberg(undefined, { gotenbergUrl: "http://old:3000" }, { GOTENBERG_URL: "http://env:3000" }))
            .toMatchObject({ options: { url: "http://old:3000" }, source: "configuration" });
        expect(resolveGotenberg({}, {}, { GOTENBERG_URL: "http://env:3000" }))
            .toMatchObject({ options: { url: "http://env:3000" }, source: "configuration" });
    });

    it("falls back to the short name of the sidecar", () => {
        expect(resolveGotenberg(undefined, {}, {})).toMatchObject({ options: { url: DEFAULT_GOTENBERG_URL }, source: "default" });
        expect(DEFAULT_GOTENBERG_URL).toBe("http://gotenberg:3000");
    });

    it("takes the timeout from the settings, then the configuration, then the default", () => {
        expect(resolveGotenberg({ timeoutMs: 90_000 }, { gotenbergTimeoutMs: 20_000 }, {}).options.timeoutMs).toBe(90_000);
        expect(resolveGotenberg({}, { gotenbergTimeoutMs: 20_000 }, {}).options.timeoutMs).toBe(20_000);
        expect(resolveGotenberg(undefined, {}, {}).options.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    });

    it("ignores a timeout that is not a positive number", () => {
        expect(resolveGotenberg({ timeoutMs: 0 }, { gotenbergTimeoutMs: -5 }, {}).options.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    });

    it("sends basic auth only when user and password are both set", () => {
        expect(resolveGotenberg({ basicAuthUser: "pdf", basicAuthPassword: "s3cret" }, {}, {}).options.basicAuth)
            .toEqual({ user: "pdf", password: "s3cret" });
        expect(resolveGotenberg({ basicAuthUser: "pdf" }, {}, {}).options.basicAuth).toBeUndefined();
        expect(resolveGotenberg({ basicAuthPassword: "s3cret" }, {}, {}).options.basicAuth).toBeUndefined();
        expect(resolveGotenberg({ basicAuthUser: " ", basicAuthPassword: "s3cret" }, {}, {}).options.basicAuth).toBeUndefined();
    });
});

describe("describeGotenberg", () => {

    const password = "s3cret";
    const header = Buffer.from(`pdf:${password}`).toString("base64");

    it("names the url, where it came from and the timeout", () => {
        const line = describeGotenberg({ options: { url: "http://pdf-herp-app-gotenberg:3000", timeoutMs: 60_000 }, source: "sidecar" });

        expect(line).toBe("Gotenberg at http://pdf-herp-app-gotenberg:3000 (from the sidecar), timeout 60000 ms");
    });

    it("never carries the password or the auth header, also with user info in the url", () => {
        const line = describeGotenberg({
            options: { url: `https://pdf:${password}@pdf.example.com`, timeoutMs: 90_000, basicAuth: { user: "pdf", password } },
            source: "setting",
        });

        expect(line).toContain("https://pdf.example.com");
        expect(line).toContain("with basic auth");
        expect(line).not.toContain(password);
        expect(line).not.toContain(header);
    });

    it("says basic auth when the user info in the url is the only auth", () => {
        const line = describeGotenberg({ options: { url: `https://pdf:${password}@pdf.example.com` }, source: "configuration" });

        expect(line).toContain("with basic auth");
        expect(line).not.toContain(password);
    });
});

describe("gotenbergOptionsFrom", () => {

    /** A settings source that answers with whatever `next` holds when it is asked. */
    function source(first: IPdfSettings) {
        const fake = {
            next: first,
            async settings<T extends object>(): Promise<T> {
                return { ...fake.next } as T;
            },
        };
        return fake satisfies ISettingsSource;
    }

    const silent = { info: () => undefined, warn: () => undefined };

    it("gives the next render the settings of the last refresh", async () => {
        const settings = source({ gotenbergUrl: "https://one.example.com", timeoutMs: 10_000 });
        const store = new PdfSettingsStore(settings, { log: silent });
        const configuration: IPdfConfiguration = { gotenbergUrl: "http://old:3000" };
        const optionsOf = gotenbergOptionsFrom(store, () => configuration, { HERP_SIDECAR_GOTENBERG_HOST: "pdf-gotenberg" });

        await store.refresh();
        expect(await optionsOf()).toEqual({ url: "https://one.example.com", timeoutMs: 10_000 });

        // An admin saves, the core calls onSettingsChanged, and the app reads again.
        settings.next = { gotenbergUrl: "https://two.example.com", timeoutMs: 20_000, basicAuthUser: "pdf", basicAuthPassword: "s3cret" };
        await store.refresh();

        expect(await optionsOf()).toEqual({
            url: "https://two.example.com",
            timeoutMs: 20_000,
            basicAuth: { user: "pdf", password: "s3cret" },
        });
    });

    it("uses the sidecar while no settings could be read", async () => {
        const store = new PdfSettingsStore({
            async settings<T extends object>(): Promise<T> {
                throw new Error("not installed");
            },
        }, { log: silent });
        const optionsOf = gotenbergOptionsFrom(store, () => ({}), { HERP_SIDECAR_GOTENBERG_HOST: "pdf-gotenberg", HERP_SIDECAR_GOTENBERG_PORT: "3000" });

        expect(await optionsOf()).toEqual({ url: "http://pdf-gotenberg:3000", timeoutMs: DEFAULT_TIMEOUT_MS });
    });
});
