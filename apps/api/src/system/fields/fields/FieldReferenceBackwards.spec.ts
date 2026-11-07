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
