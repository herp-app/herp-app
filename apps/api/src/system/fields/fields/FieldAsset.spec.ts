import { describe, expect, it, jest } from "@jest/globals";
import type { IFieldAsset } from "./FieldAsset.js";
import type { IFieldMultiple } from "./FieldMultiple.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

// FieldMultiple builds its items through the field index, which has to be loaded first.
await import("./index.js");
const { default: FieldAsset } = await import("./FieldAsset.js");
const { default: FieldMultiple } = await import("./FieldMultiple.js");
const { default: Resolver } = await import("../../resolver/Resolver.js");

/**
 * @file Unit tests of FieldAsset: a slot names the asset type it accepts — a definition without one
 * is refused where it is built, alone or as the item of a multiple field — and a value is an asset hid.
 * A populated asset is staged in the Resolver cache only for a build that asks for it
 * (`primeResolver`, server code building a record it loaded itself), and only when it is an asset.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const ASSET_TYPE = new HerpId("AssetType").toString();

function attachment(extra: Partial<IFieldAsset> = {}): IFieldAsset {
    return {
        _hid: new HerpId("Field__asset").toString(),
        type: "field",
        bundle: BUNDLE,
        name: "attachment",
        label: "Attachment",
        fieldType: "asset",
        optional: true,
        assetType: ASSET_TYPE as IFieldAsset["assetType"],
        ...extra,
    };
}

function withoutAssetType(): IFieldAsset {
    const { assetType: _omitted, ...definition } = attachment();
    return definition as IFieldAsset;
}

describe("FieldAsset", () => {

    it("refuses a definition without an asset type, naming the setting", () => {
        expect(() => new FieldAsset(withoutAssetType())).toThrow(/"Asset type" is required/);
    });

    it("refuses it as the item of a multiple field too, where it is built", () => {
        const attachments: IFieldMultiple = {
            _hid: new HerpId("Field__multiple").toString(),
            type: "field",
            bundle: BUNDLE,
            name: "attachments",
            label: "Attachments",
            fieldType: "multiple",
            optional: true,
            items: withoutAssetType(),
        };

        expect(() => new FieldMultiple(attachments)).toThrow(/"Asset type" is required/);
    });

    it("keeps its asset type in the definition, also as an item", () => {
        const attachments = new FieldMultiple({
            _hid: new HerpId("Field__multiple").toString(),
            type: "field",
            bundle: BUNDLE,
            name: "attachments",
            label: "Attachments",
            fieldType: "multiple",
            optional: true,
            items: attachment(),
        });

        expect(new FieldAsset(attachment()).getDefinition().assetType).toBe(ASSET_TYPE);
        expect((attachments.getDefinition().items as IFieldAsset).assetType).toBe(ASSET_TYPE);
    });

    it("takes an asset hid as its value", () => {
        const asset = new HerpId("Content__system__assets").toString();

        expect(new FieldAsset(attachment()).validate({ validationMode: ValidationMode.create }, asset)).toBe(asset);
    });

    it("stages a populated asset only for a build that asks for it, and only an asset", () => {
        const primeRaw = jest.spyOn(Resolver, "primeRaw").mockImplementation(() => undefined);
        try {
            const field = new FieldAsset(attachment());
            const asset = new HerpId("Content__system__assets").toString();
            const record = { _hid: asset, filename: "photo.png" };

            // What a request carries (a write, a filter) is never staged.
            expect(field.validate({ validationMode: ValidationMode.create }, record)).toBe(asset);
            expect(field.validate({ validationMode: ValidationMode.saveRead }, record)).toBe(asset);
            expect(primeRaw).not.toHaveBeenCalled();

            // A record of another type is not staged as an asset, even when asked to.
            const order = { _hid: new HerpId("Content__shop__orders").toString(), title: "Order" };
            expect(field.validate({ validationMode: ValidationMode.saveRead, primeResolver: true }, order)).toBe(order._hid);
            expect(primeRaw).not.toHaveBeenCalled();

            expect(field.validate({ validationMode: ValidationMode.saveRead, primeResolver: true }, record)).toBe(asset);
            expect(primeRaw).toHaveBeenCalledTimes(1);
            expect(primeRaw).toHaveBeenCalledWith(asset, record);
        } finally {
            primeRaw.mockRestore();
        }
    });
});
