import {
    dedupeFilenames,
    dedupeNames,
    extensionOf,
    folderNameMatchesRecord,
    recordFolderName,
    replaceIndexToken,
    sanitizeSegment,
    shortId,
    suffixOfFolderName,
} from "./naming.js";

describe("sanitizeSegment", () => {
    it("keeps spaces, dashes and umlauts", () => {
        expect(sanitizeSegment("Inquiry #1234 – ACME GmbH")).toBe("Inquiry #1234 – ACME GmbH");
        expect(sanitizeSegment("Ärger-Datei")).toBe("Ärger-Datei");
    });

    it("replaces characters Windows forbids", () => {
        expect(sanitizeSegment('a<b>c:d"e/f\\g|h?i*j')).toBe("a_b_c_d_e_f_g_h_i_j");
    });

    it("strips trailing dots and spaces (Windows)", () => {
        expect(sanitizeSegment("report. ")).toBe("report");
    });

    it("caps overlong labels", () => {
        expect(sanitizeSegment("x".repeat(500)).length).toBeLessThanOrEqual(120);
    });

    it("canonicalises to NFC so decomposed input matches (macOS)", () => {
        // Build both encodings explicitly to avoid editor normalisation.
        const decomposed = "T" + "u\u0308" + "rschild"; // NFD: u + combining diaeresis
        const precomposed = "T" + "\u00fc" + "rschild"; // NFC: u-umlaut
        expect(decomposed).not.toBe(precomposed);
        expect(sanitizeSegment(decomposed)).toBe(precomposed);
        expect(sanitizeSegment(decomposed)).toBe(sanitizeSegment(precomposed));
    });
});

describe("record folder names", () => {
    const hid = "Content__his__order.68b1f0000000000000a3f9c2";

    it("uses the plain label — no suffix", () => {
        expect(recordFolderName("Order 9001", "order")).toBe("Order 9001");
    });

    it("falls back to the entity name for empty labels", () => {
        expect(recordFolderName("", "order")).toBe("order");
    });

    it("extracts a suffix of older suffixed paths", () => {
        expect(suffixOfFolderName("Order 9001 [a3f9c2]")).toBe("a3f9c2");
        expect(suffixOfFolderName("No suffix here")).toBeUndefined();
    });

    it("matches by exact name", () => {
        expect(folderNameMatchesRecord("Order 9001", hid, "Order 9001")).toBe(true);
        expect(folderNameMatchesRecord("Other", hid, "Order 9001")).toBe(false);
    });

    it("keeps resolving older suffixed paths via the short id", () => {
        expect(folderNameMatchesRecord("Old Label [a3f9c2]", hid, "New Label")).toBe(true);
    });

    it("prefers the exact match even when the name looks suffixed", () => {
        expect(folderNameMatchesRecord("SKU [abc123]", hid, "SKU [abc123]")).toBe(true);
    });

    it("computes short ids from hids and raw ids", () => {
        expect(shortId(hid)).toBe("a3f9c2");
        expect(shortId("68b1f0000000000000a3f9c2")).toBe("a3f9c2");
    });
});

describe("dedupeNames", () => {
    it("keeps unique names plain", () => {
        const names = dedupeNames([
            { key: 1, base: "ACME", suffix: "aaa111" },
            { key: 2, base: "Globex", suffix: "bbb222" },
        ]);
        expect(names.get(1)).toBe("ACME");
        expect(names.get(2)).toBe("Globex");
    });

    it("suffixes ALL colliding entries (order-independent)", () => {
        const names = dedupeNames([
            { key: 1, base: "ACME", suffix: "aaa111" },
            { key: 2, base: "ACME", suffix: "bbb222" },
            { key: 3, base: "Globex", suffix: "ccc333" },
        ]);
        expect(names.get(1)).toBe("ACME [aaa111]");
        expect(names.get(2)).toBe("ACME [bbb222]");
        expect(names.get(3)).toBe("Globex");
    });

    it("detects collisions case-insensitively", () => {
        const names = dedupeNames([
            { key: 1, base: "acme", suffix: "aaa111" },
            { key: 2, base: "ACME", suffix: "bbb222" },
        ]);
        expect(names.get(1)).toBe("acme [aaa111]");
        expect(names.get(2)).toBe("ACME [bbb222]");
    });

    it("stays unique even for identical base and suffix", () => {
        const names = dedupeNames([
            { key: 1, base: "X", suffix: "s1" },
            { key: 2, base: "X", suffix: "s1" },
        ]);
        expect(names.get(1)).not.toBe(names.get(2));
    });
});

describe("dedupeFilenames", () => {
    it("keeps unique names untouched", () => {
        const names = dedupeFilenames([
            { hid: "Content__system__assets.000000000000000000000001", filename: "a.pdf" },
            { hid: "Content__system__assets.000000000000000000000002", filename: "b.pdf" },
        ]);
        expect(names.get("Content__system__assets.000000000000000000000001")).toBe("a.pdf");
        expect(names.get("Content__system__assets.000000000000000000000002")).toBe("b.pdf");
    });

    it("suffixes duplicates before the extension", () => {
        const names = dedupeFilenames([
            { hid: "Content__system__assets.000000000000000000000001", filename: "a.pdf" },
            { hid: "Content__system__assets.0000000000000000000000ff", filename: "a.pdf" },
        ]);
        expect(names.get("Content__system__assets.0000000000000000000000ff")).toBe("a [0000ff].pdf");
    });

    it("treats duplicate detection case-insensitively", () => {
        const names = dedupeFilenames([
            { hid: "Content__system__assets.000000000000000000000001", filename: "A.PDF" },
            { hid: "Content__system__assets.0000000000000000000000ff", filename: "a.pdf" },
        ]);
        expect(names.get("Content__system__assets.0000000000000000000000ff")).toBe("a [0000ff].pdf");
    });
});

describe("replaceIndexToken", () => {
    it("replaces {{index}} with the 1-based position", () => {
        expect(replaceIndexToken("Position {{index}}", 0)).toBe("Position 1");
        expect(replaceIndexToken("Position {{ index }}", 2)).toBe("Position 3");
    });

    it("leaves other expressions alone", () => {
        expect(replaceIndexToken("{{context(record:/no)}}", 0)).toBe("{{context(record:/no)}}");
    });
});

describe("extensionOf", () => {
    it("returns the lowercase extension", () => {
        expect(extensionOf("Angebot.PDF")).toBe("pdf");
        expect(extensionOf("archive.tar.gz")).toBe("gz");
        expect(extensionOf("noext")).toBe("");
        expect(extensionOf(".hidden")).toBe("");
    });
});
