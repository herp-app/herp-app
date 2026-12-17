import { parseMobileConnection } from "herp-core/mobile";
import { describe, expect, it } from "vitest";
import { buildConnectionString, checkConnection, type ConnectionLocation } from "./connectionString";

/**
 * @file Unit tests of the connection string: configured settings, relative and cross-host api
 * addresses, trailing slashes, missing name/ssid, the round trip through the phone's parser, and the
 * phone-parser check incl. http warnings and oversize values.
 */

const location: ConnectionLocation = { hostname: "herp.his", origin: "https://herp.his" };
const token = "A".repeat(43);

describe("buildConnectionString", () => {
    it("uses the configured settings", () => {
        const connection = buildConnectionString(
            { name: "His Druck", ssid: "his-office", localUrl: "https://herp.local/api" },
            token,
            location,
            "/api",
        );

        expect(connection).toEqual({
            v: 1,
            name: "His Druck",
            local: { url: "https://herp.local/api", ssid: "his-office" },
            token,
        });
    });

    it("falls back to the hostname and the relative backend uri resolved against the origin", () => {
        const connection = buildConnectionString({}, token, location, "/api");

        expect(connection.name).toBe("herp.his");
        expect(connection.local.url).toBe("https://herp.his/api");
    });

    it("keeps the port of the origin for a relative backend uri", () => {
        const connection = buildConnectionString(undefined, token, { hostname: "localhost", origin: "http://localhost:3000" }, "/api/");

        expect(connection.local.url).toBe("http://localhost:3000/api");
    });

    it("uses a backend uri on another host instead of the page origin", () => {
        const connection = buildConnectionString({}, token, location, "https://api.herp.his:8443/api/");

        expect(connection.local.url).toBe("https://api.herp.his:8443/api");
        expect(connection.name).toBe("herp.his");
    });

    it("strips trailing slashes from a configured local url", () => {
        const connection = buildConnectionString({ localUrl: "https://herp.his/api//" }, token, location, "/api");

        expect(connection.local.url).toBe("https://herp.his/api");
    });

    it("omits an unset or blank ssid and never fills the cloud part", () => {
        const unset = buildConnectionString({}, token, location, "/api");
        const blank = buildConnectionString({ ssid: "  ", name: "  " }, token, location, "/api");

        expect(unset.local).not.toHaveProperty("ssid");
        expect(blank.local).not.toHaveProperty("ssid");
        expect(blank.name).toBe("herp.his");
        expect(unset).not.toHaveProperty("cloud");
        expect(unset.token).toBe(token);
        expect(unset.v).toBe(1);
    });
});

describe("round trip through the phone's parser", () => {
    const page: ConnectionLocation = { hostname: "herp.example.com", origin: "https://herp.example.com" };
    const addresses = {
        apiBase: "https://herp.example.com/api",
        origin: "https://herp.example.com",
        pageUrl: "https://herp.example.com/mobile.html",
    };

    it("keeps the configured name, ssid and address, without the spaces around them", () => {
        const connection = buildConnectionString(
            { name: " Example herp ", ssid: " Office ", localUrl: "https://herp.example.com/api/" },
            token,
            page,
            "/api",
        );

        expect(parseMobileConnection(JSON.stringify(connection))).toEqual({ v: 1, name: "Example herp", ssid: "Office", token, ...addresses });
    });

    it("gives the page's own address without settings", () => {
        const connection = buildConnectionString(undefined, token, page, "/api");

        expect(parseMobileConnection(JSON.stringify(connection))).toEqual({ v: 1, name: "herp.example.com", token, ...addresses });
    });

    it("is refused over http by release builds and read by development builds", () => {
        const connection = JSON.stringify(buildConnectionString({ localUrl: "http://192.168.1.20:5050/api" }, token, page, "/api"));

        expect(parseMobileConnection(connection)).toBeUndefined();
        expect(parseMobileConnection(connection, { allowHttp: true })?.apiBase).toBe("http://192.168.1.20:5050/api");
    });
});

describe("checkConnection", () => {
    it("accepts a connection the phone parses", () => {
        const connection = buildConnectionString({ name: "His Druck", ssid: "his-office" }, token, location, "/api");

        expect(checkConnection(connection)).toEqual({ ok: true, insecure: false });
    });

    it("flags an http url, which only development builds accept", () => {
        const connection = buildConnectionString(undefined, token, { hostname: "localhost", origin: "http://localhost:3000" }, "/api");

        expect(checkConnection(connection)).toEqual({ ok: true, insecure: true });
    });

    it.each([
        ["a name over 80 characters", { name: "n".repeat(81) }],
        ["an ssid over 32 bytes", { ssid: "s".repeat(33) }],
        ["a local url whose path is not /api", { localUrl: "https://intranet.his/herp/api" }],
    ])("reports %s as a configuration error naming app.mobile.*", (_case, settings) => {
        const result = checkConnection(buildConnectionString(settings, token, location, "/api"));

        expect(result.ok).toBe(false);
        expect(result.ok ? "" : result.error).toContain("app.mobile.localUrl");
    });
});
