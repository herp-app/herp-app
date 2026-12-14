import type { FieldPath, IField, IFieldEnumeration, IFieldMultiple, ISchema, LayoutField } from "herp-types";
import type React from "react";
import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "../../../test/util/test-utils";
import FieldEnumerationDefault from "../fields/inputWidgets/enumeration/FieldEnumerationDefault";
import FieldMultipleEnumerationTags from "../fields/inputWidgets/enumeration/FieldMultipleEnumerationTags";
import FieldStringDefault from "../fields/inputWidgets/string/FieldStringDefault";
import FieldStringMarkdown from "../fields/inputWidgets/string/FieldStringMarkdown";
import Layout from "../layout/Layout";
import { recordCapabilities, useReadOnlyFields, withReadOnlyFields } from "./readOnlyFields";

/**
 * @file Tests of the read-only fields of a form: flagging, the capabilities of a record and the input
 * a read-only field keeps from its widget.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const field = (name: string, extra: Partial<IField> = {}) => ({
    _hid: `Field__string.${name}`, type: "field", fieldType: "string", bundle: "", name, label: name, ...extra,
}) as IField;

/** The profile form's fields of a user record. */
const profile = {
    realName: field("realName"),
    username: field("username"),
    email: field("email", { options: { format: "email" } }),
    password: field("password", { fieldType: "password" }),
    language: field("language", { fieldType: "enumeration" }),
    avatar: field("avatar", { fieldType: "asset" }),
    address: field("address", { fieldType: "document", fields: { city: field("city"), zip: field("zip") } }),
} as unknown as ISchema;

const disabled = (schema: ISchema, name: string) => schema[name]?.options?.disabled === true;

describe("withReadOnlyFields", () => {
    it("flags the record's read-only fields disabled and leaves the others, and the input, as they are", () => {
        const effective = withReadOnlyFields(profile, ["email", "username", "roles", "userType", "createdBy"]);
        expect(["email", "username"].filter((name) => disabled(effective, name))).toEqual(["email", "username"]);
        expect(["realName", "password", "language", "avatar"].some((name) => disabled(effective, name))).toBe(false);
        // Existing options survive; the configured schema is not touched.
        expect(effective.email.options).toEqual({ format: "email", disabled: true });
        expect(disabled(profile, "email")).toBe(false);
        expect(effective.realName).toBe(profile.realName);
    });

    it("reaches into a document's fields and returns the schema itself when nothing is read-only", () => {
        const effective = withReadOnlyFields(profile, ["address.zip"]);
        const address = effective.address as IField & { fields: ISchema };
        expect(disabled(address.fields, "zip")).toBe(true);
        expect(disabled(address.fields, "city")).toBe(false);
        expect(withReadOnlyFields(profile, [])).toBe(profile);
        expect(withReadOnlyFields(profile, undefined)).toBe(profile);
    });
});

describe("recordCapabilities", () => {
    it("reads `_can` off a loaded record", () => {
        expect(recordCapabilities({ _hid: "x", _can: { update: true, delete: false, readOnlyFields: ["email"] } }))
            .toEqual({ update: true, delete: false, readOnlyFields: ["email"] });
        expect(recordCapabilities({ _hid: "x" })).toBeUndefined();
        expect(recordCapabilities(undefined)).toBeUndefined();
    });
});

describe("useReadOnlyFields", () => {
    function Probe({ values }: { values: unknown }) {
        const { schema, fieldWrapper } = useReadOnlyFields(profile, values);
        const input = (name: string) => <input aria-label={name} defaultValue={name} />;
        const wrap = (name: string): React.ReactElement => fieldWrapper
            ? fieldWrapper({ children: input(name), path: [name] as FieldPath })
            : input(name);
        return <>
            <span>{Object.keys(schema ?? {}).filter((name) => schema?.[name]?.options?.disabled).join(",") || "none"}</span>
            {wrap("email")}
            {wrap("realName")}
        </>;
    }

    it("switches off the native controls of read-only fields in a disabled fieldset", () => {
        render(<Probe values={{ _hid: "x", _can: { update: true, delete: false, readOnlyFields: ["username", "email"] } }} />);
        expect(screen.getByText("username,email")).toBeTruthy();
        const email = screen.getByLabelText("email") as HTMLInputElement;
        const realName = screen.getByLabelText("realName") as HTMLInputElement;
        expect(email.closest("fieldset")?.disabled).toBe(true);
        expect(email.matches(":disabled")).toBe(true);
        expect(realName.closest("fieldset")).toBeNull();
    });

    it("wraps nothing for a record without read-only fields", () => {
        render(<Probe values={{ _hid: "x", _can: { update: true, delete: true } }} />);
        expect(screen.getByText("none")).toBeTruthy();
        expect((screen.getByLabelText("email") as HTMLInputElement).closest("fieldset")).toBeNull();
    });

    /** Renders a widget built from non-native elements, which ignores the flag, as a read-only field. */
    function renderUnawareWidget(seen: string[]): HTMLElement {
        function UnawareWidget() {
            return <div>
                <div
                    role="button"
                    tabIndex={0}
                    aria-label="pick"
                    onMouseDown={() => seen.push("mousedown")}
                    onClick={() => seen.push("click")}
                    onKeyDown={(event) => seen.push(`key:${event.key}`)}
                    onKeyUp={(event) => seen.push(`keyup:${event.key}`)}
                />
                <a href="#record" onClick={(event) => { event.preventDefault(); seen.push("link"); }}>open</a>
            </div>;
        }
        function Host() {
            const { fieldWrapper } = useReadOnlyFields(profile, { _hid: "x", _can: { update: true, delete: false, readOnlyFields: ["avatar"] } });
            const element = <UnawareWidget />;
            return fieldWrapper ? fieldWrapper({ children: element, path: ["avatar"] as FieldPath }) : element;
        }
        render(<Host />);
        return screen.getByRole("button", { name: "pick" });
    }

    it("keeps mouse and key input from a widget built from non-native elements, and lets Tab, Escape and links through", () => {
        const seen: string[] = [];
        const pick = renderUnawareWidget(seen);
        fireEvent.mouseDown(pick);
        fireEvent.click(pick);
        fireEvent.keyDown(pick, { key: "Backspace" });
        fireEvent.keyDown(pick, { key: " " });
        fireEvent.keyDown(pick, { key: "Tab" });
        fireEvent.keyDown(pick, { key: "Tab", shiftKey: true });
        fireEvent.keyDown(pick, { key: "Escape" });
        fireEvent.click(screen.getByText("open"));
        expect(seen).toEqual(["key:Tab", "key:Tab", "key:Escape", "link"]);
    });

    it("hands a Ctrl or Cmd shortcut to the page's window listeners, never to the widget", () => {
        const seen: string[] = [];
        const reachedWindow: string[] = [];
        const onWindowKey = (event: KeyboardEvent) => {
            reachedWindow.push(`${event.ctrlKey ? "Ctrl+" : ""}${event.metaKey ? "Cmd+" : ""}${event.key}`);
        };
        const pick = renderUnawareWidget(seen);
        window.addEventListener("keydown", onWindowKey);
        fireEvent.keyDown(pick, { key: "k", ctrlKey: true });
        fireEvent.keyDown(pick, { key: "k", metaKey: true });
        fireEvent.keyDown(pick, { key: "Backspace", ctrlKey: true });
        fireEvent.keyUp(pick, { key: "Backspace", ctrlKey: true });
        fireEvent.keyDown(pick, { key: "v", metaKey: true });
        window.removeEventListener("keydown", onWindowKey);
        expect(seen).toEqual([]);
        expect(reachedWindow).toEqual(["Ctrl+k", "Cmd+k", "Ctrl+Backspace", "Cmd+v"]);
    });

    it("hands a layout's per-placement widget override on to a read-only field", () => {
        const seen: unknown[] = [];
        function PlacedField(props: { widget?: unknown }) {
            seen.push(props.widget);
            return <input aria-label="placed" />;
        }
        const override = { _hid: "FieldWidget.override", widgetType: "FieldWidgetType.textarea" };
        const configuration = [{
            layout: { root: { elements: [{ slot: { id: "main" } }] } },
            slots: [{ slotId: "main", element: { field: { fieldReference: profile.email._hid } }, widget: override }],
        }] as unknown as LayoutField;
        function Host({ readOnly }: { readOnly: string[] }) {
            const { fieldWrapper } = useReadOnlyFields(profile, { _hid: "x", _can: { update: true, delete: false, readOnlyFields: readOnly } });
            const element = <PlacedField />;
            const component = fieldWrapper ? fieldWrapper({ children: element, path: ["email"] as FieldPath }) : element;
            return <Layout configuration={configuration} elements={[{ hid: profile.email._hid, key: "email", component }]} />;
        }

        const { container, unmount } = render(<Host readOnly={["email"]} />);
        expect(seen[seen.length - 1]).toEqual(override);
        const frame = container.querySelector("fieldset");
        expect(frame?.disabled).toBe(true);
        expect(frame?.hasAttribute("widget")).toBe(false);
        expect((screen.getByLabelText("placed") as HTMLInputElement).matches(":disabled")).toBe(true);
        unmount();

        seen.length = 0;
        render(<Host readOnly={[]} />);
        expect(seen[seen.length - 1]).toEqual(override);
    });
});

describe("the widgets of read-only fields", () => {
    type Mode = "edit" | "search";

    /**
     * The props a form hands an input widget for one field of the effective schema. `configuration`
     * adds to the form configuration — the markdown editor shows its pill button only when the form
     * allows data input.
     */
    function inputProps<Props>(input: IField, value: unknown, mode: Mode = "edit", configuration: Record<string, unknown> = {}): Props {
        return {
            id: input._hid, field: input, value, initialValue: value, path: [input.name], schemaPath: [input.name],
            onChange: vi.fn(), onBlur: vi.fn(), onFocus: vi.fn(), widget: {}, formConfiguration: { mode, ...configuration },
        } as unknown as Props;
    }

    /** One field as the effective schema of a record that lists it read-only carries it. */
    const readOnly = <F extends IField>(input: F): F => withReadOnlyFields({ [input.name]: input } as ISchema, [input.name])[input.name] as F;

    const enumeration = (name: string, count: number) => field(name, {
        fieldType: "enumeration",
        items: Object.fromEntries(Array.from({ length: count }, (_, index) => [`k${index}`, `Item ${index}`])),
    } as Partial<IField>) as IFieldEnumeration;

    type StringProps = React.ComponentProps<typeof FieldStringDefault>;
    type EnumerationProps = React.ComponentProps<typeof FieldEnumerationDefault>;
    type TagsProps = React.ComponentProps<typeof FieldMultipleEnumerationTags>;
    type MarkdownProps = React.ComponentProps<typeof FieldStringMarkdown>;

    it("renders a read-only string field locked (read-only input), but not in a search form", () => {
        const email = profile.email;
        const { unmount } = render(<FieldStringDefault {...inputProps<StringProps>(readOnly(email), "a@example.com")} />);
        expect((screen.getByRole("textbox") as HTMLInputElement).readOnly).toBe(true);
        unmount();

        const search = render(<FieldStringDefault {...inputProps<StringProps>(readOnly(email), "a@example.com", "search")} />);
        expect((screen.getByRole("textbox") as HTMLInputElement).readOnly).toBe(false);
        search.unmount();

        render(<FieldStringDefault {...inputProps<StringProps>(email, "a@example.com")} />);
        expect((screen.getByRole("textbox") as HTMLInputElement).readOnly).toBe(false);
    });

    it("renders a read-only markdown field with no editable surface and its pill button disabled", async () => {
        const notes = field("notes");
        const editable = (container: HTMLElement) => container.querySelector("[contenteditable]")?.getAttribute("contenteditable");
        const pills = { allowDataInput: true };
        const { container, unmount } = render(<FieldStringMarkdown {...inputProps<MarkdownProps>(readOnly(notes), "Hello", "edit", pills)} />);
        await waitFor(() => expect(editable(container)).toBe("false"));
        expect(screen.getByTestId("DataObjectIcon").closest("button")?.disabled).toBe(true);
        unmount();

        const writable = render(<FieldStringMarkdown {...inputProps<MarkdownProps>(notes, "Hello", "edit", pills)} />);
        await waitFor(() => expect(editable(writable.container)).toBe("true"));
        expect(screen.getByTestId("DataObjectIcon").closest("button")?.disabled).toBe(false);
    });

    it("keeps a read-only enumeration select closed", async () => {
        // The herp-ui Select (Base UI) opens on a full press, not on mousedown alone as MUI did.
        const press = async (element: HTMLElement): Promise<void> => {
            await act(async () => {
                fireEvent.pointerDown(element);
                fireEvent.mouseDown(element);
                fireEvent.pointerUp(element);
                fireEvent.mouseUp(element);
                fireEvent.click(element);
            });
        };
        const language = enumeration("language", 3);
        const props = inputProps<EnumerationProps>(readOnly(language), "k0");
        const { unmount } = render(<FieldEnumerationDefault {...props} />);
        await press(screen.getByRole("combobox"));
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(props.onChange).not.toHaveBeenCalled();
        unmount();

        render(<FieldEnumerationDefault {...inputProps<EnumerationProps>(language, "k0")} />);
        await press(screen.getByRole("combobox"));
        expect(screen.getByRole("listbox")).toBeTruthy();
    });

    it("renders a long read-only enumeration's search input locked", () => {
        const country = enumeration("country", 20);
        const { unmount } = render(<FieldEnumerationDefault {...inputProps<EnumerationProps>(readOnly(country), "k1")} />);
        expect((screen.getByRole("combobox") as HTMLInputElement).readOnly).toBe(true);
        unmount();

        render(<FieldEnumerationDefault {...inputProps<EnumerationProps>(country, "k1")} />);
        expect((screen.getByRole("combobox") as HTMLInputElement).readOnly).toBe(false);
    });

    it("offers no tag to delete on a read-only tags field", () => {
        const userType = field("userType", { fieldType: "multiple", items: enumeration("item", 3) } as Partial<IField>) as IFieldMultiple;
        // herp-ui Autocomplete: each chosen value is a chip; a writable one has a named remove button.
        const removeButtons = (root: HTMLElement) => root.querySelectorAll("[aria-label^='Remove']");
        const { container, unmount } = render(<FieldMultipleEnumerationTags {...inputProps<TagsProps>(readOnly(userType), ["k0", "k2"])} />);
        expect(container.querySelectorAll("[data-variant][data-size='small']")).toHaveLength(2);
        expect(removeButtons(container)).toHaveLength(0);
        expect((screen.getByRole("combobox") as HTMLInputElement).readOnly).toBe(true);
        unmount();

        const writable = render(<FieldMultipleEnumerationTags {...inputProps<TagsProps>(userType, ["k0", "k2"])} />);
        expect(removeButtons(writable.container)).toHaveLength(2);
    });
});
