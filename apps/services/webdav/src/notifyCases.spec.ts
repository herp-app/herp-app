import { classifyFailure } from "./notifyCases.js";

const PATH = "Kunden/ACME/Bestellungen/262035214/Druckdateien/A-2540177.pdf";

describe("classifyFailure", () => {
    it("maps 'must be an array' → cfg.fieldNotArray (error, user + log)", () => {
        const e = classifyFailure(400, 'Field: "value" must be an array for field [customerFiles]', PATH);
        expect(e?.code).toBe("cfg.fieldNotArray");
        expect(e?.severity).toBe("error");
        expect(e?.userMessage).toContain("A-2540177.pdf");
        expect(e?.userMessage).toContain("Druckdateien");
        expect(e?.userMessage).not.toContain("FieldMultiple"); // no jargon for the user
        expect(e?.logMessage).toContain("multiple:true");        // jargon for the admin log
    });

    it("maps 'must contain at least 1 items' → cfg.minItems (warning)", () => {
        const e = classifyFailure(400, 'must contain at least 1 items for field [printFiles]', PATH);
        expect(e?.code).toBe("cfg.minItems");
        expect(e?.severity).toBe("warning");
        expect(e?.userMessage).toContain("at least one file");
    });

    it("maps 'is not an asset id' → cfg.fieldRequiredEmpty (error)", () => {
        const e = classifyFailure(400, 'The value "undefined" is not an asset id or a populated asset for field [previewImage]', PATH);
        expect(e?.code).toBe("cfg.fieldRequiredEmpty");
        expect(e?.severity).toBe("error");
    });

    it("maps 'Bundle … does not exist' → cfg.entityMissing", () => {
        const e = classifyFailure(500, "Wrong data! Bundle sales does not exist.", "Kunden/ACME/Bestellungen");
        expect(e?.code).toBe("cfg.entityMissing");
        expect(e?.userMessage).toContain("Bestellungen");
    });

    it("passes through the friendly single-file message → slot.occupied (info)", () => {
        const reason = '“Positionsbild” holds a single file — replace “foto.jpg” instead';
        const e = classifyFailure(403, reason, "…/Positionsbild/new.jpg");
        expect(e?.code).toBe("slot.occupied");
        expect(e?.severity).toBe("info");
        expect(e?.userMessage).toBe(reason); // already user-friendly
    });

    it("passes through the extension message → gate.extension (warning)", () => {
        const reason = '".exe" is not allowed here — this folder accepts: pdf, eps';
        const e = classifyFailure(403, reason, "…/Druckdateien/virus.exe");
        expect(e?.code).toBe("gate.extension");
        expect(e?.userMessage).toBe(reason);
    });

    it("maps a permission denial → perm.denied", () => {
        const e = classifyFailure(403, "You don't have the permission for Asset update", PATH);
        expect(e?.code).toBe("perm.denied");
        expect(e?.severity).toBe("error");
        expect(e?.userMessage).toContain("permission");
    });

    it("maps an unmatched 5xx → sys.unavailable", () => {
        const e = classifyFailure(502, "Blob request failed with 500", PATH);
        expect(e?.code).toBe("sys.unavailable");
        expect(e?.userMessage).toContain("briefly unavailable");
    });

    it("never notifies on 404 (stale paths, package probes)", () => {
        expect(classifyFailure(404, 'WebDAV path segment "Contents" not found', "Kunden/ACME/Contents")).toBeUndefined();
    });

    it("stays silent on an unmatched 4xx (noise)", () => {
        expect(classifyFailure(400, "some unrecognised client thing", PATH)).toBeUndefined();
    });
});
