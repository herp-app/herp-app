import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { randomUuid } from "./randomUuid.js";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A crypto source without `randomUUID`, like a browser page outside a secure context. */
const insecureContext = {
    getRandomValues: (array: Uint8Array): Uint8Array => webcrypto.getRandomValues(array),
};

describe("randomUuid", () => {
    it("uses crypto.randomUUID where available", () => {
        const source = {
            randomUUID: (): string => "11111111-2222-4333-8444-555555555555",
            getRandomValues: (): Uint8Array => {
                throw new Error("must not be called");
            },
        };
        assert.equal(randomUuid(source), "11111111-2222-4333-8444-555555555555");
    });

    it("builds a version 4 UUID from getRandomValues without randomUUID", () => {
        for (let i = 0; i < 200; i++) {
            assert.match(randomUuid(insecureContext), UUID_V4);
        }
    });

    it("sets version and variant bits regardless of the random bytes", () => {
        const allOnes = { getRandomValues: (array: Uint8Array): Uint8Array => array.fill(0xff) };
        const allZeros = { getRandomValues: (array: Uint8Array): Uint8Array => array.fill(0x00) };
        assert.equal(randomUuid(allOnes), "ffffffff-ffff-4fff-bfff-ffffffffffff");
        assert.equal(randomUuid(allZeros), "00000000-0000-4000-8000-000000000000");
    });

    it("gives distinct ids", () => {
        const ids = new Set(Array.from({ length: 1000 }, () => randomUuid(insecureContext)));
        assert.equal(ids.size, 1000);
    });

    it("falls back to the global crypto", () => {
        assert.match(randomUuid(), UUID_V4);
    });
});
