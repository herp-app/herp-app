import { describe, expect, it, jest } from "@jest/globals";
import type { IFieldReferenceBackwards } from "./FieldReferenceBackwards.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

// The field classes resolve each other through the field index, which has to be loaded first.
await import("./index.js");
const { default: FieldReferenceBackwards } = await import("./FieldReferenceBackwards.js");
const { default: Resolver } = await import("../../resolver/Resolver.js");

/**
 * @file Unit tests of FieldReferenceBackwards: a value is the hid of a record that names the holder,
 * and a populated one is staged in the Resolver cache only for a build that asks for it
 * (`primeResolver`, server code building what the database's lookup returned), and only when it is
 * a record of the type the field reads back; what a request carries (a filter, a write) never is.
 * Also the optional `reference.sort` order of the looked-up records: validated, exposed, carried by
 * the definition and offered in the settings definition the field designer renders.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const ORDERS = "Content__shop__orders";

function ordersOfCustomer(): IFieldReferenceBackwards {
    return {
        _hid: new HerpId("Field__referenceBackwards").toString(),
        type: "field",
        bundle: BUNDLE,
        name: "orders",
        label: "Orders",
        fieldType: "referenceBackwards",
        optional: true,
        reference: { type: ORDERS, field: new HerpId("Field__reference").toString(), fieldKey: "customer", multiple: false },
    };
}

describe("FieldReferenceBackwards", () => {

    it("takes the hid of a record of its type, or a populated one, as its value", () => {
        const field = new FieldReferenceBackwards(ordersOfCustomer());
        const order = new HerpId(ORDERS).toString();

        expect(field.validate({ validationMode: ValidationMode.saveRead }, order)).toBe(order);
        expect(field.validate({ validationMode: ValidationMode.saveRead }, { _hid: order, title: "Order" })).toBe(order);
    });

    it("stages a populated record only for a build that asks for it, and only one of its type", () => {
        const primeCache = jest.spyOn(Resolver, "primeCache").mockImplementation(async () => undefined);
        try {
            const field = new FieldReferenceBackwards(ordersOfCustomer());
            const order = { _hid: new HerpId(ORDERS).toString(), title: "Order" };

            // What a request carries (a filter, a write) is never staged.
            expect(field.validate({ validationMode: ValidationMode.create }, order)).toBe(order._hid);
            expect(field.validate({ validationMode: ValidationMode.saveRead }, order)).toBe(order._hid);
            expect(primeCache).not.toHaveBeenCalled();

            // A record of another type is not staged as one it reads back, even when asked to.
            const invoice = { _hid: new HerpId("Content__shop__invoices").toString(), title: "Invoice" };
            expect(field.validate({ validationMode: ValidationMode.saveRead, primeResolver: true }, invoice)).toBe(invoice._hid);
            expect(primeCache).not.toHaveBeenCalled();

            expect(field.validate({ validationMode: ValidationMode.saveRead, primeResolver: true }, order)).toBe(order._hid);
            expect(primeCache).toHaveBeenCalledTimes(1);
            expect(primeCache).toHaveBeenCalledWith(order._hid, order);
        } finally {
            primeCache.mockRestore();
        }
    });
});

describe('FieldReferenceBackwards: reference.sort', () => {
    const configuration = (reference: Partial<IFieldReferenceBackwards["reference"]> = {}): IFieldReferenceBackwards => ({
        type: "field",
        name: "steps",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "referenceBackwards",
        label: "Steps",
        reference: {
            type: "Content__manufacturing__step",
            field: "Field__reference.657b2407a7c3fb2008e1c2ff",
            fieldKey: "order",
            multiple: false,
            ...reference,
        },
    });

    it('takes a sort of field keys to 1 (ascending) or -1 (descending) and carries it in its definition', () => {
        const field = new FieldReferenceBackwards(configuration({ sort: { sequence: 1, "meta.rank": -1 } }));

        expect(field.sort).toEqual({ sequence: 1, "meta.rank": -1 });
        expect(field.getDefinition().reference.sort).toEqual({ sequence: 1, "meta.rank": -1 });
    });

    it('without a sort keeps the natural order and writes no sort key', () => {
        const field = new FieldReferenceBackwards(configuration());

        expect(field.sort).toBeUndefined();
        expect(Object.prototype.hasOwnProperty.call(field.getDefinition().reference, "sort")).toBe(false);
    });

    it('refuses a direction other than 1 / -1 and a key that is an operator', () => {
        expect(() => new FieldReferenceBackwards(configuration({ sort: { sequence: 2 } as unknown as Record<string, 1 | -1> }))).toThrow();
        expect(() => new FieldReferenceBackwards(configuration({ sort: { $where: 1 } }))).toThrow();
    });

    it('takes the directions as the text input of the designer sends them ("1" / "-1") and keeps numbers', () => {
        const field = new FieldReferenceBackwards(configuration({ sort: { sequence: "-1", name: "1" } as unknown as Record<string, 1 | -1> }));

        expect(field.sort).toEqual({ sequence: -1, name: 1 });
    });

    it('offers reference.sort in its settings definition as an optional key-value map, which the field designer renders', () => {
        const reference = FieldReferenceBackwards.schema.getDefinition().reference as { fields?: Record<string, { fieldType: string; optional?: boolean }> };

        expect(reference.fields?.sort.fieldType).toBe("keyValue");
        expect(reference.fields?.sort.optional).toBe(true);
    });
});
