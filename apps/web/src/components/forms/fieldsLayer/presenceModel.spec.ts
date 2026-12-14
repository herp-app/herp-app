import type { IPresentUser } from "herp-types";
import { describe, expect, it } from "vitest";
import { presenceAccent, resolveFieldPresence } from "./presenceModel";

/**
 * @file Specs of the presence of a form field: who is in it now (other people only), who changed it
 * (only in a collaboration), one entry per person with both flags, bots left out on request, and the
 * stable accent colour of a person.
 */

const person = (hid: string, realName: string, userType?: string[]) =>
    ({ _hid: hid, realName, username: realName.toLowerCase(), userType }) as unknown as IPresentUser;

const ME = person("User.1", "Katha");
const JOHANNES = person("User.2", "Johannes");
const ANNA = person("User.3", "Anna");
const BOT = person("User.4", "Importer", ["system"]);

const base = {
    presence: [ME, JOHANNES, ANNA, BOT].map((user) => ({ user })),
    collaborators: [ME, JOHANNES, ANNA, BOT].map((user) => ({ user })),
    selfHid: "User.1",
    collaborating: true,
    onlyHumans: true,
};

describe("resolveFieldPresence", () => {
    it("lists the other people in the field, never the viewer", () => {
        const people = resolveFieldPresence({ ...base, focus: [{ userId: "User.1" }, { userId: "User.2" }], edits: [] });
        expect(people.map((entry) => [entry.user.realName, entry.here, entry.changed])).toEqual([["Johannes", true, false]]);
    });

    it("merges a person who is in the field and changed it into one entry", () => {
        const people = resolveFieldPresence({ ...base, focus: [{ userId: "User.2" }], edits: [{ userId: "User.2" }, { userId: "User.3" }] });
        expect(people.map((entry) => [entry.user.realName, entry.here, entry.changed])).toEqual([
            ["Johannes", true, true],
            ["Anna", false, true],
        ]);
    });

    it("shows changes only in a collaboration and leaves bots out on request", () => {
        expect(resolveFieldPresence({ ...base, collaborating: false, focus: [], edits: [{ userId: "User.2" }] })).toEqual([]);
        const withBot = { ...base, focus: [{ userId: "User.4" }], edits: [] };
        expect(resolveFieldPresence(withBot)).toEqual([]);
        expect(resolveFieldPresence({ ...withBot, onlyHumans: false }).map((entry) => entry.user.realName)).toEqual(["Importer"]);
    });

    it("drops ids it cannot resolve to a present user", () => {
        expect(resolveFieldPresence({ ...base, focus: [{ userId: "User.9" }], edits: [] })).toEqual([]);
    });
});

describe("presenceAccent", () => {
    it("gives a person always the same accent, never the focus blue or a state colour", () => {
        expect(presenceAccent("User.2")).toBe(presenceAccent("User.2"));
        const accents = new Set(Array.from({ length: 50 }, (_, index) => presenceAccent(`User.${index}`)));
        for (const accent of ["primary", "red", "amber", "grey"]) expect(accents.has(accent as never)).toBe(false);
        expect(accents.size).toBeGreaterThan(1);
    });
});
