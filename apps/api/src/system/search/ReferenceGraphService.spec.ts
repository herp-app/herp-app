import { jest } from "@jest/globals";
import type Bundle from "../bundles/Bundle.js";
import type ContentSchema from "../content/ContentSchema.js";
import type Entity from "../entities/Entity.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import Schema from "../schemas/Schema.js";
import ReferenceGraphService, { parseContentType, referenceTargets, referencesAnyContent } from "./ReferenceGraphService.js";

/**
 * @file Tests of the search reference graph: the targets of a reference field definition (lists
 * of references included), a referenceMultiple naming no type as a referrer of every content type,
 * the content type parser, and the graph built from the search-enabled entities.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

describe("ReferenceGraphService helpers", () => {
    describe("referenceTargets", () => {
        it("reads a single reference target", () => {
            expect(referenceTargets({ fieldType: "reference", reference: { type: "Content__crm__customer" } }))
                .toEqual(["Content__crm__customer"]);
        });
        it("reads multiple reference targets", () => {
            expect(referenceTargets({
                fieldType: "referenceMultiple",
                references: [{ type: "Content__crm__customer" }, { type: "Content__catalog__product" }],
            })).toEqual(["Content__crm__customer", "Content__catalog__product"]);
        });
        it("reads the targets of a list's items", () => {
            expect(referenceTargets({ fieldType: "multiple", items: { fieldType: "reference", reference: { type: "Content__crm__customer" } } }))
                .toEqual(["Content__crm__customer"]);
            expect(referenceTargets({ fieldType: "multiple", items: { fieldType: "referenceMultiple", references: [{ type: "Content__crm__customer" }] } }))
                .toEqual(["Content__crm__customer"]);
            expect(referenceTargets({ fieldType: "multiple", items: "Field__reference.60225c7f7b6d3248e45a5f01" })).toEqual([]);
        });
        it("ignores non-reference and backwards fields", () => {
            expect(referenceTargets({ fieldType: "string" })).toEqual([]);
            expect(referenceTargets({ fieldType: "referenceBackwards", reference: { type: "Content__crm__customer" } })).toEqual([]);
            expect(referenceTargets({ fieldType: "reference" })).toEqual([]);
        });
    });

    describe("referencesAnyContent", () => {
        it("holds for a referenceMultiple naming no type, alone or as a list's items", () => {
            expect(referencesAnyContent({ fieldType: "referenceMultiple" })).toBe(true);
            expect(referencesAnyContent({ fieldType: "referenceMultiple", references: [] })).toBe(true);
            expect(referencesAnyContent({ fieldType: "multiple", items: { fieldType: "referenceMultiple" } })).toBe(true);
        });
        it("does not hold once a type is named, nor for other fields", () => {
            expect(referencesAnyContent({ fieldType: "referenceMultiple", references: [{ type: "Content__crm__customer" }] })).toBe(false);
            expect(referencesAnyContent({ fieldType: "reference" })).toBe(false);
            expect(referencesAnyContent({ fieldType: "multiple", items: { fieldType: "string" } })).toBe(false);
        });
    });

    describe("parseContentType", () => {
        it("parses a content reference target", () => {
            expect(parseContentType("Content__ordermanagement__inquiry"))
                .toEqual({ bundle: "ordermanagement", entity: "inquiry" });
        });
        it("returns undefined for non-content targets", () => {
            expect(parseContentType("Entity")).toBeUndefined();
            expect(parseContentType("Bundle")).toBeUndefined();
            expect(parseContentType("Content__only")).toBeUndefined();
        });
    });
});

describe("ReferenceGraphService.build", () => {
    const anyRecord = { type: "field" as const, bundle: BUNDLE, fieldType: "referenceMultiple" as const, name: "link", label: "Link", optional: true };
    const mailSchema = new Schema("Content__mail__mails").load({
        subject: { type: "field", bundle: BUNDLE, fieldType: "string", name: "subject", label: "Subject" },
        links: { type: "field", bundle: BUNDLE, fieldType: "multiple", name: "links", label: "Links", optional: true, items: anyRecord },
        customers: {
            type: "field", bundle: BUNDLE, fieldType: "multiple", name: "customers", label: "Customers", optional: true,
            items: { type: "field", bundle: BUNDLE, fieldType: "reference", name: "customer", label: "Customer", reference: { type: "Content__crm__customers" } },
        },
    });

    beforeEach(() => {
        const entity = { bundle: "mail", name: "mails", values: { search: { enabled: true } } } as unknown as Entity;
        jest.spyOn(EntityService.getInstance(), "getEntities").mockReturnValue({ data: [entity], length: 1 } as IListResponse<Entity>);
        jest.spyOn(BundleService.getInstance(), "getBundleById").mockReturnValue({ name: "mail" } as unknown as Bundle);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName").mockReturnValue(mailSchema as unknown as ContentSchema);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("refers from a list of references to its target, and from a list naming no type to every content type", () => {
        const graph = ReferenceGraphService.getInstance();
        graph.build();

        expect(graph.referrersOf("crm", "customers")).toEqual(expect.arrayContaining([
            { bundle: "mail", entity: "mails", fieldPath: "customers" },
            { bundle: "mail", entity: "mails", fieldPath: "links" },
        ]));
        expect(graph.referrersOf("sales", "orders")).toEqual([{ bundle: "mail", entity: "mails", fieldPath: "links" }]);
        expect(graph.referrersOf("system", "assets")).toEqual([{ bundle: "mail", entity: "mails", fieldPath: "links" }]);
    });
});
