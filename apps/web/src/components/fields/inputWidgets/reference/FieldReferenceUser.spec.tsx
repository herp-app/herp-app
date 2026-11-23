import type { IFieldReference, IFieldsInputWidgetProps, IUser } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the single user picker: when its value is emptied (the clear button, or the form
 * resetting it), it shows no user any more, and leaving the field reports the empty value, not the
 * user it showed before. "Assign me" is a small icon button in the box (no wide chip next to the name)
 * that sets the current user.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../../../forms/fieldsLayer/FieldEditedUsersDefault", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../../../forms/fieldsLayer/FieldFocusingUsers", () => ({ default: () => null }));
vi.mock("../../../forms/formContext/FormContext", () => ({
    useFormActions: () => ({ touched: vi.fn(), removeValueFromMultiple: vi.fn(), addValueToMultiple: vi.fn() }),
}));

// One stable answer, as the query cache gives: a new object per render would loop the picker's effect.
const users = vi.hoisted(() => {
    const ada = { _hid: "Content__system__users.6afe9fd3284639ff10f01875", realName: "Ada Lovelace", username: "ada" };
    return { ada, answer: { data: { data: [ada], length: 1 }, isLoading: false } };
});
vi.mock("../../../../utils/useContent", () => ({ default: () => users.answer }));
const ADA = users.ada as unknown as IUser;

const { default: FieldReferenceUser } = await import("./FieldReferenceUser");
const { userAtom } = await import("../../../user/UserContext");

type Props = IFieldsInputWidgetProps<string, IFieldReference>;

const FIELD = {
    _hid: "Field__reference.6afe9fd3284639ff10f01876", type: "field", fieldType: "reference", bundle: "b",
    name: "owner", label: "Owner", optional: true, reference: { type: "Content__system__users" },
} as unknown as IFieldReference;

function propsWith(value: string | null, onBlur = vi.fn()): Props {
    return { field: FIELD, value, path: ["owner"], schemaPath: ["owner"], onChange: vi.fn(), onBlur, onFocus: vi.fn() } as unknown as Props;
}

afterEach(() => cleanup());

describe("<FieldReferenceUser> single", () => {
    it("shows no user and reports the empty value once its value is emptied", () => {
        const store = createStore();
        const onBlur = vi.fn();
        const { rerender } = render(<Provider store={store}><FieldReferenceUser {...propsWith(ADA._hid, onBlur)} /></Provider>);
        const input = screen.getByRole("combobox") as HTMLInputElement;
        expect(input.value).toBe("Ada Lovelace");

        rerender(<Provider store={store}><FieldReferenceUser {...propsWith(null, onBlur)} /></Provider>);
        expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("");

        fireEvent.blur(screen.getByRole("combobox"));
        expect(onBlur).toHaveBeenLastCalledWith(null);
    });
});

describe("<FieldReferenceUser> assign me", () => {
    it("is an icon button in the box that sets the current user", () => {
        const store = createStore();
        store.set(userAtom, ADA);
        const props = propsWith(null);
        render(<Provider store={store}><FieldReferenceUser {...props} /></Provider>);
        const button = screen.getByRole("button", { name: "Assign Me" });
        expect(button.textContent).toBe("person_add");
        fireEvent.click(button);
        expect(props.onChange).toHaveBeenCalledWith(ADA._hid);
    });
});
