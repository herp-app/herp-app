import { mimeTypeFor } from "./mime.js";

describe("mimeTypeFor", () => {
    it("derives the type from the extension when the header is missing", () => {
        expect(mimeTypeFor("foto.jpg", undefined)).toBe("image/jpeg");
        expect(mimeTypeFor("angebot.PDF", undefined)).toBe("application/pdf");
        expect(mimeTypeFor("layout.eps", undefined)).toBe("application/postscript");
    });

    it("treats octet-stream as missing (Finder/Explorer default)", () => {
        expect(mimeTypeFor("foto.jpg", "application/octet-stream")).toBe("image/jpeg");
        expect(mimeTypeFor("clip.mov", "application/octet-stream; charset=binary")).toBe("video/quicktime");
    });

    it("keeps a specific client type", () => {
        expect(mimeTypeFor("foto.jpg", "image/png")).toBe("image/png");
        expect(mimeTypeFor("data.bin", "application/x-custom; profile=x")).toBe("application/x-custom");
    });

    it("falls back to octet-stream for unknown extensions", () => {
        expect(mimeTypeFor("data.xyz123", undefined)).toBe("application/octet-stream");
        expect(mimeTypeFor("noext", "application/octet-stream")).toBe("application/octet-stream");
    });
});
