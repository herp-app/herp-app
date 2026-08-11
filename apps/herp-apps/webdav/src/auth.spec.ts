import * as Crypto from "node:crypto";
import { parseBasicAuth, signatureHeader } from "./auth.js";
import { isJunkName, isJunkPath } from "./junk.js";

const KEY_ID = "660d1a0fefbaa42b368316dc";

function basic(user: string, password: string): string {
    return `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
}

describe("parseBasicAuth", () => {
    it("splits the app password into key id and secret", () => {
        const credentials = parseBasicAuth(basic("hans", `${KEY_ID}.s3cr3t$%`));
        expect(credentials).toEqual({ keyId: KEY_ID, secret: "s3cr3t$%" });
    });

    it("keeps colons inside the password (RFC 7617 first-colon rule)", () => {
        const credentials = parseBasicAuth(basic("hans", `${KEY_ID}.se:cr:et`));
        expect(credentials?.secret).toBe("se:cr:et");
    });

    it("rejects passwords without the key-id prefix", () => {
        expect(parseBasicAuth(basic("hans", "just-a-secret"))).toBeUndefined();
        expect(parseBasicAuth(basic("hans", "deadbeef.secret"))).toBeUndefined();
    });

    it("rejects other schemes and malformed headers", () => {
        expect(parseBasicAuth(undefined)).toBeUndefined();
        expect(parseBasicAuth("Bearer abc")).toBeUndefined();
        expect(parseBasicAuth("Basic not-base64!!")).toBeUndefined();
    });
});

describe("signatureHeader", () => {
    it("signs (request-target) and host exactly like herp-connect", () => {
        const connection = { host: "http://localhost", port: 5050, routePrefix: "/api" };
        const header = signatureHeader({ keyId: KEY_ID, secret: "topsecret" }, connection, "GET", "/api/assets/x/blob");

        const signingString = "(request-target): get /api/assets/x/blob\nhost: localhost:5050";
        const expected = Crypto.createHmac("sha256", "topsecret").update(signingString).digest("base64");

        expect(header).toBe(
            `Signature keyId="${KEY_ID}",algorithm="hmac-sha256",headers="(request-target) host",signature="${expected}"`,
        );
    });
});

describe("junk detection", () => {
    it("flags OS noise files", () => {
        for (const name of [".DS_Store", "._angebot.pdf", "Thumbs.db", "desktop.ini", "~$report.docx", ".~lock.report.odt#"]) {
            expect(isJunkName(name)).toBe(true);
        }
    });

    it("flags editor / download temp + lock companions", () => {
        for (const name of [
            "layout.psd.crdownload", // Chrome download in progress
            "print.pdf.part",        // Firefox
            "big.iso.download",      // Safari
            ".sb-a1b2c3d4",          // macOS atomic-save temp dir
            ".#report.odt",          // emacs lock
            "#draft.txt#",           // emacs auto-save
            "notes.txt.swp",         // vim swap
            "chapter.tex~",          // trailing-tilde backup
        ]) {
            expect(isJunkName(name)).toBe(true);
        }
    });

    it("keeps real files (no over-filtering)", () => {
        for (const name of [
            "angebot.pdf",
            "layout.eps",
            "a~b.txt",       // tilde in the middle, not trailing
            "DS_Store.txt",
            "banner.swf",    // Flash — must NOT match the vim .sw[po] rule
            "report.partly", // not ".part"
            "sketch.psd",
        ]) {
            expect(isJunkName(name)).toBe(false);
        }
    });

    it("flags junk anywhere on the path", () => {
        expect(isJunkPath("Production/Order [a3f9c2]/.DS_Store")).toBe(true);
        expect(isJunkPath("Production/Order [a3f9c2]/Druckdateien/angebot.pdf")).toBe(false);
    });
});
