import type { AxiosAdapter } from "axios";
import type { IFieldMultiple, IFieldReferenceMultiple, IFieldsDisplayDefaultConfiguration, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { queryClient as appQueryClient } from "../../../../utils/queryClient";
import { DataContextProvider } from "../../../../app/dataContext/DataContext";
import FieldDisplay from "../../FieldDisplay";
import { getDisplayWidgetById } from "../index";
import FieldReferenceMultipleDefault from "./FieldReferenceMultipleDefault";

/**
 * @file Unit tests of the referenceMultiple display widget: each linked record is labelled by the
 * label the api resolved from its own entity (`_label`), or by the widget's label override, behind
 * a chip with that entity's label, opens on click, a
 * multiple of it renders every item through it, and a missing content record says so in place. A
 * config record is read only where its route is known, and shown by its hid when it is not found or
 * its type has no route.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const navigation = vi.hoisted(() => ({ goToContent: vi.fn() }));
vi.mock("../../../../app/tabs/useTabNavigate", () => ({
    default: () => ({ goToContent: navigation.goToContent }),
}));

const CUSTOMER_HID = "Content__shop__customer.65f000000000000000000001";
const ORDER_HID = "Content__sales__orders.65f000000000000000000002";
const MISSING_HID = "Content__sales__orders.65f000000000000000000003";
/** A config record of a type with a known route (`/entities`) that no longer exists. */
const MISSING_ENTITY_HID = "Entity.65f000000000000000000004";
/** A config record of a type that has no REST path (getRestPath). */
const VOCABULARY_HID = "Vocabulary.65f000000000000000000005";

const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

/** A link field naming no entity: any content record. */
const linkField = {
    _hid: "Field__referenceMultiple.65f000000000000000000010",
    type: "field",
    fieldType: "referenceMultiple",
    name: "link",
    label: "Link",
} as unknown as IFieldReferenceMultiple;

const linksField = {
    _hid: "Field__multiple.65f000000000000000000011",
    type: "field",
    fieldType: "multiple",
    name: "links",
    label: "Links",
    items: linkField,
} as unknown as IFieldMultiple;

const display = {} as IFieldsDisplayDefaultConfiguration;

describe("FieldReferenceMultipleDefault (display)", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requested: string[];
    let client: QueryClient;

    beforeEach(() => {
        requested = [];
        navigation.goToContent.mockReset();
        const adapter: AxiosAdapter = async (config) => {
            const url = String(config.url).replace(/^.*?(\/(entities|content)\/)/, "$1");
            requested.push(url);
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            if (url === "/entities/shop/customer") {
                return ok({ _hid: "Entity.1", name: "customer", label: "Customer", defaultReferenceLabel: "{{context(referencedContent:/name)}}" });
            }
            if (url === "/entities/sales/orders") {
                return ok({ _hid: "Entity.2", name: "orders", label: "Order", defaultReferenceLabel: "Order {{context(referencedContent:/number)}}" });
            }
            // The api labels each record by its entity's reference label (`_label`) — neither by `title`.
            if (url === `/content/shop/customer/${CUSTOMER_HID}`) {
                return ok({ _hid: CUSTOMER_HID, _label: "ACME", name: "ACME", title: "Customer title" });
            }
            if (url === `/content/sales/orders/${ORDER_HID}`) {
                return ok({ _hid: ORDER_HID, _label: "Order 4711", number: "4711", title: "Order title" });
            }
            throw new AxiosError("Not Found", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status: 404, statusText: "Not Found", data: { message: "Not found" }, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
        client = new QueryClient({
            logger: silentLogger,
            defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn } },
        });
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderInApp(node: ReactNode) {
        return render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root">{node}</DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    it("is the component of the API's referenceMultiple display widget type", () => {
        expect(getDisplayWidgetById("FieldWidgetType.6283b01a50894e1fd60293c2")).toBe(FieldReferenceMultipleDefault);
    });

    it("labels the record by the label the api resolved, behind the entity label", async () => {
        renderInApp(<FieldReferenceMultipleDefault value={CUSTOMER_HID} field={linkField} display={display} />);
        await waitFor(() => expect(screen.getByText("ACME")).toBeDefined());
        expect(screen.getByText("Customer")).toBeDefined();
        expect(screen.queryByText("Customer title")).toBeNull();
    });

    it("labels the record by the label override of the widget", async () => {
        const widget = { configuration: { labelTemplate: "No. {{context(referencedContent:/number)}}" } } as unknown as IFieldWidget<IValues>;
        renderInApp(<FieldReferenceMultipleDefault value={ORDER_HID} field={linkField} display={display} widget={widget} />);
        await waitFor(() => expect(screen.getByText("No. 4711")).toBeDefined());
        expect(screen.queryByText("Order 4711")).toBeNull();
    });

    it("opens the record on click", async () => {
        renderInApp(<FieldReferenceMultipleDefault value={CUSTOMER_HID} field={linkField} display={display} />);
        const link = await screen.findByRole("button", { name: "ACME" });
        fireEvent.click(link);
        expect(navigation.goToContent).toHaveBeenCalledWith(CUSTOMER_HID);
    });

    it("renders every item of a multiple through it, each with its own entity", async () => {
        renderInApp(<FieldDisplay value={[CUSTOMER_HID, ORDER_HID]} field={linksField} display={display} />);
        await waitFor(() => expect(screen.getByText("Order 4711")).toBeDefined());
        expect(screen.getByText("ACME")).toBeDefined();
        expect(screen.getByText("Customer")).toBeDefined();
        expect(screen.getByText("Order")).toBeDefined();
    });

    it("says in place that a linked record no longer exists", async () => {
        renderInApp(<FieldReferenceMultipleDefault value={MISSING_HID} field={linkField} display={display} />);
        await waitFor(() => expect(screen.getByText("The referenced record no longer exists.")).toBeDefined());
        // Asked once: a missing record is not retried.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested.filter((url) => url.startsWith("/content/"))).toEqual([`/content/sales/orders/${MISSING_HID}`]);
    });

    it("shows a config record of a type without a known route (a vocabulary) by its hid, without a read", async () => {
        renderInApp(<FieldReferenceMultipleDefault value={VOCABULARY_HID} field={linkField} display={display} />);
        expect(await screen.findByText(VOCABULARY_HID)).toBeDefined();
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested).toEqual([]);
        expect(screen.queryByText("The referenced record no longer exists.")).toBeNull();
    });

    it("shows a missing config record by its hid, not as a missing record", async () => {
        renderInApp(<FieldReferenceMultipleDefault value={MISSING_ENTITY_HID} field={linkField} display={display} />);
        await waitFor(() => expect(requested).toContain(`/entities/${MISSING_ENTITY_HID}`));
        expect(await screen.findByText(MISSING_ENTITY_HID)).toBeDefined();
        expect(screen.queryByText("The referenced record no longer exists.")).toBeNull();
    });

    it("reads nothing for an empty value", async () => {
        renderInApp(<FieldReferenceMultipleDefault value="" field={linkField} display={display} />);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested).toEqual([]);
    });
});
