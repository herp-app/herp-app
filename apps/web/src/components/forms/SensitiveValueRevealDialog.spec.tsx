import type { ISchema, IValues } from "herp-types";
import { REVEAL_ONCE_KEY } from "herp-types";
import { translateText } from "herp-expressions";
import { revealedValues } from "./SensitiveValueRevealDialog";

const fields = {
    label: { _hid: "Field__string.000000000000000000000001", label: "Label", fieldType: "string" },
    secret: { _hid: "Field__serial.000000000000000000000002", label: "Secret", fieldType: "serial", sensitive: true },
} as unknown as ISchema;

const secret = "Ab3$kL9%mN2&pQ7/rS4?tU8!vW5xYz01";

describe("revealedValues", () => {
    it("shows the record id, the revealed secret and the combined credential of a new api key", () => {
        const response: IValues = {
            _hid: "Content__system__userApiKeys.6526b7e0f1c2a3b4c5d6e7f8",
            label: "WebDAV",
            secret,
            [REVEAL_ONCE_KEY]: ["secret"],
        };
        expect(revealedValues(response, fields)).toEqual([
            { label: "ID", value: "6526b7e0f1c2a3b4c5d6e7f8" },
            { label: "Secret", value: secret },
            { label: "{{t(ID)}}.{{t(Secret)}}", value: `6526b7e0f1c2a3b4c5d6e7f8.${secret}` },
        ]);
    });

    it("reveals nothing without the server marker, even when a value is present", () => {
        const response: IValues = { _hid: "Content__system__userApiKeys.6526b7e0f1c2a3b4c5d6e7f8", secret };
        expect(revealedValues(response, fields)).toEqual([]);
        expect(revealedValues(undefined, fields)).toEqual([]);
    });

    it("skips marker entries without a value and falls back to the field name as label", () => {
        const response: IValues = {
            _hid: "Content__his__thing.6526b7e0f1c2a3b4c5d6e7f8",
            token: "t0ken",
            other: 42,
            [REVEAL_ONCE_KEY]: ["missing", "other", "token", 7],
        };
        expect(revealedValues(response, fields)).toEqual([
            { label: "ID", value: "6526b7e0f1c2a3b4c5d6e7f8" },
            { label: "token", value: "t0ken" },
            { label: "{{t(ID)}}.{{t(token)}}", value: "6526b7e0f1c2a3b4c5d6e7f8.t0ken" },
        ]);
        expect(revealedValues({ _hid: "Content__his__thing.6526b7e0f1c2a3b4c5d6e7f8", [REVEAL_ONCE_KEY]: ["missing"] }, fields)).toEqual([]);
    });

    it("labels the combined credential so it follows the field label's translation", () => {
        const response: IValues = {
            _hid: "Content__system__userApiKeys.6526b7e0f1c2a3b4c5d6e7f8",
            secret,
            [REVEAL_ONCE_KEY]: ["secret"],
        };
        const labels = revealedValues(response, fields).map((entry) => translateText(entry.label, {}, { Secret: "Geheimnis" }));
        expect(labels).toEqual(["ID", "Geheimnis", "ID.Geheimnis"]);
    });

    it("offers the combined form only for a single revealed value", () => {
        const response: IValues = {
            _hid: "Content__his__thing.6526b7e0f1c2a3b4c5d6e7f8",
            secret,
            token: "t0ken",
            [REVEAL_ONCE_KEY]: ["secret", "token"],
        };
        expect(revealedValues(response, fields).map((entry) => entry.label)).toEqual(["ID", "Secret", "token"]);
    });
});
