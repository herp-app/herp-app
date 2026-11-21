import * as Mongoose from "mongoose";
import HerpId from "./idProvider/IdProvider.js";
import { hidIdPart } from "./helper.js";

/**
 * @file Covers `hidIdPart` in helper.ts with every shape a reference comes in. It also compares it
 * with the three hand-written copies it was made from (ContentResolver, VersionService and
 * SecurityReconciliation), so the places where they differ are written down.
 */

const HEX = "0123456789abcdef01234567";

/** The copy in VersionService before the helper. */
function versionServiceCopy(value: unknown): string {
    if (value === null || value === undefined) { return ""; }
    const raw = typeof value === "object" && "_hid" in (value as Record<string, unknown>)
        ? String((value as Record<string, unknown>)._hid)
        : String(value);
    return raw.includes(".") ? raw.slice(raw.lastIndexOf(".") + 1) : raw;
}

/** The copy in ContentResolver before the helper. */
function contentResolverCopy(value: unknown): string {
    const raw = value !== null && typeof value === "object" && "_hid" in (value as Record<string, unknown>)
        ? String((value as Record<string, unknown>)._hid)
        : String(value);
    return raw.includes(".") ? raw.slice(raw.lastIndexOf(".") + 1) : raw;
}

/** The copy in SecurityReconciliation before the helper. */
function securityReconciliationCopy(reference: unknown): string {
    const raw = String(reference);
    return raw.includes(".") ? raw.slice(raw.lastIndexOf(".") + 1) : raw;
}

const objectId = new Mongoose.Types.ObjectId(HEX);
const herpId = new HerpId(`Content__system__users.${HEX}`);
const recordWithHid = { _hid: `Content__system__users.${HEX}` };
const recordWithHerpId = { _hid: herpId };
const recordWithUndefinedHid = { _hid: undefined };

/** Every shape a reference can reach the helper in. */
const TABLE: unknown[] = [
    `Content__system__users.${HEX}`,
    HEX,
    "a.b.c",
    "a.",
    ".x",
    "",
    "no-dot",
    herpId,
    objectId,
    recordWithHid,
    recordWithHerpId,
    recordWithUndefinedHid,
    { _hid: { _hid: `User.${HEX}` } },
    { name: "x" },
    [`User.${HEX}`],
    42,
    1.5,
    true,
    null,
    undefined,
];

describe("hidIdPart", () => {
    it("reads the part after the last dot of a string", () => {
        expect(hidIdPart(`Content__system__users.${HEX}`)).toBe(HEX);
        expect(hidIdPart("a.b.c")).toBe("c");
        expect(hidIdPart("a.")).toBe("");
        expect(hidIdPart(".x")).toBe("x");
    });

    it("keeps a string without a dot whole", () => {
        expect(hidIdPart(HEX)).toBe(HEX);
        expect(hidIdPart("no-dot")).toBe("no-dot");
        expect(hidIdPart("")).toBe("");
    });

    it("reads a HerpId, a bare ObjectId and a record with a _hid", () => {
        expect(hidIdPart(herpId)).toBe(HEX);
        expect(hidIdPart(objectId)).toBe(HEX);
        expect(hidIdPart({ _hid: `User.${HEX}` })).toBe(HEX);
        expect(hidIdPart({ _hid: herpId })).toBe(HEX);
    });

    it("reads a _hid only one level deep, like the copies before it", () => {
        expect(hidIdPart({ _hid: { _hid: `User.${HEX}` } })).toBe("[object Object]");
        expect(hidIdPart({ _hid: undefined })).toBe("undefined");
        expect(hidIdPart({ name: "x" })).toBe("[object Object]");
    });

    it("gives an empty string for null and undefined", () => {
        expect(hidIdPart(null)).toBe("");
        expect(hidIdPart(undefined)).toBe("");
    });

    it("gives the same result as the VersionService copy for every shape", () => {
        for (const value of TABLE) {
            expect(hidIdPart(value)).toBe(versionServiceCopy(value));
        }
    });

    it("differs from the ContentResolver copy only for null and undefined", () => {
        for (const value of TABLE) {
            if (value === null || value === undefined) {
                expect(contentResolverCopy(value)).toBe(String(value));
                expect(hidIdPart(value)).toBe("");
            } else {
                expect(hidIdPart(value)).toBe(contentResolverCopy(value));
            }
        }
    });

    it("differs from the SecurityReconciliation copy for null, undefined and a record with a _hid", () => {
        // That copy reads every value as String(value), so a plain record gives "[object Object]".
        const differing = new Set<unknown>([null, undefined, recordWithHid, recordWithHerpId, recordWithUndefinedHid]);
        for (const value of TABLE) {
            if (differing.has(value)) {
                expect(hidIdPart(value)).not.toBe(securityReconciliationCopy(value));
            } else {
                expect(hidIdPart(value)).toBe(securityReconciliationCopy(value));
            }
        }
    });
});
