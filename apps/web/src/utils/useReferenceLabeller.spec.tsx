import type { IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { queryClient } from "./queryClient";
import { useReferenceLabeller } from "./useReferenceLabel";

/**
 * @file Spec of useReferenceLabeller, the one hook that labels referenced records for a widget.
 * Without types the label override names every record. With the types of a referenceMultiple it
 * names only the records of a type whose entity has a field it reads, the others get their own
 * label.
 */

const CODE_TEMPLATE = "Code {{context(referencedContent:/code)}}";
const ARTICLE = { _hid: "Content__shop__articles.6b0530446ace1f78f83d8620", _label: "Article label", code: "A-1" } as unknown as IValues;
const ORDER = { _hid: "Content__sales__orders.6b0530446ace1f78f83d8621", _label: "Order label", number: "4711" } as unknown as IValues;
const TYPES = ["Content__shop__articles", "Content__sales__orders"];

function wrapper({ children }: { children: ReactNode }) {
    return <Provider store={createStore()}><QueryClientProvider client={queryClient}>{children}</QueryClientProvider></Provider>;
}

afterEach(() => {
    cleanup();
    queryClient.clear();
});

describe("useReferenceLabeller", () => {
    it("names every record by the override without types", () => {
        const { result } = renderHook(() => useReferenceLabeller(CODE_TEMPLATE), { wrapper });
        expect(result.current(ARTICLE)).toBe("Code A-1");
        expect(result.current(undefined)).toBe("");
    });

    it("names only the records of the types the override fits", () => {
        queryClient.setQueryData(["/entities/shop/articles"], { _hid: "Entity.1", name: "articles", fields: { code: { name: "code" } } });
        queryClient.setQueryData(["/entities/sales/orders"], { _hid: "Entity.2", name: "orders", fields: { number: { name: "number" } } });
        const { result } = renderHook(() => useReferenceLabeller(CODE_TEMPLATE, TYPES), { wrapper });
        expect(result.current(ARTICLE)).toBe("Code A-1");
        expect(result.current({ ...ORDER, code: "stray" } as unknown as IValues)).toBe("Order label");
    });
});
