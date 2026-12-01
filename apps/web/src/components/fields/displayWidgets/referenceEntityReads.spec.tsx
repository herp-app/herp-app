import type { AxiosAdapter } from "axios";
import type { IFieldReference, IFieldsDisplayDefaultConfiguration, IValues } from "herp-types";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { queryClient as appQueryClient } from "../../../utils/queryClient";
import SystemLogMessagesInterceptor from "../../systemLogMessages/SystemLogMessagesInterceptor";
import { SystemLogMessagesProvider, useSystemLogMessagesState } from "../../systemLogMessages/SystemLogMessagesContext";
import { DataContextProvider } from "../../../app/dataContext/DataContext";
import FieldReferenceDefault from "./reference/FieldReferenceDefault";
import FieldReferenceContent from "./reference/FieldReferenceContent";
import FieldReferenceBackwardsDefault from "./referenceBackwards/FieldReferenceBackwardsDefault";

/**
 * @file Unit tests of the referenced-entity reads of the reference display widgets: an empty field
 * reads no entity (nor a configured display of it), and a 403 on the entity or its display (a user
 * without any content right on it) is asked once, stays out of the system-log bar and leaves the
 * widget with what it has. The default reference displays read no entity at all: the record brings
 * its own label (`_label`), so a user without a right on the entity sees it too.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const CUSTOMER_TYPE = "Content__shop__customer";
const CUSTOMER_HID = "Content__shop__customer.65f000000000000000000009";
const ENTITY_PATH = "/entities/shop/customer";
/** The display of the customer entity a FieldReferenceContent widget is configured with (a hid, as loaded). */
const CUSTOMER_DISPLAY_HID = "Display.65f00000000000000000000b";
const DISPLAY_PATH = `/displays/${CUSTOMER_DISPLAY_HID}`;

const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

const field = {
    _hid: "Field.65f00000000000000000000a",
    type: "field",
    fieldType: "reference",
    name: "customer",
    label: "Customer",
    reference: { type: CUSTOMER_TYPE },
} as unknown as IFieldReference;
const display = {} as IFieldsDisplayDefaultConfiguration;

describe("reference display widgets: reads of the referenced entity", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requested: string[];
    let client: QueryClient;

    beforeEach(() => {
        requested = [];
        // The user may read the customer record's content route here, but holds no right that
        // opens the customer entity's structure: the entity read is refused.
        const adapter: AxiosAdapter = async (config) => {
            const url = String(config.url).replace(/^.*?(\/(entities|content|displays)\/)/, "$1");
            requested.push(url);
            // The display of the customer entity is read-gated on the customer content as well.
            if (url.startsWith(ENTITY_PATH) || url.startsWith(DISPLAY_PATH)) {
                throw new AxiosError("Forbidden", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                    status: 403, statusText: "Forbidden", data: { message: "Permission denied" }, headers: {}, config,
                });
            }
            if (url.startsWith(`/content/shop/customer/${CUSTOMER_HID}`)) {
                return { data: { _hid: CUSTOMER_HID, title: "ACME" }, status: 200, statusText: "OK", headers: {}, config };
            }
            return { data: {}, status: 200, statusText: "OK", headers: {}, config };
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

    function BarCount() {
        const { messages } = useSystemLogMessagesState();
        return <div data-testid="bar">{messages.length}</div>;
    }

    function renderWidget(widget: ReactNode) {
        return render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <SystemLogMessagesProvider>
                        <SystemLogMessagesInterceptor />
                        <BarCount />
                        <DataContextProvider contextName="root">{widget}</DataContextProvider>
                    </SystemLogMessagesProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    /** Let pending queries (and any retry that would follow at once) run. */
    const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    const entityReads = () => requested.filter((url) => url.startsWith("/entities/"));

    it("FieldReferenceDefault reads no entity for an empty field", async () => {
        renderWidget(<FieldReferenceDefault value="" field={field} display={display} />);
        await settle();
        expect(requested).toEqual([]);
    });

    it("FieldReferenceDefault labels the record by itself and reads no entity", async () => {
        renderWidget(<FieldReferenceDefault value={CUSTOMER_HID} field={field} display={display} />);
        await waitFor(() => expect(screen.getByText("ACME")).toBeDefined());
        await settle();
        expect(entityReads()).toEqual([]);
        expect(screen.getByTestId("bar").textContent).toBe("0");
    });

    it("FieldReferenceBackwardsDefault reads no entity for an empty field", async () => {
        renderWidget(<FieldReferenceBackwardsDefault value="" field={field} display={display} />);
        await settle();
        expect(requested).toEqual([]);
    });

    it("FieldReferenceBackwardsDefault labels the record by itself and reads no entity", async () => {
        renderWidget(<FieldReferenceBackwardsDefault value={CUSTOMER_HID} field={field} display={display} />);
        await waitFor(() => expect(screen.getByText("ACME")).toBeDefined());
        await settle();
        expect(entityReads()).toEqual([]);
        expect(screen.getByTestId("bar").textContent).toBe("0");
    });

    it("FieldReferenceContent reads no entity for an empty field", async () => {
        renderWidget(<FieldReferenceContent value="" field={field} display={display} />);
        await settle();
        expect(entityReads()).toEqual([]);
    });

    it("FieldReferenceContent shows the field as empty instead of loading when the entity read is refused", async () => {
        const { container } = renderWidget(<FieldReferenceContent value={CUSTOMER_HID} field={field} display={display} />);
        await waitFor(() => expect(entityReads()).toEqual([ENTITY_PATH]));
        await settle();
        expect(entityReads()).toEqual([ENTITY_PATH]);
        expect(container.querySelector(".MuiSkeleton-root")).toBeNull();
        expect(screen.getByTestId("bar").textContent).toBe("0");
    });

    /** The widget configured with a display of the referenced entity, as a hid (the shape a loaded display delivers). */
    const contentWidget = {
        _hid: "FieldWidget.65f00000000000000000000c",
        configuration: { display: CUSTOMER_DISPLAY_HID },
    } as unknown as ComponentProps<typeof FieldReferenceContent>["widget"];
    const displayReads = () => requested.filter((url) => url.startsWith("/displays/"));

    it("FieldReferenceContent reads no configured display for an empty field", async () => {
        renderWidget(<FieldReferenceContent value="" field={field} display={display} widget={contentWidget} />);
        await settle();
        expect(displayReads()).toEqual([]);
        expect(screen.getByTestId("bar").textContent).toBe("0");
    });

    it("FieldReferenceContent reads the configured display once and quietly when it is refused", async () => {
        renderWidget(<FieldReferenceContent value={CUSTOMER_HID} field={field} display={display} widget={contentWidget} />);
        await waitFor(() => expect(displayReads()).toEqual([DISPLAY_PATH]));
        await settle();
        expect(displayReads()).toEqual([DISPLAY_PATH]);
        expect(screen.getByTestId("bar").textContent).toBe("0");
    });

    // The populated value carries everything: no own content read and no entity read.
    it("FieldReferenceDefault takes a populated value as it is", async () => {
        const populated: IValues = { _hid: CUSTOMER_HID, title: "Populated" };
        renderWidget(<FieldReferenceDefault value={populated} field={field} display={display} />);
        await settle();
        expect(screen.getByText("Populated")).toBeDefined();
        expect(requested).toEqual([]);
    });
});
