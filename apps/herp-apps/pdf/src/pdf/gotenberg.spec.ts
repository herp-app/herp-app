import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { IGotenbergOptions } from "./gotenberg.js";
import { gotenbergRenderer, htmlToPdf, redactUrl } from "./gotenberg.js";

/**
 * @file Specs of the Gotenberg client with a faked fetch: the basic auth header, error texts that
 * never carry a password, and a renderer that reads its options again for every document.
 */
describe("Gotenberg client", () => {

    let calls: Array<{ url: string; init?: RequestInit }>;
    let answer: () => Response;

    beforeEach(() => {
        calls = [];
        answer = () => new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
        jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
            calls.push({ url: String(input), init });
            return answer();
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    const headersOf = (index = 0): Headers => new Headers(calls[index].init?.headers);

    it("posts the html to the chromium route", async () => {
        const pdf = await htmlToPdf("<p>x</p>", { url: "http://gotenberg:3000/" });

        expect(calls[0].url).toBe("http://gotenberg:3000/forms/chromium/convert/html");
        expect(pdf.toString()).toBe("%PDF");
    });

    it("sends no Authorization header without basic auth", async () => {
        await htmlToPdf("<p>x</p>", { url: "http://gotenberg:3000" });

        expect(headersOf().has("authorization")).toBe(false);
    });

    it("sends an Authorization: Basic header when user and password are set", async () => {
        await htmlToPdf("<p>x</p>", { url: "https://pdf.example.com", basicAuth: { user: "pdf", password: "s3cr:et" } });

        expect(headersOf().get("authorization")).toBe(`Basic ${Buffer.from("pdf:s3cr:et").toString("base64")}`);
    });

    // Documentation more than a guard: the error text is built from the status and the body only.
    // The guards are the user info specs below and describeGotenberg in gotenbergOptions.spec.ts.
    it("never puts the password or the header into an error", async () => {
        answer = () => new Response("Unauthorized", { status: 401 });
        const options: IGotenbergOptions = { url: "https://pdf.example.com", basicAuth: { user: "pdf", password: "s3cret" } };

        const error = await htmlToPdf("<p>x</p>", options).then(() => undefined, (e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        const message = (error as Error).message;
        expect(message).toMatch(/HTTP 401/);
        expect(message).toMatch(/basic auth/);
        expect(message).not.toContain("s3cret");
        expect(message).not.toContain(Buffer.from("pdf:s3cret").toString("base64"));
    });

    it("leaves credentials in the url out of an error", async () => {
        jest.spyOn(globalThis, "fetch").mockImplementation(async () => { throw new TypeError("fetch failed"); });

        const error = await htmlToPdf("<p>x</p>", { url: "https://pdf:s3cret@pdf.example.com" }).then(() => undefined, (e: unknown) => e);

        expect((error as Error).message).toMatch(/not reachable/);
        expect((error as Error).message).not.toContain("s3cret");
    });

    it("takes user info in the url as basic auth and never fetches the url with it", async () => {
        await htmlToPdf("<p>x</p>", { url: "https://pdf:s3cret@pdf.example.com" });

        expect(calls[0].url).toBe("https://pdf.example.com/forms/chromium/convert/html");
        expect(headersOf().get("authorization")).toBe(`Basic ${Buffer.from("pdf:s3cret").toString("base64")}`);
    });

    it("redacts the user info of a url", () => {
        expect(redactUrl("https://pdf:s3cret@pdf.example.com/x")).toBe("https://pdf.example.com/x");
        expect(redactUrl("http://gotenberg:3000")).toBe("http://gotenberg:3000");
        expect(redactUrl("not a url")).toBe("not a url");
    });

    it("reads the options again for every document", async () => {
        let current: IGotenbergOptions = { url: "http://gotenberg:3000" };
        const renderer = gotenbergRenderer(() => current);

        await renderer.render("<p>1</p>");
        current = { url: "https://pdf.example.com", basicAuth: { user: "pdf", password: "new" } };
        await renderer.render("<p>2</p>");

        expect(calls.map((call) => call.url)).toEqual([
            "http://gotenberg:3000/forms/chromium/convert/html",
            "https://pdf.example.com/forms/chromium/convert/html",
        ]);
        expect(headersOf(0).has("authorization")).toBe(false);
        expect(headersOf(1).get("authorization")).toBe(`Basic ${Buffer.from("pdf:new").toString("base64")}`);
    });

    it("waits for options that come as a promise", async () => {
        const renderer = gotenbergRenderer(async () => ({ url: "http://other:3000" }));

        await renderer.render("<p>x</p>");

        expect(calls[0].url).toBe("http://other:3000/forms/chromium/convert/html");
    });
});
