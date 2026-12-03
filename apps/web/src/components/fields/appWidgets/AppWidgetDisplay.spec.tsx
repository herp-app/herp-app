import type { IField, IFieldsDisplayWidgetProps } from "herp-types";
import { vi } from "vitest";
import { render, screen } from "../../../../test/util/test-utils";
import { AppWidgetDisplay, getAppDisplayWidget } from "./AppWidgetDisplay";
import type { LoadedAppWidget } from "./loadAppWidgetModule";
import { useAppWidgetType } from "./useAppWidgetType";

/**
 * @file Specs of AppWidgetDisplay: the loaded app display with the host's label, and the default
 * display with a notice when the type is unknown or its app unavailable. For a list the default
 * is the list default of its items' type, as the list shows without a configured widget.
 */

vi.mock("./useAppWidgetType", () => ({ useAppWidgetType: vi.fn() }));
vi.mock("../displayWidgets/resolveDefaultDisplayWidget", () => {
    const ListDefault = (props: { value: unknown }) => <span data-testid="list-default-display">{String(props.value ?? "")}</span>;
    return {
        resolveDefaultDisplayWidget: () => (props: { value: unknown }) => <span data-testid="default-display">{String(props.value ?? "")}</span>,
        // Stands for the items default of a list: every list gets it, any other field keeps its widget.
        refineListDisplayWidget: (component: unknown, field: IField) => (field.fieldType === "multiple" ? ListDefault : component),
    };
});

type Props = IFieldsDisplayWidgetProps<unknown>;
type Loader = <P>(url: string, exportName?: string) => Promise<LoadedAppWidget<P>>;

const HID = "FieldWidgetType.aa0000000000000000000020";
const URL = "/apps/pricing-herp-app/ui/widgets/price.js";
const useAppWidgetTypeMock = vi.mocked(useAppWidgetType);

const field: IField = { _hid: "Field__string.aa0000000000000000000001", type: "field", fieldType: "string", bundle: "b", name: "price", label: "Price" };
const props: Props = { field, value: "42", display: {} } as unknown as Props;

const LoadedDisplay = (p: Props) => <em data-testid="loaded-display">{String(p.value)}</em>;
const loaderOf = (component: unknown): Loader => vi.fn(async () => ({ Component: component as LoadedAppWidget<unknown>["Component"], hasDataInput: false, rendersDocument: false })) as unknown as Loader;

function typeRecord(available: boolean | undefined) {
    useAppWidgetTypeMock.mockReturnValue({
        loading: false,
        record: {
            _hid: HID, type: "fieldWidgetType", bundle: "b", name: "priceDisplay", label: "Price", widgetType: "display", forFieldsOf: "Field__string",
            source: available === undefined ? undefined : { app: "App.aa0000000000000000000001", entry: "widgets/price.js", url: URL, export: "priceDisplay", available },
        },
    });
}

describe("<AppWidgetDisplay>", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    it("labels the loaded display like a core display widget, unless the instance disables the label", async () => {
        typeRecord(true);
        const loader = loaderOf(LoadedDisplay);
        const { unmount } = render(<AppWidgetDisplay hid={HID} loader={loader} {...props} />);
        await screen.findByTestId("loaded-display");
        expect(screen.getByText("Price")).toBeTruthy();
        unmount();

        const unlabeled = { ...props, widget: { _hid: "FieldWidget.aa0000000000000000000003", configuration: { displayLabel: "disable" } } } as unknown as Props;
        render(<AppWidgetDisplay hid={HID} loader={loader} {...unlabeled} />);
        await screen.findByTestId("loaded-display");
        expect(screen.queryByText("Price")).toBeNull();
    });

    it("renders the loaded display component with the value", async () => {
        typeRecord(true);
        const loader = loaderOf(LoadedDisplay);
        render(<AppWidgetDisplay hid={HID} loader={loader} {...props} />);
        expect((await screen.findByTestId("loaded-display")).textContent).toBe("42");
        expect(loader).toHaveBeenCalledWith(URL, "priceDisplay");
    });

    it("shows the default display with a notice when the app is unavailable", () => {
        typeRecord(false);
        render(<AppWidgetDisplay hid={HID} loader={loaderOf(LoadedDisplay)} {...props} />);
        expect(screen.getByTestId("app-widget-notice-unavailable")).toBeTruthy();
        expect(screen.getByTestId("default-display").textContent).toBe("42");
    });

    it("shows the default display with a notice when the registry does not know the type", () => {
        useAppWidgetTypeMock.mockReturnValue({ loading: false, record: undefined });
        render(<AppWidgetDisplay hid={HID} loader={loaderOf(LoadedDisplay)} {...props} />);
        expect(screen.getByTestId("app-widget-notice-unknown")).toBeTruthy();
        expect(screen.getByTestId("default-display").textContent).toBe("42");
    });

    it.each([
        ["the registry does not know the type", () => useAppWidgetTypeMock.mockReturnValue({ loading: false, record: undefined })],
        ["the app is unavailable", () => typeRecord(false)],
        ["the type has no source", () => typeRecord(undefined)],
    ])("shows a list with the list default of its items when %s", (_case, arrange) => {
        arrange();
        const list = { ...field, _hid: "Field__multiple.aa0000000000000000000002", fieldType: "multiple", items: field } as unknown as IField;
        render(<AppWidgetDisplay hid={HID} loader={loaderOf(LoadedDisplay)} {...props} field={list} value="a,b" />);
        expect(screen.getByTestId("list-default-display").textContent).toBe("a,b");
        expect(screen.queryByTestId("default-display")).toBeNull();
    });

    it("renders the default display silently for a type without a source", () => {
        typeRecord(undefined);
        render(<AppWidgetDisplay hid={HID} loader={loaderOf(LoadedDisplay)} {...props} />);
        expect(screen.getByTestId("default-display")).toBeTruthy();
        expect(screen.queryByText(/default widget instead/)).toBeNull();
    });

    it("hands out one stable component per hid that never claims to render documents", () => {
        const Component = getAppDisplayWidget(HID);
        expect(getAppDisplayWidget(HID)).toBe(Component);
        expect(Component.rendersDocument).toBe(false);
    });
});
