import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IFieldFilter, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import FieldFilterChips from "./FieldFilterChips";

/**
 * @file Spec of the filter schema the filter widget loads. A content type names the bundle
 * already, so its schema loads at once. An Entity hid names the entity, and its bundle is a hid,
 * so the bundle name is looked up in the bundle list. Without the right to read that list the
 * schema loads under the bundle hid, which the api accepts as well.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../../../../app/modal/Modal", () => ({ Modal: () => null }));
// No data context: a literal filter schema is used as it is.
vi.mock("../../../../app/dataContext/useDataContextResolver", () => ({ default: () => ({ resolved: undefined }) }));
vi.mock("../../../../app/dataContext/DataContext", () => ({
    useDataContextSchemaById: () => undefined,
    useDataContextHid: () => undefined,
}));

const ENTITY_HID = "Entity.65f000000000000000000201";
const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const BUNDLE = { _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" };
const OTHER_BUNDLE = { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" };

/** An axios-like 403. Like the default query function, it carries the quiet statuses of its request. */
function forbidden(meta: Record<string, unknown> | undefined): Error {
    return Object.assign(new Error("Forbidden"), { response: { status: 403 }, config: { quietStatuses: meta?.quietStatuses } });
}

type Bundles = "list" | "forbidden" | "pending";

function serve(bundles: Bundles) {
    const requests: Array<{ path: string; meta: Record<string, unknown> | undefined }> = [];
    const queryFn = vi.fn(async ({ queryKey, meta }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        requests.push({ path, meta });
        if (path === `/entities/${ENTITY_HID}`) return { _hid: ENTITY_HID, type: "entity", name: "inquiry", bundle: BUNDLE_HID, fields: {} };
        if (path === "/bundles" || path === `/bundles/${BUNDLE_HID}`) {
            if (bundles === "forbidden") throw forbidden(meta);
            // A list that never answers: whatever waits for it waits forever.
            if (bundles === "pending") return new Promise<never>(() => undefined);
            return path === "/bundles" ? [OTHER_BUNDLE, BUNDLE] : BUNDLE;
        }
        if (path.endsWith("/filter-schema")) return { _hid: "", fields: {} };
        throw new Error(`unexpected request ${path}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

function renderChips(client: QueryClient, filterSchema: string) {
    const field = {
        _hid: "Field__filter.6af425fa65da0f2a50acada1", type: "field", fieldType: "filter", bundle: "", name: "filter",
        label: "Filter", optional: true, filterSchema,
    } as unknown as IFieldFilter;
    const props = { value: null, field, path: ["filter"], onChange: () => undefined } as unknown as IFieldsInputWidgetProps<string | null, IFieldFilter, IFieldWidget<IValues>>;
    render(
        <QueryClientProvider client={client}>
            <Provider>
                <FieldFilterChips {...(props as Parameters<typeof FieldFilterChips>[0])} />
            </Provider>
        </QueryClientProvider>,
    );
}

const schemaRequests = (requests: Array<{ path: string }>) => requests
    .map((request) => request.path)
    .filter((path) => path.endsWith("/filter-schema"));

describe("FieldFilterChips filter schema", () => {
    it("loads the schema of an Entity hid under the name of its bundle", async () => {
        const { client, requests } = serve("list");
        renderChips(client, ENTITY_HID);
        await waitFor(() => expect(schemaRequests(requests)).toEqual(["/content/ordermanagement/inquiry/filter-schema"]));
    });

    it("loads the schema of a content type at once, without waiting for the bundle list", async () => {
        const { client, requests } = serve("pending");
        renderChips(client, "Content__shop__order");
        await waitFor(() => expect(schemaRequests(requests)).toEqual(["/content/shop/order/filter-schema"]));
    });

    it("loads the schema of an Entity hid under the bundle hid when the bundle list is forbidden", async () => {
        const { client, requests } = serve("forbidden");
        renderChips(client, ENTITY_HID);
        await waitFor(() => expect(schemaRequests(requests)).toEqual([`/content/${BUNDLE_HID}/inquiry/filter-schema`]));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        for (const request of requests.filter((entry) => entry.path.startsWith("/bundles"))) {
            expect(request.meta?.quietStatuses).toEqual([403]);
        }
    });
});
