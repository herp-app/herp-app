import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CORE_SIGNATURE_ALGORITHM, CORE_SIGNED_HEADERS, coreSignatureHeader, coreSigningString, parseSignatureHeader } from "./coreSignature.js";

/**
 * @file Specs of the signature the core puts on a call to an app: the text that is signed, the
 * Authorization header that carries the signature, and reading that header back on the app side.
 */

describe("coreSigningString", () => {
    it("covers the method, the path, the host and the date, one per line", () => {
        assert.equal(
            coreSigningString({ method: "POST", path: "/install/settings-changed", host: "pdf:6100", date: "Sun, 15 Nov 2026 20:00:00 GMT" }),
            "(request-target): post /install/settings-changed\nhost: pdf:6100\ndate: Sun, 15 Nov 2026 20:00:00 GMT",
        );
    });
});

describe("coreSignatureHeader and parseSignatureHeader", () => {
    it("reads back what the core wrote", () => {
        const header = coreSignatureHeader({ keyId: "657b2407a7c3fb2008e1c2aa", signature: "abc+/=" });

        assert.equal(header, `Signature keyId="657b2407a7c3fb2008e1c2aa",algorithm="${CORE_SIGNATURE_ALGORITHM}",headers="${CORE_SIGNED_HEADERS}",signature="abc+/="`);
        assert.deepEqual(parseSignatureHeader(header), {
            keyId: "657b2407a7c3fb2008e1c2aa",
            algorithm: CORE_SIGNATURE_ALGORITHM,
            headers: CORE_SIGNED_HEADERS,
            signature: "abc+/=",
        });
    });

    it("is nothing for a missing, foreign or incomplete header", () => {
        assert.equal(parseSignatureHeader(undefined), undefined);
        assert.equal(parseSignatureHeader(""), undefined);
        assert.equal(parseSignatureHeader("Bearer abc"), undefined);
        assert.equal(parseSignatureHeader('Signature keyId="k",algorithm="hmac-sha256"'), undefined);
        assert.equal(parseSignatureHeader(["Signature keyId=\"k\""]), undefined);
    });
});
