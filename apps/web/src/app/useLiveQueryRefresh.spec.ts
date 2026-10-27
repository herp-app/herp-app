import { describe, expect, it } from "vitest";
import { contentQueryKeyOf } from "./useLiveQueryRefresh";

/**
 * @file Unit tests of the live refresh's record key: a content event's hid maps to the key prefix
 * `useContentById` caches the record under; anything else maps to nothing.
 */

describe("contentQueryKeyOf", () => {
    it("is the record's query key from the hid the event names", () => {
        expect(contentQueryKeyOf("Content__masterdata__productVariant.6ad1f91a263e2425334ab833"))
            .toEqual(["/content/masterdata/productVariant/Content__masterdata__productVariant.6ad1f91a263e2425334ab833"]);
    });

    it("is nothing without a content hid", () => {
        expect(contentQueryKeyOf(undefined)).toBeUndefined();
        expect(contentQueryKeyOf("")).toBeUndefined();
        expect(contentQueryKeyOf("Workflow.6ad1f91a263e2425334ab833")).toBeUndefined();
    });
});
