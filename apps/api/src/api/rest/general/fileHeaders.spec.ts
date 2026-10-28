import { FILE_SANDBOX_POLICY, servedFileType } from "./fileHeaders.js";

/**
 * @file Spec of the file safety headers: a stored type is served as exactly one well-formed media
 * type (lists and comments a browser would read differently become a download), a well-formed
 * charset stays, and the sandbox allows no scripts and loads nothing from elsewhere.
 */

describe("servedFileType", () => {
    it.each([
        ["application/pdf", "application/pdf"],
        ["IMAGE/PNG", "image/png"],
        ["image/svg+xml", "image/svg+xml"],
        [" text/html ", "text/html"],
        ["text/plain; charset=ISO-8859-1", "text/plain; charset=iso-8859-1"],
        ["text/plain; charset=\"utf-8\"", "text/plain; charset=utf-8"],
        ["text/csv; header=present", "text/csv"],
    ])("serves %s as %s", (stored, served) => {
        expect(servedFileType(stored)).toBe(served);
    });

    it.each([
        "text/plain, text/html",
        "text/plain,text/html",
        "application/pdf, text/html",
        "image/png,text/html; name=x",
        "text/html (x)",
        "text/html\"",
        "text",
        "/html",
        "",
        undefined,
    ])("serves %s as a plain download", (stored) => {
        expect(servedFileType(stored)).toBe("application/octet-stream");
    });

    it("drops a charset that is not one token", () => {
        expect(servedFileType("text/plain; charset=utf-8, text/html")).toBe("text/plain");
    });
});

describe("FILE_SANDBOX_POLICY", () => {
    it("sandboxes without allowing scripts, and loads nothing from elsewhere", () => {
        const directives = FILE_SANDBOX_POLICY.split(";").map((directive) => directive.trim());
        expect(directives[0]).toBe("sandbox");
        expect(FILE_SANDBOX_POLICY).not.toMatch(/allow-scripts|allow-same-origin/);
        expect(directives).toContain("default-src 'none'");
    });
});
