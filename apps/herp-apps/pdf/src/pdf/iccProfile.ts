/**
 * @file The sRGB colour profile a PDF/A output intent carries, built here
 * instead of shipped as a binary file: an ICC version 2 display profile
 * ("mntr", RGB to XYZ) with the sRGB primaries adapted to the D50 white of
 * the profile connection space and the sRGB tone curve as a table of 1024
 * points. Chromium prints in DeviceRGB, and PDF/A allows DeviceRGB only with
 * an RGB output intent, so this profile is what makes its colours valid.
 *
 * The bytes are the same on every call, so the profile is built once.
 */

/** The name the output intent gives the profile, also its description tag. */
export const SRGB_PROFILE_NAME = "sRGB IEC61966-2.1";

/** The D50 white of the profile connection space. */
const D50: [number, number, number] = [0.9642, 1.0, 0.8249];

/** The sRGB primaries, Bradford-adapted to D50 (the columns of the sRGB to XYZ D50 matrix). */
const RED: [number, number, number] = [0.4361, 0.2225, 0.0139];
const GREEN: [number, number, number] = [0.3851, 0.7169, 0.0971];
const BLUE: [number, number, number] = [0.1431, 0.0606, 0.7141];

const CURVE_POINTS = 1024;
const HEADER_SIZE = 128;

let cached: Buffer | undefined;

/** The profile bytes. A copy each time, so no caller can change the cached profile. */
export function srgbProfile(): Buffer {
    cached ??= buildProfile();
    return Buffer.from(cached);
}

/** A signed 15.16 fixed number, the number format of ICC XYZ values. */
function s15Fixed16(value: number): number {
    return Math.round(value * 65536);
}

/** textDescriptionType: an ASCII description, with empty Unicode and ScriptCode parts. */
function descriptionTag(text: string): Buffer {
    // 12 bytes head, the text with its NUL, then Unicode (8 bytes) and ScriptCode (3 + 67 bytes) left empty.
    const tag = Buffer.alloc(12 + text.length + 1 + 8 + 3 + 67);
    tag.write("desc", 0, "ascii");
    tag.writeUInt32BE(text.length + 1, 8);
    tag.write(text, 12, "ascii");
    return tag;
}

/** textType: an ASCII text with its NUL. */
function textTag(text: string): Buffer {
    const tag = Buffer.alloc(8 + text.length + 1);
    tag.write("text", 0, "ascii");
    tag.write(text, 8, "ascii");
    return tag;
}

/** XYZType with one XYZ number. */
function xyzTag([x, y, z]: [number, number, number]): Buffer {
    const tag = Buffer.alloc(20);
    tag.write("XYZ ", 0, "ascii");
    tag.writeInt32BE(s15Fixed16(x), 8);
    tag.writeInt32BE(s15Fixed16(y), 12);
    tag.writeInt32BE(s15Fixed16(z), 16);
    return tag;
}

/** curveType with the sRGB tone curve: linear near black, a 2.4 power above. */
function srgbCurveTag(): Buffer {
    const tag = Buffer.alloc(12 + CURVE_POINTS * 2);
    tag.write("curv", 0, "ascii");
    tag.writeUInt32BE(CURVE_POINTS, 8);
    for (let index = 0; index < CURVE_POINTS; index += 1) {
        const encoded = index / (CURVE_POINTS - 1);
        const linear = encoded <= 0.04045 ? encoded / 12.92 : Math.pow((encoded + 0.055) / 1.055, 2.4);
        tag.writeUInt16BE(Math.round(linear * 65535), 12 + index * 2);
    }
    return tag;
}

/** Rounds up to the next multiple of 4: every tag starts on a 4-byte boundary. */
function align(offset: number): number {
    return Math.ceil(offset / 4) * 4;
}

function buildProfile(): Buffer {
    const curve = srgbCurveTag();
    // The three tone curves are the same, so they share one tag (allowed by ICC, and common).
    const tags: Array<[string, Buffer]> = [
        ["desc", descriptionTag(SRGB_PROFILE_NAME)],
        ["cprt", textTag("No copyright, use freely")],
        ["wtpt", xyzTag(D50)],
        ["rXYZ", xyzTag(RED)],
        ["gXYZ", xyzTag(GREEN)],
        ["bXYZ", xyzTag(BLUE)],
        ["rTRC", curve],
        ["gTRC", curve],
        ["bTRC", curve],
    ];

    const placed = new Map<Buffer, number>();
    const table: Array<{ signature: string; offset: number; size: number }> = [];
    let end = HEADER_SIZE + 4 + tags.length * 12;
    for (const [signature, data] of tags) {
        let offset = placed.get(data);
        if (offset === undefined) {
            offset = align(end);
            placed.set(data, offset);
            end = offset + data.length;
        }
        table.push({ signature, offset, size: data.length });
    }

    const profile = Buffer.alloc(align(end));
    profile.writeUInt32BE(profile.length, 0);
    // Version 2.1.0. PDF/A-1 needs version 2, so the profile also serves a PDF/A-2 or -1 later.
    profile.writeUInt32BE(0x02100000, 8);
    profile.write("mntr", 12, "ascii");
    profile.write("RGB ", 16, "ascii");
    profile.write("XYZ ", 20, "ascii");
    // A fixed creation date keeps the bytes the same on every build.
    [2026, 12, 7, 0, 0, 0].forEach((value, index) => profile.writeUInt16BE(value, 24 + index * 2));
    profile.write("acsp", 36, "ascii");
    profile.writeInt32BE(s15Fixed16(D50[0]), 68);
    profile.writeInt32BE(s15Fixed16(D50[1]), 72);
    profile.writeInt32BE(s15Fixed16(D50[2]), 76);

    profile.writeUInt32BE(table.length, HEADER_SIZE);
    table.forEach(({ signature, offset, size }, index) => {
        const at = HEADER_SIZE + 4 + index * 12;
        profile.write(signature, at, "ascii");
        profile.writeUInt32BE(offset, at + 4);
        profile.writeUInt32BE(size, at + 8);
    });
    for (const [data, offset] of placed) {
        data.copy(profile, offset);
    }
    return profile;
}
