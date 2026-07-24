import { JobContext } from "../JobContext.js";
import { evaluateConditions } from "./conditions.js";

/** Pure unit specs for the condition evaluation — especially the LOOSE
 *  comparison semantics (numeric/boolean coercion): context values routinely
 *  arrive as strings (`{{date(HH)}}` → "14") while operands are numbers, and
 *  mingo's strict BSON typing would never match them. */
describe("evaluateConditions (loose comparison)", () => {

    function contextWith(data: Record<string, unknown>): JobContext {
        return new JobContext({
            trigger: { data },
            nodes: {},
            vars: {},
            workflow: { name: "spec" },
        });
    }

    function matches(conditions: Record<string, unknown>, data: Record<string, unknown>): boolean {
        return evaluateConditions(conditions, contextWith(data)).matched;
    }

    describe("numeric coercion on plain-path keys", () => {
        it("compares a numeric-string document value against a number operand", () => {
            expect(matches({ "trigger.data.hour": { $gte: 14 } }, { hour: "09" })).toBe(false);
            expect(matches({ "trigger.data.hour": { $gte: 14 } }, { hour: "15" })).toBe(true);
        });

        it("compares a numeric-string OPERAND against a number document value", () => {
            expect(matches({ "trigger.data.value": { $gt: "14" } }, { value: 15 })).toBe(true);
            expect(matches({ "trigger.data.value": { $gt: "14" } }, { value: 13 })).toBe(false);
        });

        it("matches $eq across the string/number divide in both directions", () => {
            expect(matches({ "trigger.data.value": { $eq: 14 } }, { value: "14" })).toBe(true);
            expect(matches({ "trigger.data.value": { $eq: "14" } }, { value: 14 })).toBe(true);
        });

        it("coerces the short-form literal like $eq", () => {
            expect(matches({ "trigger.data.value": "14" }, { value: 14 })).toBe(true);
            expect(matches({ "trigger.data.value": 14 }, { value: "14" })).toBe(true);
        });

        it("coerces $in elements — matches string and number document values", () => {
            const conditions = { "trigger.data.value": { $in: [14, "15"] } };
            expect(matches(conditions, { value: "14" })).toBe(true);
            expect(matches(conditions, { value: 15 })).toBe(true);
            expect(matches(conditions, { value: "16" })).toBe(false);
        });

        it("respects $nin under the same coercion", () => {
            expect(matches({ "trigger.data.value": { $nin: [14, "15"] } }, { value: "14" })).toBe(false);
            expect(matches({ "trigger.data.value": { $nin: [14, "15"] } }, { value: 16 })).toBe(true);
        });

        it("orders two numeric strings numerically, not lexicographically", () => {
            // Lexicographically "9" > "14" — numerically 9 < 14.
            expect(matches({ "trigger.data.hour": { $lt: "14" } }, { hour: "9" })).toBe(true);
            expect(matches({ "trigger.data.hour": { $gte: "14" } }, { hour: "9" })).toBe(false);
        });
    });

    describe("boolean coercion", () => {
        it("matches boolean-string document values against boolean operands", () => {
            expect(matches({ "trigger.data.active": { $eq: true } }, { active: "true" })).toBe(true);
            expect(matches({ "trigger.data.active": { $eq: true } }, { active: "false" })).toBe(false);
            expect(matches({ "trigger.data.active": { $ne: true } }, { active: "false" })).toBe(true);
        });

        it("matches boolean-string OPERANDS against boolean document values", () => {
            expect(matches({ "trigger.data.active": { $eq: "false" } }, { active: false })).toBe(true);
            expect(matches({ "trigger.data.active": "true" }, { active: true })).toBe(true);
        });
    });

    describe("strictness of everything non-coercible", () => {
        it("never matches a non-numeric string against a number", () => {
            expect(matches({ "trigger.data.value": { $gt: 5 } }, { value: "abc" })).toBe(false);
            expect(matches({ "trigger.data.value": { $eq: 5 } }, { value: "abc" })).toBe(false);
        });

        it("keeps plain string equality strict", () => {
            expect(matches({ "trigger.data.kind": { $eq: "abc" } }, { kind: "abc" })).toBe(true);
            expect(matches({ "trigger.data.kind": { $eq: "abc" } }, { kind: "abd" })).toBe(false);
        });

        it("keeps equality of two numeric STRINGS a string comparison", () => {
            // Same type, no ordering — "07" is not the string "7".
            expect(matches({ "trigger.data.value": { $eq: "7" } }, { value: "07" })).toBe(false);
            expect(matches({ "trigger.data.value": { $eq: "07" } }, { value: "07" })).toBe(true);
        });

        it("leaves keys with type-sensitive operators (e.g. $regex) fully strict", () => {
            expect(matches({ "trigger.data.code": { $regex: "^0" } }, { code: "07" })).toBe(true);
            // The $gt cannot coerce the document value: $regex on the same key
            // needs the original string.
            expect(matches({ "trigger.data.code": { $regex: "^0", $gt: 5 } }, { code: "07" })).toBe(false);
        });

        it("does not treat empty or whitespace strings as numeric", () => {
            expect(matches({ "trigger.data.value": { $eq: 0 } }, { value: "" })).toBe(false);
            expect(matches({ "trigger.data.value": { $eq: 0 } }, { value: "  " })).toBe(false);
        });
    });

    describe("logical operators and computed keys", () => {
        it("coerces inside $and/$or clauses", () => {
            const conditions = {
                $or: [
                    { "trigger.data.hour": { $gte: 14 } },
                    { "trigger.data.priority": { $eq: "1" } },
                ],
            };
            expect(matches(conditions, { hour: "09", priority: 1 })).toBe(true);
            expect(matches(conditions, { hour: "15", priority: 0 })).toBe(true);
            expect(matches(conditions, { hour: "09", priority: 0 })).toBe(false);
        });

        it("coerces computed {{…}} keys exactly like plain paths", () => {
            const conditions = { "{{context(trigger:data/hour)}}": { $gte: 14 } };
            expect(matches(conditions, { hour: "09" })).toBe(false);
            expect(matches(conditions, { hour: "15" })).toBe(true);
        });

        it("the count transform compares list/string sizes (code semantics)", () => {
            // Third context param = transform: array length…
            const listCondition = { "{{context(trigger:data/positions;;count)}}": { $gt: 1 } };
            expect(matches(listCondition, { positions: [{ a: 1 }, { a: 2 }] })).toBe(true);
            expect(matches(listCondition, { positions: [{ a: 1 }] })).toBe(false);
            // …a missing path counts as 0 (empty fallback), not an error…
            expect(matches(listCondition, {})).toBe(false);
            expect(matches({ "{{context(trigger:data/positions;;count)}}": { $eq: 0 } }, {})).toBe(true);
            // …and strings count their characters like in code.
            const nameCondition = { "{{context(trigger:data/name;;count)}}": { $gte: 3 } };
            expect(matches(nameCondition, { name: "ACME" })).toBe(true);
            expect(matches(nameCondition, { name: "AB" })).toBe(false);
        });
    });

    describe("purity", () => {
        it("records RAW observed values in `inspected` and mutates neither config nor context", () => {
            const conditions = { "trigger.data.hour": { $gte: 14 }, "trigger.data.list": { $in: [1, "2"] } };
            const before = JSON.stringify(conditions);
            const context = contextWith({ hour: "15", list: "2" });

            const { matched, inspected } = evaluateConditions(conditions, context);

            expect(matched).toBe(true);
            // Trace shows what the context actually held — uncoerced.
            expect(inspected["trigger.data.hour"]).toBe("15");
            expect(inspected["trigger.data.list"]).toBe("2");
            // The stored config and the live context values stay untouched.
            expect(JSON.stringify(conditions)).toBe(before);
            expect((context.data.trigger.data as Record<string, unknown>).hour).toBe("15");
            expect((context.data.trigger.data as Record<string, unknown>).list).toBe("2");
        });
    });
});
