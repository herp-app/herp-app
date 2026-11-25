import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";
import * as Crypto from "node:crypto";
import HerpRestApi from "./HerpRestApi.js";

/**
 * @file Unit specs for the query string HerpRestApi.get builds from RestApiQueryString: every
 * parameter goes out under the name the core's REST routes accept (the content routes drop
 * unknown keys silently), and the signed request target carries exactly the query string that
 * is sent. axios.get is replaced by a recording fake; no server is needed.
 */

const connectionDetails = {
    apiKey: "test-key",
    apiSecret: "test-secret",
    host: "http://localhost",
    port: 5050,
    routePrefix: "/api",
};

/** The Authorization header the core expects for a signed GET of this request target. */
function expectedSignature(requestTarget: string): string {
    const signingString = `(request-target): get ${requestTarget}\nhost: localhost:5050`;
    const signature = Crypto.createHmac("sha256", connectionDetails.apiSecret).update(signingString).digest("base64");
    return `Signature keyId="${connectionDetails.apiKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
}

type SentGet = { url: string; config?: AxiosRequestConfig };

describe("HerpRestApi query string", () => {

    const originalGet = axios.get;
    let sent: SentGet[] = [];

    beforeEach(() => {
        sent = [];
        const recordingGet = async (url: string, config?: AxiosRequestConfig): Promise<Partial<AxiosResponse>> => {
            sent.push({ url, config });
            return { data: {}, status: 200, headers: {} };
        };
        axios.get = recordingGet as unknown as typeof axios.get;
    });

    afterEach(() => {
        axios.get = originalGet;
    });

    /** The URL and the Authorization header of the one GET that went out. */
    function sentRequest(): { url: string; authorization: unknown } {
        expect(sent).toHaveLength(1);
        return { url: sent[0].url, authorization: sent[0].config?.headers?.Authorization };
    }

    it("sends populateLevel under the name the content routes accept", async () => {
        const api = new HerpRestApi(connectionDetails, { enabled: false });

        await api.get("/content/prepress/printJobs", { populateLevel: 2 });

        const { url } = sentRequest();
        expect(url).toBe("http://localhost:5050/api/content/prepress/printJobs?populateLevel=2");
        expect(url).not.toContain("populateByLevel");
    });

    it("signs exactly the query string it sends", async () => {
        const api = new HerpRestApi(connectionDetails, { enabled: false });

        await api.get("/content/prepress/printJobs/Content__prepress__printJobs.abc", { populateLevel: 1 });

        const { authorization } = sentRequest();
        expect(authorization).toBe(expectedSignature("/api/content/prepress/printJobs/Content__prepress__printJobs.abc?populateLevel=1"));
    });

    it("keeps every parameter in its order next to populateLevel", async () => {
        const api = new HerpRestApi(connectionDetails, { enabled: false });

        await api.get("/content/prepress/printJobs", {
            populate: ["customer", "order.items"],
            limit: 10,
            skip: 20,
            sort: JSON.stringify({ name: 1 }),
            filter: JSON.stringify({ fields: { name: "a b" } }),
            populateLevel: 3,
        });

        const { url } = sentRequest();
        expect(url).toBe(
            "http://localhost:5050/api/content/prepress/printJobs"
            + "?populate=customer&populate=order.items&limit=10&skip=20"
            + "&sort=%7B%22name%22%3A1%7D"
            + "&filter=%7B%22fields%22%3A%7B%22name%22%3A%22a%20b%22%7D%7D"
            + "&populateLevel=3",
        );
    });

    it("leaves populateLevel out when it is not set", async () => {
        const api = new HerpRestApi(connectionDetails, { enabled: false });

        await api.get("/content/prepress/printJobs", { limit: 5 });

        const { url } = sentRequest();
        expect(url).toBe("http://localhost:5050/api/content/prepress/printJobs?limit=5");
    });
});
