import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import axios from "axios";
import HerpRestApi from "./HerpRestApi.js";

const connectionDetails = {
    apiKey: "test-key",
    apiSecret: "test-secret",
    host: "http://localhost",
    port: 5050,
    routePrefix: "/api",
};

/**
 * @file Specs of the short GET cache of HerpRestApi: what it keeps, when it forgets, and that a single
 * read can skip it (`cache: false`) for answers that must be fresh and must not stay in memory.
 */

describe("HerpRestApi Cache", () => {

    let getSpy: jest.SpiedFunction<typeof axios.get>;
    let postSpy: jest.SpiedFunction<typeof axios.post>;
    let putSpy: jest.SpiedFunction<typeof axios.put>;
    let deleteSpy: jest.SpiedFunction<typeof axios.delete>;

    beforeEach(() => {
        getSpy = jest.spyOn(axios, "get").mockResolvedValue({ data: { id: 1 }, status: 200, headers: {} } as never);
        postSpy = jest.spyOn(axios, "post").mockResolvedValue({ data: {}, status: 201 } as never);
        putSpy = jest.spyOn(axios, "put").mockResolvedValue({ data: {}, status: 200 } as never);
        deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue({ data: {}, status: 200 } as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("when cache is enabled (default)", () => {

        it("should return cached result for identical GET requests", async () => {
            const api = new HerpRestApi(connectionDetails);

            const result1 = await api.get("/content/test/entity");
            const result2 = await api.get("/content/test/entity");

            expect(getSpy).toHaveBeenCalledTimes(1);
            expect(result1).toStrictEqual(result2);
        });

        it("should cache separately for different paths", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path/1");
            await api.get("/path/2");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });

        it("should cache separately for different query params", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path", { limit: 10 });
            await api.get("/path", { limit: 20 });

            expect(getSpy).toHaveBeenCalledTimes(2);
        });

        it("should expire cache entries after TTL", async () => {
            const api = new HerpRestApi(connectionDetails, { ttl: 0.05 }); // 50ms

            await api.get("/path");

            // Wait for TTL to expire
            await new Promise(resolve => setTimeout(resolve, 80));

            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });

        it("should invalidate cache on POST", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path");
            await api.post("/other", {});
            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });

        it("should invalidate cache on PUT", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path");
            await api.put("/other", {});
            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });

        it("should invalidate cache on DELETE", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path");
            await api.delete("/other");
            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });

        it("should clear cache via public clearCache()", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path");
            api.clearCache();
            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });
    });

    describe("a single read with cache: false", () => {

        // An answer like the app's own settings must be fresh and must not stay in the cache.
        it("goes to the server every time and keeps nothing for the next read", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/apps/self/settings", undefined, { cache: false });
            await api.get("/apps/self/settings", undefined, { cache: false });
            await api.get("/apps/self/settings");

            expect(getSpy).toHaveBeenCalledTimes(3);
        });

        it("does not answer from an entry other reads left in the cache", async () => {
            const api = new HerpRestApi(connectionDetails);

            await api.get("/path");
            await api.get("/path", undefined, { cache: false });

            expect(getSpy).toHaveBeenCalledTimes(2);
        });
    });

    describe("when cache is disabled", () => {

        it("should not cache GET requests", async () => {
            const api = new HerpRestApi(connectionDetails, { enabled: false });

            await api.get("/path");
            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(2);
        });
    });

    describe("with custom TTL", () => {

        it("should respect custom TTL and keep cache within window", async () => {
            const api = new HerpRestApi(connectionDetails, { ttl: 2 }); // 2 seconds

            await api.get("/path");
            await api.get("/path");

            expect(getSpy).toHaveBeenCalledTimes(1);
        });
    });
});
