import { describe, expect, it } from "vitest";
import type { IField } from "herp-types";
import { ownerFieldFor } from "./apiKeyOwner";
import { getEntityFormOverrides } from "../entityFormOverrides";

/**
 * @file The owner field of the api key form: locked like everywhere, except on a new key for a
 * viewer who may issue keys for other users (an administrator). Only the api key entity gets it.
 */
const createdBy = { _hid: "Field__reference.6075957b7867c07d94d7c841", type: "field", fieldType: "reference", bundle: "", name: "createdBy", label: "Created by", options: { disabled: true } } as unknown as IField;

describe("ownerFieldFor", () => {
    it("unlocks the owner of a new key for a viewer who may issue keys for others", () => {
        expect(ownerFieldFor(createdBy, { isNew: true, issueForOthers: true }).options).toEqual({ disabled: false });
    });

    it("keeps it locked on a saved key and for everybody else", () => {
        expect(ownerFieldFor(createdBy, { isNew: false, issueForOthers: true })).toBe(createdBy);
        expect(ownerFieldFor(createdBy, { isNew: true, issueForOthers: false })).toBe(createdBy);
    });
});

describe("the api key form override", () => {
    it("replaces the owner field of the api key entity only", () => {
        const overrides = getEntityFormOverrides("Entity.660d1a3ee2fea024cf17f468");
        expect(overrides?.componentByPath?.some(([pattern]) => pattern.test("createdBy"))).toBe(true);
        expect(overrides?.componentByPath?.some(([pattern]) => pattern.test("label"))).toBe(false);
    });
});
