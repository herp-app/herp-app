import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IFieldReferenceMultiple, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { queryClient as appQueryClient } from "../../../../utils/queryClient";
import { DataContextProvider } from "../../../../app/dataContext/DataContext";
import FieldReferenceMultipleDefault from "./FieldReferenceMultipleDefault";
import FieldReferenceMultipleModal from "./FieldReferenceMultipleModal";
import { ANY_TYPE_SEARCH_LIMIT, ANY_TYPE_SEARCH_PER_TYPE } from "./referenceMultipleTargets";

/**
 * @file Unit tests of the referenceMultiple pickers: a field listing its types offers the records
 * of every one of them (no cap on their number) under the entity labels, a field listing none
 * searches records of any entity through the cross-entity search, and the modal picker drops its
 * type column for such a field. A stored link to a record the editor may not read is read quietly
 * (once, out of the system-log bar) and stays in place as "No access to this record.". A label
 * override (`labelTemplate`) of the widget names the records, and the search of a listed type looks at
 * the direct fields its pills name. An override that names fields of one type only is used for
 * that type: the other types search and name their records by their own label. The entity of a
 * type the editor may not read is read quietly once.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

vi.mock("../../../forms/fieldsLayer/FieldEditedUsersDefault", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("../../../forms/fieldsLayer/FieldFocusingUsers", () => ({
    default: () => null,
}));

vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div data-testid="modal">{children}</div> : null),
}));

/** Five entities: more than the four the picker used to fetch. */
const ENTITIES = [
    { bundle: "shop", name: "customer", label: "Customer" },
    { bundle: "sales", name: "orders", label: "Order" },
    { bundle: "sales", name: "inquiries", label: "Inquiry" },
    { bundle: "crm", name: "contacts", label: "Contact" },
    { bundle: "crm", name: "suppliers", label: "Supplier" },
];
const typeOf = (entity: { bundle: string; name: string }) => `Content__${entity.bundle}__${entity.name}`;
const recordHid = (index: number) => `${typeOf(ENTITIES[index])}.65f00000000000000000000${index}`;
const recordOf = (index: number): IValues => ({ _hid: recordHid(index), title: `${ENTITIES[index].label} record` });
/** A record of an entity the editor holds no right on: its read answers 403. */
const FORBIDDEN_HID = `${typeOf(ENTITIES[4])}.65f0000000000000000000ff`;

const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

type Props = IFieldsInputWidgetProps<string, IFieldReferenceMultiple, IFieldWidget<IValues>>;

function fieldWith(references?: IFieldReferenceMultiple["references"]): IFieldReferenceMultiple {
    return {
        _hid: "Field__referenceMultiple.65f000000000000000000010",
        type: "field",
        fieldType: "referenceMultiple",
        name: "link",
        label: "Link",
        optional: true,
        ...(references ? { references } : {}),
    } as unknown as IFieldReferenceMultiple;
}

interface Request {
    method: string;
    url: string;
    body?: unknown;
    quietStatuses?: unknown;
}

describe("referenceMultiple pickers", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requests: Request[];
    let client: QueryClient;
    /** The fields an entity answers with, by entity name (none: the entity answers without fields). */
    let entityFields: Record<string, Record<string, unknown>>;
    /** More values of the listed record of an entity, by entity index. */
    let extraValues: Record<number, Record<string, unknown>>;
    /** The entities whose read answers 403, by entity name. */
    let forbiddenEntities: string[];

    beforeEach(() => {
        requests = [];
        entityFields = {};
        extraValues = {};
        forbiddenEntities = [];
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const url = String(config.url).replace(/^.*?(\/(entities|content)\/)/, "$1");
            const method = (config.method ?? "get").toLowerCase();
            const body: unknown = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
            const quietStatuses = (config as InternalAxiosRequestConfig & { quietStatuses?: unknown }).quietStatuses;
            requests.push({ method, url: decodeURIComponent(url), body, quietStatuses });
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            const forbiddenEntity = forbiddenEntities.some((name) => url.startsWith("/entities/") && url.endsWith(`/${name}`));
            if (url.endsWith(`/${FORBIDDEN_HID}`) || forbiddenEntity) {
                throw new AxiosError("Forbidden", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                    status: 403, statusText: "Forbidden", data: { message: "Permission denied" }, headers: {}, config,
                });
            }
            if (method === "post" && url === "/content/search") {
                // Two entities answer the search; neither is named in the request.
                return ok({ hits: [{ _hid: recordHid(1), _type: "sales__orders" }, { _hid: recordHid(3), _type: "crm__contacts" }], total: 2, page: 1 });
            }
            for (const [index, entity] of ENTITIES.entries()) {
                if (url === `/entities/${entity.bundle}/${entity.name}`) {
                    return ok({ _hid: `Entity.${index}`, name: entity.name, label: entity.label, ...(entityFields[entity.name] ? { fields: entityFields[entity.name] } : {}) });
                }
                if (url === `/content/${entity.bundle}/${entity.name}/${recordHid(index)}`) {
                    return ok(recordOf(index));
                }
                if (url.startsWith(`/content/${entity.bundle}/${entity.name}`)) {
                    return ok({ data: [{ ...recordOf(index), ...extraValues[index] }], length: 1 });
                }
            }
            return ok({});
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

    function propsFor(field: IFieldReferenceMultiple, onChange = vi.fn()): Props {
        return {
            _hid: String(field._hid),
            id: String(field._hid),
            field,
            value: "",
            initialValue: "",
            path: ["link"],
            schemaPath: ["link"],
            onChange,
            onBlur: () => undefined,
            onFocus: () => undefined,
            widget: undefined,
            formConfiguration: { mode: "edit" } as IFormState["formConfiguration"],
            touched: false,
            changed: false,
            excluded: false,
            edits: [],
            focus: [],
            error: null,
            errorShow: false,
        } as unknown as Props;
    }

    function renderInApp(node: ReactNode) {
        return render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root">{node}</DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    const listRequests = () => requests.filter((request) => request.method === "get" && /^\/content\/[^/]+\/[^/]+$/.test(request.url.split("?")[0]));
    const searchRequests = () => requests.filter((request) => request.method === "post");
    const openPicker = (input: HTMLElement) => fireEvent.keyDown(input, { key: "ArrowDown" });

    it("lists the records of every referenced type, under the entity labels", async () => {
        const field = fieldWith(ENTITIES.map((entity) => ({ type: typeOf(entity) })));
        const { container } = renderInApp(<FieldReferenceMultipleDefault {...propsFor(field)} />);
        // Nothing is listed before the picker opens.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(listRequests()).toEqual([]);

        openPicker(container.querySelector("input") as HTMLInputElement);
        const listbox = await screen.findByRole("listbox");
        await waitFor(() => expect(within(listbox).getByText("Supplier record")).toBeDefined());
        for (const entity of ENTITIES) {
            expect(within(listbox).getByText(`${entity.label} record`)).toBeDefined();
            // The group header is the entity's label, not the raw type.
            await waitFor(() => expect(within(listbox).getByText(entity.label)).toBeDefined());
            expect(within(listbox).queryByText(typeOf(entity))).toBeNull();
        }
        expect(listRequests().map((request) => request.url).sort()).toEqual(
            ENTITIES.map((entity) => `/content/${entity.bundle}/${entity.name}`).sort(),
        );
        expect(searchRequests()).toEqual([]);
    });

    it("searches records of any entity when the field names none", async () => {
        const onChange = vi.fn();
        const { container } = renderInApp(<FieldReferenceMultipleDefault {...propsFor(fieldWith(), onChange)} />);
        const input = container.querySelector("input") as HTMLInputElement;
        openPicker(input);
        // Without a term there is nothing to list yet.
        expect(await screen.findByText("Type to search records…")).toBeDefined();
        fireEvent.change(input, { target: { value: "acme" } });

        await waitFor(() => expect(searchRequests()).toHaveLength(1), { timeout: 2000 });
        // No type list: every search-enabled entity, a share per entity.
        expect(searchRequests()[0]).toEqual({
            method: "post",
            url: "/content/search",
            body: { q: "acme", limit: ANY_TYPE_SEARCH_LIMIT, perType: ANY_TYPE_SEARCH_PER_TYPE },
        });
        expect(listRequests()).toEqual([]);

        const listbox = await screen.findByRole("listbox");
        // Hits are shown although their label does not contain the term (the search matched elsewhere).
        await waitFor(() => expect(within(listbox).getByText("Order record")).toBeDefined());
        expect(within(listbox).getByText("Contact record")).toBeDefined();
        await waitFor(() => expect(within(listbox).getByText("Order")).toBeDefined());
        expect(within(listbox).getByText("Contact")).toBeDefined();

        fireEvent.click(within(listbox).getByText("Contact record"));
        expect(onChange).toHaveBeenCalledWith(recordHid(3));
    });

    it("shows a stored value with its entity label", async () => {
        const field = fieldWith();
        const props = { ...propsFor(field), value: recordHid(0), initialValue: recordHid(0) };
        const { container } = renderInApp(<FieldReferenceMultipleDefault {...props} />);
        const input = container.querySelector("input") as HTMLInputElement;
        await waitFor(() => expect(input.value).toBe("Customer record"));
        await waitFor(() => expect(screen.getByText("Customer")).toBeDefined());
        expect(searchRequests()).toEqual([]);
    });

    const forbiddenReads = () => requests.filter((request) => request.url.endsWith(`/${FORBIDDEN_HID}`));

    it("keeps a stored link to a record the editor may not read in place, read quietly once", async () => {
        const props = { ...propsFor(fieldWith()), value: FORBIDDEN_HID, initialValue: FORBIDDEN_HID };
        const { container } = renderInApp(<FieldReferenceMultipleDefault {...props} />);
        const input = container.querySelector("input") as HTMLInputElement;
        // Not an empty input (an unset row inviting overwrite): the link says what it is.
        await waitFor(() => expect(input.value).toBe("No access to this record."));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(forbiddenReads()).toHaveLength(1);
        expect(forbiddenReads()[0].quietStatuses).toEqual([403]);
    });

    it("modal: shows a stored link to a record the editor may not read as such, read quietly once", async () => {
        const props = { ...propsFor(fieldWith()), value: FORBIDDEN_HID, initialValue: FORBIDDEN_HID };
        renderInApp(<FieldReferenceMultipleModal {...props} />);
        expect(await screen.findByText("No access to this record.")).toBeDefined();
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(forbiddenReads()).toHaveLength(1);
        expect(forbiddenReads()[0].quietStatuses).toEqual([403]);
    });

    it("modal: lists the referenced types by entity label", async () => {
        const field = fieldWith(ENTITIES.map((entity) => ({ type: typeOf(entity) })));
        renderInApp(<FieldReferenceMultipleModal {...propsFor(field)} />);
        fireEvent.click(screen.getByRole("button", { name: "Pick…" }));
        const modal = await screen.findByTestId("modal");
        for (const entity of ENTITIES) {
            await waitFor(() => expect(within(modal).getByText(entity.label)).toBeDefined());
        }
        // The first type's records are listed.
        await waitFor(() => expect(within(modal).getByText("Customer record")).toBeDefined());
    });

    const TEMPLATE = "#{{context(referencedContent:/code;defaultValue:-)}} {{context(referencedContent:/title)}}";
    const withTemplate = (props: Props): Props => ({
        ...props,
        widget: { _hid: "FieldWidget.65f000000000000000000020", configuration: { labelTemplate: TEMPLATE } } as unknown as IFieldWidget<IValues>,
    });

    it("names the records by the label override and searches the fields its pills name", async () => {
        const field = fieldWith([{ type: typeOf(ENTITIES[0]) }]);
        const { container } = renderInApp(<FieldReferenceMultipleDefault {...withTemplate(propsFor(field))} />);
        const input = container.querySelector("input") as HTMLInputElement;
        openPicker(input);
        const listbox = await screen.findByRole("listbox");
        await waitFor(() => expect(within(listbox).getByText("#- Customer record")).toBeDefined());

        fireEvent.change(input, { target: { value: "cus" } });
        await waitFor(() => expect(listRequests().some((request) => request.url.includes("filter="))).toBe(true), { timeout: 2000 });
        const searched = listRequests().find((request) => request.url.includes("filter="))?.url ?? "";
        const filter = JSON.parse(searched.split("filter=")[1]) as { fields: unknown };
        expect(filter.fields).toEqual({ $or: [
            { code: { $regex: "cus", $options: "i" } },
            { title: { $regex: "cus", $options: "i" } },
        ] });
    });

    it("modal: names the stored record by the label override", async () => {
        const props = withTemplate({ ...propsFor(fieldWith()), value: recordHid(0), initialValue: recordHid(0) });
        renderInApp(<FieldReferenceMultipleModal {...props} />);
        expect(await screen.findByText("#- Customer record")).toBeDefined();
    });

    it("modal: searches records of any entity without a type column when the field names none", async () => {
        const onChange = vi.fn();
        renderInApp(<FieldReferenceMultipleModal {...propsFor(fieldWith(), onChange)} />);
        fireEvent.click(screen.getByRole("button", { name: "Pick…" }));
        const modal = await screen.findByTestId("modal");
        expect(within(modal).getByText("Type to search records…")).toBeDefined();
        fireEvent.change(within(modal).getByPlaceholderText("Search records…"), { target: { value: "acme" } });

        await waitFor(() => expect(within(modal).getByText("Order record")).toBeDefined(), { timeout: 2000 });
        expect(searchRequests()[0]?.body).toEqual({ q: "acme", limit: ANY_TYPE_SEARCH_LIMIT, perType: ANY_TYPE_SEARCH_PER_TYPE });
        await waitFor(() => expect(within(modal).getByText("Contact")).toBeDefined());
        expect(listRequests()).toEqual([]);
    });

    /** A field of an entity schema, as the api answers it. */
    const schemaField = (name: string) => ({ _hid: `Field__string.${name}`, type: "field", name, label: name, fieldType: "string" });
    /** The search filter the list request of `entity` sent last. */
    const searchedFilter = (entity: { bundle: string; name: string }): unknown => {
        const searched = listRequests().filter((request) => request.url.startsWith(`/content/${entity.bundle}/${entity.name}?`) && request.url.includes("filter="));
        const url = searched[searched.length - 1]?.url;
        return url ? (JSON.parse(url.split("filter=")[1].split("&")[0]) as { fields: unknown }).fields : undefined;
    };

    it("uses a label override with fields of one type only for that type", async () => {
        const [customer, order] = [ENTITIES[0], ENTITIES[1]];
        entityFields = {
            [customer.name]: { code: schemaField("code"), title: schemaField("title") },
            [order.name]: { title: schemaField("title") },
        };
        extraValues = { 0: { code: "C-1" } };
        const field = fieldWith([{ type: typeOf(customer) }, { type: typeOf(order) }]);
        const props: Props = {
            ...propsFor(field),
            widget: { _hid: "FieldWidget.65f000000000000000000021", configuration: { labelTemplate: "{{context(referencedContent:/code;defaultValue:Could not resolve referencedContent:/code )}}" } } as unknown as IFieldWidget<IValues>,
        };
        const { container } = renderInApp(<FieldReferenceMultipleDefault {...props} />);
        const input = container.querySelector("input") as HTMLInputElement;
        openPicker(input);
        const listbox = await screen.findByRole("listbox");
        await waitFor(() => expect(within(listbox).getByText("C-1")).toBeDefined());
        // The order has no code: it is named by its own label, never by the placeholder.
        await waitFor(() => expect(within(listbox).getByText("Order record")).toBeDefined());
        expect(within(listbox).queryByText(/Could not resolve/)).toBeNull();

        fireEvent.change(input, { target: { value: "red" } });
        await waitFor(() => expect(searchedFilter(order)).toBeDefined(), { timeout: 2000 });
        await waitFor(() => expect(searchedFilter(customer)).toBeDefined());
        expect(searchedFilter(customer)).toEqual({ $or: [{ code: { $regex: "red", $options: "i" } }] });
        expect(searchedFilter(order)).toEqual({ $or: [{ title: { $regex: "red", $options: "i" } }] });
    });

    it("reads the entity of a type the editor may not read quietly and once, also after a remount", async () => {
        const supplier = ENTITIES[4];
        forbiddenEntities = [supplier.name];
        const entityReads = () => requests.filter((request) => request.url === `/entities/${supplier.bundle}/${supplier.name}`);
        const field = fieldWith([{ type: typeOf(supplier) }]);
        const first = renderInApp(<FieldReferenceMultipleDefault {...propsFor(field)} />);
        openPicker(first.container.querySelector("input") as HTMLInputElement);
        await waitFor(() => expect(entityReads()).toHaveLength(1));
        // react-query's first retry would come after a second.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1300)); });
        expect(entityReads()).toHaveLength(1);
        expect(entityReads()[0].quietStatuses).toEqual([403]);
        first.unmount();

        const second = renderInApp(<FieldReferenceMultipleDefault {...propsFor(field)} />);
        openPicker(second.container.querySelector("input") as HTMLInputElement);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(entityReads()).toHaveLength(1);
    });
});
