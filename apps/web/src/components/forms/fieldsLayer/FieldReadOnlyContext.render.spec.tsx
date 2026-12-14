import type { IField, ISchema } from "herp-types";
import { FormValidationModes } from "herp-types";
import { vi } from "vitest";
import { render, screen, waitFor } from "../../../../test/util/test-utils";
import Form from "../Form";

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function stringField(name: string, hex: string): IField {
    return { _hid: `Field__string.${hex}`, type: "field", bundle: BUNDLE, fieldType: "string", label: name, name, optional: true };
}

/** A document `address` holding a `street`, read-only or not, beside a plain `note`. */
function schemaWith(addressOptions: IField["options"]): ISchema {
    const address = {
        _hid: "Field__document.6526b7e0f1c2a3b4c5d6e701",
        type: "field",
        bundle: BUNDLE,
        fieldType: "document",
        label: "address",
        name: "address",
        optional: true,
        options: addressOptions,
        fields: { street: stringField("street", "6526b7e0f1c2a3b4c5d6e702") },
    } as IField;
    return { address, note: stringField("note", "6526b7e0f1c2a3b4c5d6e703") };
}

/** A locked field's label also holds the lock icon (aria-hidden, but in textContent), so match its start. */
async function inputOf(label: string): Promise<HTMLInputElement> {
    return await screen.findByLabelText((content) => content.replace(/\s*lock$/, "") === label) as HTMLInputElement;
}

describe("FieldReadOnlyContext: a read-only container locks the fields inside it", () => {
    it("renders the fields of a disabled document read-only and leaves the fields beside it editable", async () => {
        render(<Form hid="probe" name="probe" schema={schemaWith({ disabled: true })} values={{ _hid: "", address: { street: "Main St" }, note: "n" }} configuration={{ mode: FormValidationModes.edit }} />);

        await waitFor(async () => expect((await inputOf("street")).readOnly).toBe(true));
        expect((await inputOf("note")).readOnly).toBe(false);
    });

    it("leaves the fields of an editable document editable", async () => {
        render(<Form hid="probe" name="probe" schema={schemaWith({})} values={{ _hid: "", address: { street: "Main St" } }} configuration={{ mode: FormValidationModes.edit }} />);

        expect((await inputOf("street")).readOnly).toBe(false);
    });

    it("keeps a search form usable", async () => {
        render(<Form hid="probe" name="probe" schema={schemaWith({ disabled: true })} values={{ _hid: "" }} configuration={{ mode: FormValidationModes.search }} />);

        expect((await inputOf("street")).readOnly).toBe(false);
    });

    it("does not reach into a form of its own rendered inside the locked field", async () => {
        const inner = { title: stringField("title", "6526b7e0f1c2a3b4c5d6e704") };
        const { FieldReadOnlyContext } = await import("./FieldReadOnlyContext");
        render(<FieldReadOnlyContext.Provider value={true}>
            <Form hid="inner" name="inner" schema={inner} values={{ _hid: "", title: "t" }} configuration={{ mode: FormValidationModes.edit }} />
        </FieldReadOnlyContext.Provider>);

        expect((await inputOf("title")).readOnly).toBe(false);
    });
});
