import { describe, expect, it } from "@jest/globals";
import type { IFieldAsset } from "./FieldAsset.js";
import type { IFieldMultiple } from "./FieldMultiple.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

// FieldMultiple builds its items through the field index, which has to be loaded first.
await import("./index.js");
const { default: FieldAsset } = await import("./FieldAsset.js");
const { default: FieldMultiple } = await import("./FieldMultiple.js");

/**
 * @file Unit tests of FieldAsset: a slot names the asset type it accepts — a definition without one
 * is refused where it is built, alone or as the item of a multiple field — and a value is an asset hid.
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
});
