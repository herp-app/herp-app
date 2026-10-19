import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_CONNECTION_MAX_BYTES, parseMobileConnection } from "./mobileConnection.js";
import type { IMobileConnection, IMobileConnectionSettings, IMobileConnectionTarget } from "../IMobile.js";

/**
 * @file Unit tests of `parseMobileConnection`: accepted and refused QR payloads, URL strictness,
 * http only with `allowHttp`, size and field limits, and a round trip through the web's
 * `buildConnectionString`.
 */

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";

function connection(overrides: Partial<IMobileConnection> = {}, local: Partial<IMobileConnection["local"]> = {}): IMobileConnection {
    return {
        v: 1,
        name: "herp HIS",
        token: TOKEN,
        ...overrides,
        local: { url: "https://herp.his/api", ssid: "HIS-Office", ...local },
    };
}

function raw(value: unknown): string {
    return JSON.stringify(value);
}

const EXPECTED: IMobileConnectionTarget = {
    v: 1,
    name: "herp HIS",
    ssid: "HIS-Office",
    token: TOKEN,
    apiBase: "https://herp.his/api",
    origin: "https://herp.his",
    pageUrl: "https://herp.his/mobile.html",
};

/** Signature of the web's `buildConnectionString` (apps/web/src/components/user/connectionString.ts). */
type BuildConnectionString = (
    settings: IMobileConnectionSettings | undefined,
    token: string,
    location: { hostname: string; origin: string },
    backendUri: string,
) => IMobileConnection;

function isBuildConnectionString(value: unknown): value is BuildConnectionString {
    return typeof value === "function";
}

async function loadWebBuilder(): Promise<BuildConnectionString> {
    // Loaded at runtime from the web's source (its `herp-types` import is type-only), so the round
    // trip tracks the real builder without the package depending on the web app.
    const module: Record<string, unknown> = await import(new URL("../../../../apps/web/src/components/user/connectionString.ts", import.meta.url).href);
    const build = module.buildConnectionString;
    assert.ok(isBuildConnectionString(build), "buildConnectionString not found");
    return build;
}

describe("parseMobileConnection", () => {
    it("accepts a valid connection string and derives the addresses", () => {
        assert.equal(TOKEN.length, 43);
        assert.deepEqual(parseMobileConnection(raw(connection())), EXPECTED);
    });

    it("keeps the port in origin, apiBase and pageUrl", () => {
        assert.deepEqual(parseMobileConnection(raw(connection({}, { url: "https://herp.his:8443/api" }))), {
            ...EXPECTED,
            apiBase: "https://herp.his:8443/api",
            origin: "https://herp.his:8443",
            pageUrl: "https://herp.his:8443/mobile.html",
        });
    });

    it("refuses http without allowHttp and accepts it with allowHttp", () => {
        const input = raw(connection({}, { url: "http://192.168.0.15:5050/api" }));
        assert.equal(parseMobileConnection(input), undefined);
        assert.equal(parseMobileConnection(input, { allowHttp: false }), undefined);
        assert.deepEqual(parseMobileConnection(input, { allowHttp: true }), {
            ...EXPECTED,
            apiBase: "http://192.168.0.15:5050/api",
            origin: "http://192.168.0.15:5050",
            pageUrl: "http://192.168.0.15:5050/mobile.html",
        });
    });

    it("refuses other schemes even with allowHttp", () => {
        for (const url of ["ftp://herp.his/api", "javascript:alert(1)//api", "file:///api", "ws://herp.his/api", "data:text/html,/api"]) {
            assert.equal(parseMobileConnection(raw(connection({}, { url })), { allowHttp: true }), undefined, url);
        }
    });

    it("refuses userinfo, query and hash, also when empty", () => {
        for (const url of [
            "https://user:pass@herp.his/api",
            "https://user@herp.his/api",
            "https://@herp.his/api",
            "https://herp.his@evil.example/api",
            "https://herp.his/api?x=1",
            "https://herp.his/api?",
            "https://herp.his/api#x",
            "https://herp.his/api#",
            "https://evil.example\\@herp.his/api",
            "https://herp.his/api ",
        ]) {
            assert.equal(parseMobileConnection(raw(connection({}, { url }))), undefined, url);
        }
    });

    it("requires the path to be exactly /api", () => {
        for (const url of ["https://herp.his", "https://herp.his/", "https://herp.his/api/", "https://herp.his/API", "https://herp.his/sub/api", "https://herp.his/apix", "https://herp.his/%61pi", "not a url"]) {
            assert.equal(parseMobileConnection(raw(connection({}, { url }))), undefined, url);
        }
    });

    it("refuses a malformed token", () => {
        for (const token of ["", TOKEN.slice(1), TOKEN + "a", TOKEN.slice(0, 42) + "=", TOKEN.slice(0, 42) + "+", TOKEN.slice(0, 42) + "/", TOKEN.slice(0, 42) + " "]) {
            assert.equal(parseMobileConnection(raw(connection({ token }))), undefined, token);
        }
        assert.equal(parseMobileConnection(raw({ ...connection(), token: 42 })), undefined);
        const { token: _token, ...withoutToken } = connection();
        assert.equal(parseMobileConnection(raw(withoutToken)), undefined);
    });

    it("refuses oversize input", () => {
        const padding = "x".repeat(MOBILE_CONNECTION_MAX_BYTES);
        assert.equal(parseMobileConnection(raw({ ...connection(), padding })), undefined);
        // Short in UTF-16 code units but over the limit in UTF-8 bytes.
        const wide = "€".repeat(Math.ceil(MOBILE_CONNECTION_MAX_BYTES / 3) + 1);
        assert.ok(raw({ ...connection(), wide }).length < MOBILE_CONNECTION_MAX_BYTES);
        assert.equal(parseMobileConnection(raw({ ...connection(), wide })), undefined);
    });

    it("refuses a version other than 1", () => {
        for (const v of [0, 2, "1", null, undefined]) {
            assert.equal(parseMobileConnection(raw({ ...connection(), v })), undefined, String(v));
        }
    });

    it("refuses non-JSON and non-object input", () => {
        for (const input of ["", "{", "null", "[]", "\"text\"", "42", `[${raw(connection())}]`]) {
            assert.equal(parseMobileConnection(input), undefined, input);
        }
        assert.equal(parseMobileConnection(connection()), undefined, "an object instead of the scanned string");
        assert.equal(parseMobileConnection(undefined), undefined);
        assert.equal(parseMobileConnection(raw({ v: 1, name: "herp", token: TOKEN })), undefined, "no local");
        assert.equal(parseMobileConnection(raw({ v: 1, name: "herp", token: TOKEN, local: "https://herp.his/api" })), undefined, "local not an object");
    });

    it("strips control characters from the name and enforces 1-80 characters", () => {
        assert.equal(parseMobileConnection(raw(connection({ name: "  herp\u0000\n\u001b[31m HIS‮\u007f\u0085  " })))?.name, "herp[31m HIS");
        assert.equal(parseMobileConnection(raw(connection({ name: "a".repeat(80) })))?.name, "a".repeat(80));
        assert.equal(parseMobileConnection(raw(connection({ name: "€".repeat(80) })))?.name, "€".repeat(80));
        assert.equal(parseMobileConnection(raw(connection({ name: "😀".repeat(80) })))?.name, "😀".repeat(80), "counted in code points");
        for (const name of ["", "   ", "\u0000\u0001", "a".repeat(81)]) {
            assert.equal(parseMobileConnection(raw(connection({ name }))), undefined, JSON.stringify(name));
        }
        assert.equal(parseMobileConnection(raw({ ...connection(), name: 7 })), undefined);
    });

    it("keeps an ssid of at most 32 bytes and drops an empty one", () => {
        assert.equal(parseMobileConnection(raw(connection({}, { ssid: "s".repeat(32) })))?.ssid, "s".repeat(32));
        assert.equal(parseMobileConnection(raw(connection({}, { ssid: "s".repeat(33) }))), undefined);
        assert.equal(parseMobileConnection(raw(connection({}, { ssid: "ä".repeat(17) }))), undefined, "34 bytes");
        assert.equal(parseMobileConnection(raw({ ...connection(), local: { url: "https://herp.his/api", ssid: 5 } })), undefined);
        const empty = parseMobileConnection(raw(connection({}, { ssid: "" })));
        assert.ok(empty);
        assert.equal("ssid" in empty, false);
        const absent = parseMobileConnection(raw({ ...connection(), local: { url: "https://herp.his/api" } }));
        assert.ok(absent);
        assert.equal("ssid" in absent, false);
    });

    it("drops cloud and unknown fields", () => {
        const input = raw({
            ...connection(),
            cloud: { name: "his.herp.cloud" },
            extra: "x",
            local: { url: "https://herp.his/api", ssid: "HIS-Office", extra: "y" },
        });
        assert.deepEqual(parseMobileConnection(input), EXPECTED);
    });

    it("rebuilds the addresses from the parsed origin", () => {
        const parsed = parseMobileConnection(raw(connection({}, { url: "HTTPS://HERP.his:443/./api" })));
        assert.ok(parsed);
        assert.equal(parsed.apiBase, "https://herp.his/api");
        assert.equal(parsed.pageUrl, "https://herp.his/mobile.html");
    });

    it("round-trips the web's connection string", async () => {
        const build = await loadWebBuilder();
        const location = { hostname: "herp.his", origin: "https://herp.his" };

        const configured = build({ name: " herp HIS ", ssid: " HIS-Office ", localUrl: "https://herp.his/api/" }, TOKEN, location, "/api");
        assert.deepEqual(parseMobileConnection(JSON.stringify(configured)), EXPECTED);

        const fallback = build(undefined, TOKEN, location, "/api");
        assert.deepEqual(parseMobileConnection(JSON.stringify(fallback)), {
            v: 1,
            name: "herp.his",
            token: TOKEN,
            apiBase: "https://herp.his/api",
            origin: "https://herp.his",
            pageUrl: "https://herp.his/mobile.html",
        });

        const dev = build({ localUrl: "http://192.168.0.15:5050/api" }, TOKEN, location, "/api");
        assert.equal(parseMobileConnection(JSON.stringify(dev)), undefined, "release builds refuse http");
        assert.equal(parseMobileConnection(JSON.stringify(dev), { allowHttp: true })?.apiBase, "http://192.168.0.15:5050/api");
    });
});
