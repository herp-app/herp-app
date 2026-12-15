import { describe, expect, it } from "@jest/globals";
import { srgbProfile } from "./iccProfile.js";

/**
 * @file Specs of the sRGB ICC profile that PDF/A output intents carry: a valid
 * ICC v2 display profile (header, tag table, tag types), with the sRGB
 * primaries adapted to D50 and the sRGB tone curve.
 */
describe("srgbProfile", () => {

    const ascii = (bytes: Buffer, at: number) => bytes.subarray(at, at + 4).toString("ascii");
    const s15 = (bytes: Buffer, at: number) => bytes.readInt32BE(at) / 65536;

    function tags(bytes: Buffer): Map<string, { offset: number; size: number }> {
        const count = bytes.readUInt32BE(128);
        const table = new Map<string, { offset: number; size: number }>();
        for (let index = 0; index < count; index += 1) {
            const at = 132 + index * 12;
            table.set(ascii(bytes, at), { offset: bytes.readUInt32BE(at + 4), size: bytes.readUInt32BE(at + 8) });
        }
        return table;
    }

    it("has a header of an RGB display profile, version 2", () => {
        const profile = srgbProfile();

        expect(profile.readUInt32BE(0)).toBe(profile.length);
        expect(profile.length % 4).toBe(0);
        expect(profile[8]).toBe(2);
        expect(ascii(profile, 12)).toBe("mntr");
        expect(ascii(profile, 16)).toBe("RGB ");
        expect(ascii(profile, 20)).toBe("XYZ ");
        expect(ascii(profile, 36)).toBe("acsp");
        expect(s15(profile, 68)).toBeCloseTo(0.9642, 3);
        expect(s15(profile, 72)).toBeCloseTo(1, 3);
        expect(s15(profile, 76)).toBeCloseTo(0.8249, 3);
    });

    it("has every tag a matrix display profile needs, aligned and inside the profile", () => {
        const profile = srgbProfile();
        const table = tags(profile);

        expect([...table.keys()].sort()).toEqual(["bTRC", "bXYZ", "cprt", "desc", "gTRC", "gXYZ", "rTRC", "rXYZ", "wtpt"]);
        for (const { offset, size } of table.values()) {
            expect(offset % 4).toBe(0);
            expect(offset + size).toBeLessThanOrEqual(profile.length);
        }
        const typeOf = (tag: string) => ascii(profile, table.get(tag)?.offset ?? 0);
        expect(typeOf("desc")).toBe("desc");
        expect(typeOf("cprt")).toBe("text");
        expect(typeOf("wtpt")).toBe("XYZ ");
        expect(typeOf("rTRC")).toBe("curv");
    });

    it("has primaries that add up to the D50 white", () => {
        const profile = srgbProfile();
        const table = tags(profile);
        const xyz = (tag: string) => {
            const offset = table.get(tag)?.offset ?? 0;
            return [s15(profile, offset + 8), s15(profile, offset + 12), s15(profile, offset + 16)];
        };

        const sum = [0, 1, 2].map((axis) => (xyz("rXYZ")[axis] ?? 0) + (xyz("gXYZ")[axis] ?? 0) + (xyz("bXYZ")[axis] ?? 0));

        expect(sum[0]).toBeCloseTo(0.9642, 2);
        expect(sum[1]).toBeCloseTo(1, 2);
        expect(sum[2]).toBeCloseTo(0.8249, 2);
    });

    it("has a rising tone curve from black to white", () => {
        const profile = srgbProfile();
        const curve = tags(profile).get("rTRC")?.offset ?? 0;
        const count = profile.readUInt32BE(curve + 8);
        const values = Array.from({ length: count }, (_, index) => profile.readUInt16BE(curve + 12 + index * 2));

        expect(count).toBeGreaterThan(256);
        expect(values[0]).toBe(0);
        expect(values[count - 1]).toBe(65535);
        expect(values.every((value, index) => index === 0 || value >= (values[index - 1] ?? 0))).toBe(true);
    });

    it("is the same profile every time", () => {
        expect(srgbProfile().equals(srgbProfile())).toBe(true);
    });
});
