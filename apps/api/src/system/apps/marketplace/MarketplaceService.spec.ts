import { jest } from "@jest/globals";
import type { IApp } from "herp-types";
import MarketplaceService, { MARKETPLACE_URL, canInstallApps, matchMarketplaceApps } from "./MarketplaceService.js";
import AppError from "../AppError.js";

/**
 * @file Tests of the marketplace catalog in the core: its address is compiled in, it is fetched
 * from herp.app, kept for a while, served from the last good copy when herp.app does not answer,
 * and every app is matched with the app record of the same name, or else from the same image
 * repository. Apps from the marketplace can only be installed where a container runtime runs them.
 */

describe("canInstallApps", () => {
    it("is true only when a container runtime runs the apps", () => {
        expect(canInstallApps("docker")).toBe(true);
        expect(canInstallApps("none")).toBe(false);
        expect(canInstallApps(undefined)).toBe(false);
    });
});

describe("MARKETPLACE_URL", () => {
    it("is herp.app's catalog, compiled in", () => {
        expect(MARKETPLACE_URL).toBe("https://herp.app/marketplace/apps.json");
    });
});

const URL = "https://herp.app/marketplace/apps.json";

const CATALOG = {
    apps: [
        { id: "email", title: { en: "E-Mail" }, description: { en: "Mail." }, icon: "icons/email.svg", image: "herpapp/email:latest" },
        { id: "pdf", title: { en: "PDF" }, description: { en: "Documents." }, icon: "icons/pdf.svg", image: "herpapp/pdf:latest" },
    ],
};

function answer(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("MarketplaceService", () => {
    it("fetches the catalog and resolves the icons against its address", async () => {
        const fetcher = jest.fn(async () => answer(CATALOG));
        const service = new MarketplaceService({ url: URL, fetch: fetcher });
        const apps = await service.getCatalog();
        expect(fetcher).toHaveBeenCalledWith(URL, expect.objectContaining({ signal: expect.anything() }));
        expect(apps.map((app) => app.icon)).toEqual([
            "https://herp.app/marketplace/icons/email.svg",
            "https://herp.app/marketplace/icons/pdf.svg",
        ]);
    });

    it("keeps the catalog for a while and fetches it again after that", async () => {
        let now = 0;
        const fetcher = jest.fn(async () => answer(CATALOG));
        const service = new MarketplaceService({ url: URL, fetch: fetcher, now: () => now, cacheMs: 1000 });
        await service.getCatalog();
        now = 999;
        await service.getCatalog();
        expect(fetcher).toHaveBeenCalledTimes(1);
        now = 1000;
        await service.getCatalog();
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it("serves the last good catalog when herp.app does not answer", async () => {
        let now = 0;
        const fetcher = jest.fn(async () => answer(CATALOG));
        const service = new MarketplaceService({ url: URL, fetch: fetcher, now: () => now, cacheMs: 1000 });
        await service.getCatalog();
        now = 5000;
        fetcher.mockImplementationOnce(async () => { throw new Error("offline"); });
        await expect(service.getCatalog()).resolves.toHaveLength(2);
    });

    it("refuses with noConnection when there is no catalog at all", async () => {
        const service = new MarketplaceService({ url: URL, fetch: async () => answer({}, 502) });
        await expect(service.getCatalog()).rejects.toThrow(AppError);
        await expect(service.getCatalog()).rejects.toMatchObject({ status: "noConnection" });
    });

    it("refuses with noConnection when the answer is no catalog", async () => {
        const service = new MarketplaceService({ url: URL, fetch: async () => answer({ items: [] }) });
        await expect(service.getCatalog()).rejects.toMatchObject({ status: "noConnection" });
    });
});

describe("matchMarketplaceApps by name", () => {
    it("matches the app record with the app's name, also when it runs without an image", () => {
        const catalog = [
            { id: "email", name: "email.herp.app", title: { en: "E-Mail" }, description: { en: "Mail." }, icon: "https://herp.app/e.svg", image: "herpapp/email:latest" },
            { id: "pdf", name: "pdf.herp.app", title: { en: "PDF" }, description: { en: "Docs." }, icon: "https://herp.app/p.svg", image: "herpapp/pdf:latest" },
        ];
        const apps = [
            { _hid: "App.1", name: "email.herp.app", installed: true },
            { _hid: "App.2", name: "pdf.herp.app", image: "registry.example.com/herp-apps/pdf:dev", installed: false },
        ];
        const entries = matchMarketplaceApps(catalog, apps);
        expect(entries.map(({ id, appId, installed }) => ({ id, appId, installed }))).toEqual([
            { id: "email", appId: "App.1", installed: true },
            { id: "pdf", appId: "App.2", installed: false },
        ]);
    });
});

describe("matchMarketplaceApps", () => {
    const catalog = [
        { id: "email", title: { en: "E-Mail" }, description: { en: "Mail." }, icon: "https://herp.app/e.svg", image: "herpapp/email:latest" },
        { id: "pdf", title: { en: "PDF" }, description: { en: "Docs." }, icon: "https://herp.app/p.svg", image: "herpapp/pdf:latest" },
        { id: "mcp", title: { en: "MCP" }, description: { en: "Tools." }, icon: "https://herp.app/m.svg", image: "herpapp/mcp:latest" },
    ];

    it("adds the app record from the same image repository, whatever the tag", () => {
        const apps: Array<Partial<IApp>> = [
            { _hid: "App.1", image: "docker.io/herpapp/email:1.4.0", installed: true },
            { _hid: "App.2", image: "herpapp/pdf", installed: false },
            { _hid: "App.3", image: "registry.example.com/herpapp/mcp:latest", installed: true },
            { _hid: "App.4", installed: true },
            { _hid: "App.5", image: "not a valid reference!" },
        ];
        const entries = matchMarketplaceApps(catalog, apps);
        expect(entries.map(({ id, appId, installed }) => ({ id, appId, installed }))).toEqual([
            { id: "email", appId: "App.1", installed: true },
            { id: "pdf", appId: "App.2", installed: false },
            { id: "mcp", appId: undefined, installed: undefined },
        ]);
    });
});
