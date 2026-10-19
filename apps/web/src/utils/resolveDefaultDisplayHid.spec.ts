import type { QueryFunctionContext } from "@tanstack/react-query";
import { describe, it, expect, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { contentEntityRef, fetchContentEntity, resolveDefaultDisplayHid } from "./resolveDefaultDisplayHid";

/**
 * @file Unit tests of the content-hid parsing and default-display resolution, incl. entity names
 * containing `__` and entities without a default display.
 */

const ENTITY_HID = "Entity.65f000000000000000000001";
const DISPLAY_HID = "Display.65f000000000000000000002";
const FIRST_DISPLAY_HID = "Display.65f000000000000000000003";

function clientAnswering(answer: (key: readonly unknown[]) => unknown) {
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        const result = answer(queryKey);
        if (result instanceof Error) throw result;
        return result;
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, queryFn };
}

describe("contentEntityRef", () => {
    it("splits a content hid into bundle and entity name", () => {
        expect(contentEntityRef("Content__shop__order.65f000000000000000000009")).toEqual({ bundle: "shop", entityName: "order" });
    });

    it("keeps double underscores inside the entity name", () => {
        expect(contentEntityRef("Content__shop__order__line.65f000000000000000000009")).toEqual({ bundle: "shop", entityName: "order__line" });
    });

    it("refuses anything that is not a content hid", () => {
        expect(contentEntityRef("User.65f000000000000000000009")).toBeUndefined();
        expect(contentEntityRef("Content__shop.65f000000000000000000009")).toBeUndefined();
        expect(contentEntityRef("")).toBeUndefined();
    });
});

describe("fetchContentEntity", () => {
    it("loads the entity of a content hid from its entity endpoint", async () => {
        const { client, queryFn } = clientAnswering(() => ({ _hid: ENTITY_HID }));
        await expect(fetchContentEntity("Content__shop__order.65f000000000000000000009", client)).resolves.toEqual({ _hid: ENTITY_HID });
        expect(queryFn.mock.calls[0][0].queryKey).toEqual(["/entities/shop/order"]);
    });

    it("resolves undefined for a non-content hid or a failed load", async () => {
        const { client, queryFn } = clientAnswering(() => new Error("404"));
        await expect(fetchContentEntity("User.65f000000000000000000009", client)).resolves.toBeUndefined();
        expect(queryFn).not.toHaveBeenCalled();
        await expect(fetchContentEntity("Content__shop__order.65f000000000000000000009", client)).resolves.toBeUndefined();
    });
});

describe("resolveDefaultDisplayHid", () => {
    it("prefers the entity's explicit default display without a lookup", async () => {
        const { client, queryFn } = clientAnswering(() => []);
        await expect(resolveDefaultDisplayHid({ _hid: ENTITY_HID, defaultDisplay: DISPLAY_HID }, client)).resolves.toBe(DISPLAY_HID);
        expect(queryFn).not.toHaveBeenCalled();
    });

    it("reads the hid of a populated default display", async () => {
        const { client } = clientAnswering(() => []);
        const entity = { _hid: ENTITY_HID, defaultDisplay: { _hid: DISPLAY_HID } } as unknown as Parameters<typeof resolveDefaultDisplayHid>[0];
        await expect(resolveDefaultDisplayHid(entity, client)).resolves.toBe(DISPLAY_HID);
    });

    it("falls back to the first display registered for the entity (array or list response)", async () => {
        const plain = clientAnswering(() => [{ _hid: FIRST_DISPLAY_HID }, { _hid: DISPLAY_HID }]);
        await expect(resolveDefaultDisplayHid({ _hid: ENTITY_HID }, plain.client)).resolves.toBe(FIRST_DISPLAY_HID);
        const filter = JSON.stringify({ fields: { entity: { $eq: ENTITY_HID } } });
        expect(plain.queryFn.mock.calls[0][0].queryKey).toEqual(["/displays", `filter=${filter}`]);

        const listed = clientAnswering(() => ({ data: [{ _hid: FIRST_DISPLAY_HID }], length: 1 }));
        await expect(resolveDefaultDisplayHid({ _hid: ENTITY_HID }, listed.client)).resolves.toBe(FIRST_DISPLAY_HID);
    });

    it("resolves undefined when there is no entity, no display or the lookup fails", async () => {
        const empty = clientAnswering(() => ({ data: [], length: 0 }));
        await expect(resolveDefaultDisplayHid(undefined, empty.client)).resolves.toBeUndefined();
        await expect(resolveDefaultDisplayHid({ _hid: ENTITY_HID }, empty.client)).resolves.toBeUndefined();

        const failing = clientAnswering(() => new Error("500"));
        await expect(resolveDefaultDisplayHid({ _hid: ENTITY_HID }, failing.client)).resolves.toBeUndefined();
    });
});
