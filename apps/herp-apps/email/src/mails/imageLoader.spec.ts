import { describe, expect, it } from "@jest/globals";
import sharp from "sharp";
import { mailImageLoader } from "./imageLoader.js";

/**
 * @file Specs of the renderer's image loader: the mail types pass through,
 * other pictures (herp's WebP previews) become PNG, anything else is no image.
 */

describe("mailImageLoader", () => {

    it("passes png, jpeg and gif through as they are", async () => {
        const load = mailImageLoader(async () => ({ data: Buffer.from("JPG"), contentType: "image/jpeg; charset=binary" }));

        expect(await load("Asset.1", false)).toEqual({ data: Buffer.from("JPG"), contentType: "image/jpeg" });
    });

    it("turns herp's WebP previews into PNG, so they do not drop out of the mail", async () => {
        const webp = await sharp({ create: { width: 4, height: 2, channels: 3, background: "#0a5" } }).webp().toBuffer();
        const load = mailImageLoader(async () => ({ data: webp, contentType: "image/webp" }));

        const image = await load("Asset.1", true);

        expect(image?.contentType).toBe("image/png");
        expect(await sharp(image!.data).metadata()).toMatchObject({ format: "png", width: 4, height: 2 });
    });

    it("counts what is no image, or cannot be read, as no image", async () => {
        expect(await mailImageLoader(async () => ({ data: Buffer.from("%PDF"), contentType: "application/pdf" }))("A", false)).toBeUndefined();
        expect(await mailImageLoader(async () => ({ data: Buffer.from("broken"), contentType: "image/webp" }))("A", false)).toBeUndefined();
        expect(await mailImageLoader(async () => undefined)("A", false)).toBeUndefined();
    });
});
