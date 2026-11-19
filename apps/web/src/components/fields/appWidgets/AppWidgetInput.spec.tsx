import type { IField, IFieldsInputWidgetProps } from "herp-types";
import { vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../test/util/test-utils";
import { AppWidgetInput, getAppInputWidget } from "./AppWidgetInput";
import { AppWidgetLoadError, type LoadedAppWidget } from "./loadAppWidgetModule";
import { useAppWidgetType } from "./useAppWidgetType";

/**
 * @file Specs of AppWidgetInput: the loaded app widget in the host's frame (a card or a fieldset;
 * a former `none` gets the fieldset), and the default widget with a notice when the type is
 * unknown, its app unavailable or its bundle broken.
 */

vi.mock("./useAppWidgetType", () => ({ useAppWidgetType: vi.fn() }));
vi.mock("../inputWidgets/resolveDefaultInputWidget", () => ({
    resolveDefaultInputWidget: () => (props: { value: unknown }) => <input data-testid="default-widget" readOnly value={String(props.value ?? "")} />,
}));

type Props = IFieldsInputWidgetProps<unknown>;
type Loader = <P>(url: string, exportName?: string) => Promise<LoadedAppWidget<P>>;

const HID = "FieldWidgetType.aa0000000000000000000010";
const URL = "/apps/pricing-herp-app/ui/widgets/price.js";
const useAppWidgetTypeMock = vi.mocked(useAppWidgetType);

const field: IField = { _hid: "Field__string.aa0000000000000000000001", type: "field", fieldType: "string", bundle: "b", name: "price", label: "Price" };

function widgetProps(onChange = vi.fn()): Props {
    return {
        id: "price", field, value: "42", initialValue: "42", path: ["price"], onChange, onBlur: vi.fn(), onFocus: vi.fn(),
        widget: { _hid: "FieldWidget.aa0000000000000000000002", widgetType: HID, type: "fieldWidget", bundle: "b", name: "w", label: "W", configuration: {} },
        formConfiguration: {},
    } as unknown as Props;
}

function typeRecord(source: { available: boolean; url?: string; export?: string } | undefined) {
    useAppWidgetTypeMock.mockReturnValue({
        loading: false,
        record: {
            _hid: HID, type: "fieldWidgetType", bundle: "b", name: "priceInput", label: "Price", widgetType: "input", forFieldsOf: "Field__string",
            source: source ? { app: "App.aa0000000000000000000001", entry: "widgets/price.js", url: source.url ?? URL, export: source.export, available: source.available } : undefined,
        },
    });
}

const LoadedWidget = (props: Props) => (
    <button data-testid="loaded-widget" onClick={() => props.onChange("changed", props.path)}>{String(props.value)}</button>
);

const loaderOf = (component: unknown): Loader => vi.fn(async () => ({ Component: component as LoadedAppWidget<unknown>["Component"], hasDataInput: false, rendersDocument: false })) as unknown as Loader;

describe("<AppWidgetInput>", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    it("renders the loaded component with the field props and routes onChange back", async () => {
        typeRecord({ available: true, export: "priceInput" });
        const onChange = vi.fn();
        const loader = loaderOf(LoadedWidget);

        render(<AppWidgetInput hid={HID} loader={loader} {...widgetProps(onChange)} />);

        const widget = await screen.findByTestId("loaded-widget");
        expect(widget.textContent).toBe("42");
        expect(loader).toHaveBeenCalledWith(URL, "priceInput");
        fireEvent.click(widget);
        expect(onChange).toHaveBeenCalledWith("changed", ["price"]);
        expect(screen.queryByTestId("default-widget")).toBeNull();
    });

    it("frames the loaded widget with the field's label: a fieldset by default, a card for a document field, a fieldset for a former `none`", async () => {
        typeRecord({ available: true });
        const loader = loaderOf(LoadedWidget);
        const { unmount } = render(<AppWidgetInput hid={HID} loader={loader} {...widgetProps()} />);
        await screen.findByTestId("loaded-widget");
        expect(screen.getByText("Price").closest("fieldset")).not.toBeNull();
        expect(document.querySelector(".documentWrapper")).toBeNull();
        unmount();

        const documentField = { ...field, fieldType: "document", description: "The frozen price", fields: {} } as unknown as IField;
        const { unmount: unmountCard } = render(<AppWidgetInput hid={HID} loader={loader} {...widgetProps()} field={documentField} />);
        await screen.findByTestId("loaded-widget");
        expect(screen.getByText("Price").closest(".documentWrapper")).not.toBeNull();
        expect(screen.getByText("The frozen price")).toBeTruthy();
        unmountCard();

        const props = widgetProps();
        const former = { ...props, widget: { ...props.widget, configuration: { frame: "none", hideLabel: true } } } as unknown as Props;
        render(<AppWidgetInput hid={HID} loader={loader} {...former} />);
        await screen.findByTestId("loaded-widget");
        expect(screen.queryByText("Price")).toBeNull();
        expect(document.querySelector("fieldset")).not.toBeNull();
        expect(document.querySelector(".documentWrapper")).toBeNull();
    });

    it("shows a notice and the default widget while the app is not available", () => {
        typeRecord({ available: false });
        const loader = loaderOf(LoadedWidget);

        render(<AppWidgetInput hid={HID} loader={loader} {...widgetProps()} />);

        expect(screen.getByTestId("app-widget-notice-unavailable")).toBeTruthy();
        expect((screen.getByTestId("default-widget") as HTMLInputElement).value).toBe("42");
        expect(loader).not.toHaveBeenCalled();
    });

    it("falls back to the default widget with a notice when the bundle cannot be loaded", async () => {
        typeRecord({ available: true });
        const loader: Loader = vi.fn(async () => { throw new AppWidgetLoadError("network", "nope"); });

        render(<AppWidgetInput hid={HID} loader={loader} {...widgetProps()} />);

        expect(await screen.findByTestId("app-widget-notice-network")).toBeTruthy();
        expect((await screen.findByTestId("default-widget") as HTMLInputElement).value).toBe("42");
    });

    it("keeps a crashing widget inside its field", async () => {
        typeRecord({ available: true });
        const Crashing = () => { throw new Error("widget exploded"); };
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

        render(<AppWidgetInput hid={HID} loader={loaderOf(Crashing)} {...widgetProps()} />);

        expect(await screen.findByTestId("app-widget-notice-crashed")).toBeTruthy();
        expect(screen.getByTestId("default-widget")).toBeTruthy();
        consoleError.mockRestore();
    });

    it("shows a notice and the default widget when the registry does not know the type", () => {
        useAppWidgetTypeMock.mockReturnValue({ loading: false, record: undefined });
        render(<AppWidgetInput hid={HID} loader={loaderOf(LoadedWidget)} {...widgetProps()} />);
        expect(screen.getByTestId("app-widget-notice-unknown")).toBeTruthy();
        expect(screen.getByTestId("default-widget")).toBeTruthy();
    });

    it("renders the default widget without a notice for a type that has no source", () => {
        typeRecord(undefined);
        render(<AppWidgetInput hid={HID} loader={loaderOf(LoadedWidget)} {...widgetProps()} />);
        expect(screen.getByTestId("default-widget")).toBeTruthy();
        expect(screen.queryByText(/default widget instead/)).toBeNull();
    });

    it("renders nothing but a placeholder while the type record loads", () => {
        useAppWidgetTypeMock.mockReturnValue({ loading: true, record: undefined });
        render(<AppWidgetInput hid={HID} loader={loaderOf(LoadedWidget)} {...widgetProps()} />);
        expect(screen.queryByTestId("default-widget")).toBeNull();
        expect(screen.queryByTestId("loaded-widget")).toBeNull();
    });

    it("hands out one stable component per widget type hid", async () => {
        typeRecord({ available: true });
        const Component = getAppInputWidget(HID);
        expect(getAppInputWidget(HID)).toBe(Component);
        expect(Component.hasDataInput).toBe(false);
        expect(getAppInputWidget("FieldWidgetType.aa0000000000000000000011")).not.toBe(Component);

        render(<Component {...widgetProps()} />);
        await waitFor(() => expect(useAppWidgetTypeMock).toHaveBeenCalledWith(HID));
    });
});
