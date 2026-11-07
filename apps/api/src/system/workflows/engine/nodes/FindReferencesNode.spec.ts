import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import type ContentSchema from "../../../content/ContentSchema.js";
import type Entity from "../../../entities/Entity.js";
import type { SearchHit } from "../../../search/SearchEngine.js";
import type { IFilter } from "../../../filters/Filter.js";
import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../../../../test/ConfigurationGenerator.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import BundleService from "../../../bundles/BundleService.js";
import ContentService from "../../../content/ContentService.js";
import EntityService from "../../../entities/EntityService.js";
import Schema from "../../../schemas/Schema.js";
import ValidationError from "../../../schemas/ValidationError.js";
import { FindReferencesNode, decide, extractValues, rankCandidates, readMatchers } from "./FindReferencesNode.js";

/**
 * @file Unit tests of the Find references node: reading and checking its rules (unknown, container,
 * system and sensitive fields fail with what is there; full text needs a search-enabled entity),
 * patterns written by their format, the combined score and the decision, and runs against a mocked
 * content layer — exact lookups in the job's tenant, a value the field cannot hold, full-text
 * relevance, a cut-off lookup asked again about the other candidates, patterns over collapsed
 * whitespace, `found` / `ambiguous` / `none` and the outputs each leaves.
 */

const SCHEMA_NAME = "Content__findspec__customers";

function named<T extends { name: string }>(entry: T, name: string): T {
    return { ...entry, name };
}

/** A customer-like entity: plain fields, a nested document path, a list of strings, a sensitive field. */
function customerSchema(): Schema {
    const gen = ConfigurationGenerator.fields;
    return new Schema(SCHEMA_NAME).load({
        email: named(gen.fieldString(), "email"),
        name: named(gen.fieldString(), "name"),
        customerNumber: named(gen.fieldString(), "customerNumber"),
        discount: named(gen.fieldNumber(), "discount"),
        contact: named(gen.fieldDocument({ email: named(gen.fieldString(), "email") }), "contact"),
        aliases: named(gen.fieldMultiple(named(gen.fieldString(), "alias")), "aliases"),
        secret: { ...named(gen.fieldString(), "secret"), sensitive: true },
        product: { ...named(gen.fieldReference({ type: "Content__findspec__products" }), "product"), optional: true },
        variationValues: {
            _hid: "Field__dynamicDocumentValues.60225da27a5b7d4bff0bf302",
            type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "variationValues", label: "Variation",
            fieldType: "dynamicDocumentValues", optional: true,
            schemaSource: { referenceField: "product", schemaField: "variationAttributes" },
        },
    } as unknown as Parameters<Schema["load"]>[0]);
}

describe("FindReferencesNode", () => {
    let searchEnabled: boolean;

    beforeEach(() => {
        searchEnabled = true;
        const schema = customerSchema();
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName").mockReturnValue(schema as unknown as ContentSchema);
        jest.spyOn(BundleService.getInstance(), "getBundleByName").mockReturnValue(
            { name: "findspec" } as unknown as ReturnType<BundleService["getBundleByName"]>,
        );
        jest.spyOn(EntityService.getInstance(), "getEntityByName").mockImplementation(() => (
            { values: { search: { enabled: searchEnabled } } } as unknown as Entity
        ));
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    const node = new FindReferencesNode();
    const workflow = { name: "findspec" } as unknown as Workflow;
    const base = { bundle: "findspec", entity: "customers" };

    function saved(config: Record<string, unknown>): void {
        const wfNode: IWorkflowNode = { id: "find1", nodeType: "workflow/data/findReferences", config: { ...base, ...config } };
        node.validateConfig(wfNode, workflow);
    }

    function executeArgs(config: Record<string, unknown>, inputs: Record<string, unknown>, tenant?: string): INodeExecuteArgs {
        const wfNode: IWorkflowNode = { id: "find1", nodeType: "workflow/data/findReferences" };
        return {
            workflow,
            node: wfNode,
            config: { ...base, ...config },
            inputs,
            context: { data: { trigger: tenant ? { tenant } : {} } } as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    /** Exact lookups answer from a table: `field=value` → record hids. */
    function lookups(table: Record<string, string[]>) {
        return jest.spyOn(ContentResolver.getInstance(), "findContentHids").mockImplementation(async (args) => {
            const [[path, condition]] = Object.entries((args.filter as IFilter).fields) as Array<[string, { $eq: unknown }]>;
            const data = table[`${path}=${String(condition.$eq)}`] ?? [];
            return { data, length: data.length };
        });
    }

    describe("rules", () => {
        it("reads kinds, weights and patterns, and refuses rows that cannot work", () => {
            expect(readMatchers([{ field: "email" }, { kind: "pattern", field: "customerNumber", pattern: "K(\\d+)", weight: 0.5 }]))
                .toMatchObject([{ row: 1, kind: "value", field: "email", weight: 1 }, { row: 2, kind: "pattern", weight: 0.5 }]);
            expect(() => readMatchers([{ kind: "fuzzy", field: "email" }])).toThrow(/rule 1 has the unknown kind "fuzzy"/);
            expect(() => readMatchers([{ kind: "value" }])).toThrow(/rule 1 \(Value\) names no field/);
            expect(() => readMatchers([{ kind: "pattern", field: "name", pattern: "(" }])).toThrow(/rule 1: the pattern is no regular expression/);
            expect(() => readMatchers([{ field: "email", weight: 2 }])).toThrow(/weight 2/);
            expect(readMatchers([{ kind: "search" }])).toMatchObject([{ kind: "search" }]);
        });

        it("accepts fields the entity has, nested paths and lists included", () => {
            expect(() => saved({ matchers: [
                { field: "email" },
                { field: "contact.email" },
                { field: "aliases" },
                { kind: "pattern", field: "customerNumber", pattern: "\\d{5}" },
                { kind: "search", field: "name" },
                { kind: "search" },
            ] })).not.toThrow();
        });

        it("refuses an unknown field with the fields there are", () => {
            expect(() => saved({ matchers: [{ field: "emial" }] }))
                .toThrow(/node "find1" rule 1 \(Value\): findspec\/customers has no field "emial". It has "email", "name"/);
        });

        it("refuses containers, scopes the read sets itself and sensitive fields", () => {
            expect(() => saved({ matchers: [{ field: "contact" }] })).toThrow(/"contact" is a document field/);
            expect(() => saved({ matchers: [{ field: "tenant" }] })).toThrow(/"tenant" is no field a rule can match/);
            expect(() => saved({ matchers: [{ field: "_hid" }] })).toThrow(/"_hid" is no field a rule can match/);
            expect(() => saved({ matchers: [{ field: "secret" }] })).toThrow(/"secret" is a sensitive field/);
        });

        it("needs the entity in the full-text search for a full-text rule", () => {
            searchEnabled = false;
            expect(() => saved({ matchers: [{ kind: "search", field: "name" }] })).toThrow(/is not in the full-text search/);
            expect(() => saved({ matchers: [{ field: "email" }] })).not.toThrow();
        });

        it("refuses a threshold outside 0–1", () => {
            expect(() => saved({ threshold: 1.5, matchers: [] })).toThrow(/threshold 1.5/);
        });
    });

    describe("scoring", () => {
        it("writes pattern matches by the format, the first group by default", () => {
            const [withFormat, plain] = readMatchers([
                { kind: "pattern", field: "customerNumber", pattern: "\\bA[-\\s]?(\\d{7})\\b", format: "A-$1" },
                { kind: "pattern", field: "customerNumber", pattern: "\\bA[-\\s]?(\\d{7})\\b" },
            ]);
            const text = "Re: Ihr Angebot a 2644001 und A-2644001, dazu A2644002";
            expect(extractValues(text, withFormat)).toEqual([
                { value: "A-2644001", match: "a 2644001" },
                { value: "A-2644002", match: "A2644002" },
            ]);
            expect(extractValues(text, plain).map((entry) => entry.value)).toEqual(["2644001", "2644002"]);
        });

        it("combines the rules of a record so two hits outweigh one", () => {
            const ranked = rankCandidates([
                new Map([["c1", { score: 0.6, reason: "email" }], ["c2", { score: 0.6, reason: "email" }]]),
                new Map([["c1", { score: 0.6, reason: "number" }]]),
            ]);
            expect(ranked).toEqual([
                { hid: "c1", score: 0.84, reason: "email; number" },
                { hid: "c2", score: 0.6, reason: "email" },
            ]);
            expect(decide(ranked, 0.8)).toBe("found");
            expect(decide(ranked, 0.5)).toBe("ambiguous");
            expect(decide(ranked, 0.9)).toBe("none");
        });
    });

    describe("execute", () => {
        it("finds one record by a pattern in the text, in the job's tenant", async () => {
            const spy = lookups({ "customerNumber=K-01234": ["Content__findspec__customers.1"] });

            const outcome = await node.execute(executeArgs(
                { matchers: [{ kind: "pattern", field: "customerNumber", pattern: "Kd\\.?-?Nr\\.?:?\\s*(\\d{5})", format: "K-$1" }] },
                { text: "Hallo, Kd-Nr. 01234 bestellt erneut" },
                "Content__system__tenants.t1",
            ));

            expect(spy).toHaveBeenCalledWith(expect.objectContaining({
                bundle: "findspec",
                entity: "customers",
                tenant: "Content__system__tenants.t1",
                filter: { _hid: "", fields: { customerNumber: { $eq: "K-01234" } } },
            }));
            expect(outcome.outputs).toEqual({
                status: "found",
                hid: "Content__findspec__customers.1",
                score: 1,
                reason: "customerNumber = \"K-01234\" (found \"Kd-Nr. 01234\")",
                candidates: [{ hid: "Content__findspec__customers.1", score: 1, reason: "customerNumber = \"K-01234\" (found \"Kd-Nr. 01234\")" }],
                hids: ["Content__findspec__customers.1"],
            });
        });

        it("leaves no hid when several records reach the threshold", async () => {
            lookups({ "email=info@example.org": ["Content__findspec__customers.1", "Content__findspec__customers.2"] });

            const outcome = await node.execute(executeArgs({ matchers: [{ field: "email" }] }, { values: "info@example.org" }));

            expect(outcome.outputs).toMatchObject({ status: "ambiguous", score: 1, reason: "2 records reach the threshold 0.8" });
            expect(outcome.outputs).not.toHaveProperty("hid");
            expect(outcome.outputs?.hids).toEqual(["Content__findspec__customers.1", "Content__findspec__customers.2"]);
        });

        it("finds nothing without hits and stays below the threshold with weak ones", async () => {
            lookups({ "email=kunde@example.org": ["Content__findspec__customers.3"] });

            const empty = await node.execute(executeArgs({ matchers: [{ field: "email" }] }, { values: ["nobody@example.org"] }));
            expect(empty.outputs).toEqual({ status: "none", score: 0, candidates: [], hids: [] });

            const weak = await node.execute(executeArgs({ matchers: [{ field: "email", weight: 0.6 }] }, { values: ["kunde@example.org"] }));
            expect(weak.outputs).toMatchObject({ status: "none", score: 0.6, hids: ["Content__findspec__customers.3"] });
            expect(weak.outputs).not.toHaveProperty("hid");
        });

        it("skips a value the field cannot hold and keeps the others", async () => {
            jest.spyOn(ContentResolver.getInstance(), "findContentHids").mockImplementation(async (args) => {
                const [[, condition]] = Object.entries((args.filter as IFilter).fields) as Array<[string, { $eq: unknown }]>;
                if (condition.$eq === "Kunde <kunde@example.org>") {
                    throw new ValidationError({ path: ["fields", "email", "$eq"], message: "\"value\" must be a valid email" });
                }
                return { data: ["Content__findspec__customers.3"], length: 1 };
            });

            const outcome = await node.execute(executeArgs(
                { matchers: [{ field: "email" }] },
                { values: ["Kunde <kunde@example.org>", "kunde@example.org"] },
            ));

            expect(outcome.outputs).toMatchObject({ status: "found", hid: "Content__findspec__customers.3" });
        });

        it("looks numbers up as numbers and leaves out what is none", async () => {
            const spy = lookups({ "discount=5": ["Content__findspec__customers.5"] });

            await node.execute(executeArgs({ matchers: [{ kind: "pattern", field: "discount", pattern: "(\\w+) %" }] }, { text: "5 % oder viel %" }));

            expect(spy).toHaveBeenCalledTimes(1);
            expect(spy.mock.calls[0][0].filter).toEqual({ _hid: "", fields: { discount: { $eq: 5 } } });
        });

        it("searches each term in the field with all words, scoring weight × relevance", async () => {
            const hits: SearchHit[] = [{ _hid: "Content__findspec__customers.7", _type: "findspec__customers", _score: 0.9 }];
            const search = jest.spyOn(ContentResolver.getInstance(), "search").mockResolvedValue({ hits, total: 1, page: 1 });

            const outcome = await node.execute(executeArgs(
                { matchers: [{ kind: "search", field: "name", weight: 0.9 }], threshold: 0.8 },
                { terms: ["Bergfeld GmbH", "Bergfeld GmbH", ""] },
            ));

            expect(search).toHaveBeenCalledTimes(1);
            expect(search).toHaveBeenCalledWith(expect.objectContaining({
                q: "Bergfeld GmbH",
                types: ["findspec/customers"],
                searchOn: ["name"],
                matchAllWords: true,
                withScore: true,
            }));
            expect(outcome.outputs).toMatchObject({
                status: "found",
                hid: "Content__findspec__customers.7",
                score: 0.81,
                reason: "name ~ \"Bergfeld GmbH\" (0.90)",
            });
        });

        it("looks a number below a dynamic values field up as text and as number", async () => {
            const spy = lookups({});

            await node.execute(executeArgs({ matchers: [{ kind: "pattern", field: "variationValues.width", pattern: "(\\d+) mm" }] }, { text: "Breite 120 mm" }));

            expect(spy.mock.calls[0][0].filter).toEqual({ _hid: "", fields: { "variationValues.width": { $in: ["120", 120] } } });
        });

        it("asks a cut-off lookup again about the other rules' candidates, so an even pair stays ambiguous", async () => {
            // 25 records share the address, only 20 come back; the number hits one of them and one beyond.
            const shared = Array.from({ length: 25 }, (_, index) => `Content__findspec__customers.${index + 1}`);
            const spy = jest.spyOn(ContentResolver.getInstance(), "findContentHids").mockImplementation(async (args) => {
                const fields = (args.filter as IFilter).fields as Record<string, { $eq?: unknown; $in?: unknown[] }>;
                const only = fields._hid?.$in as string[] | undefined;
                if (fields.email) {
                    const data = only ? shared.filter((hid) => only.includes(hid)) : shared.slice(0, 20);
                    return { data, length: only ? data.length : shared.length };
                }
                return { data: [shared[0], shared[24]], length: 2 };
            });

            const outcome = await node.execute(executeArgs(
                { matchers: [{ field: "email", weight: 0.5 }, { kind: "pattern", field: "customerNumber", pattern: "K-\\d+", weight: 0.6 }] },
                { values: ["info@example.org"], text: "K-1" },
            ));

            expect(spy).toHaveBeenCalledWith(expect.objectContaining({
                filter: { _hid: "", fields: { _hid: { $in: [shared[24]] }, email: { $eq: "info@example.org" } } },
                limit: 1,
            }));
            expect(outcome.outputs).toMatchObject({ status: "ambiguous", score: 0.8 });
            expect((outcome.outputs?.candidates as Array<{ hid: string; score: number }>).slice(0, 2)).toEqual([
                expect.objectContaining({ hid: shared[0], score: 0.8 }),
                expect.objectContaining({ hid: shared[24], score: 0.8 }),
            ]);
        });

        it("runs patterns over collapsed whitespace, so a long run cannot stall them", async () => {
            const spy = lookups({});
            const started = Date.now();

            await node.execute(executeArgs(
                { matchers: [{ kind: "pattern", field: "customerNumber", pattern: "Kundennummer\\s*:?\\s*(\\d{5})\\b" }] },
                { text: `Kundennummer${" ".repeat(200_000)}x` },
            ));

            expect(Date.now() - started).toBeLessThan(1000);
            expect(spy).not.toHaveBeenCalled();
        });

        it("fails loudly when a field went away since the workflow was saved", async () => {
            await expect(node.execute(executeArgs({ matchers: [{ field: "gone" }] }, { values: ["x"] })))
                .rejects.toThrow(/Find references node rule 1 \(Value\): findspec\/customers has no field "gone"/);
            await expect(node.execute(executeArgs({ matchers: [] }, {}))).rejects.toThrow(/Find references node has no rules/);
        });
    });
});
