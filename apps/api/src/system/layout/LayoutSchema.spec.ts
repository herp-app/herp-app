import type { ILayoutElement, ILayoutRegion } from "herp-types";
import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import Layout, { type ILayout } from "./Layout.js";
import LayoutSchema from "./LayoutSchema.js";
import ValidationError from "../schemas/ValidationError.js";

/**
 * @file Unit tests for the layout schema: valid and invalid layouts, nested blocks, updates of an
 * existing layout; the detail-page keys (root page areas, fieldset icon/description, strip wrapper,
 * slot presentation keys) and the sidebar rail round-trip strictly, the page-area rule, the
 * sidebar-rail rule and the slot-only `inline` layout are enforced, an update takes the sent
 * elements and tabs as they are, so cleared or shifted keys never survive, and a tab keeps its icon.
 * The schema knows the key `feature` as the protected system field right after `bundle`.
 */

describe("LayoutSchema Tests", () => {

    const test = new TestSetup();

    let schema: LayoutSchema;

    const smallLayout: ILayout = {
        _hid: "Layout.5e464570b8bb5fe826741c97",
        label: "Test",
        name: "test",
        type: "layout",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        root: {
            id: "root-region",
            layout: "stack",
            gap: "md",
            elements: [
                { slot: { id: "slot-main" } },
            ],
        },
    };

    const bigLayout: ILayout = {
        _hid: "Layout.5e464570b8bb5fe826741c97",
        label: "Test",
        name: "test",
        type: "layout",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        root: {
            id: "root-region",
            layout: "stack",
            gap: "md",
            elements: [
                {
                    heading: {
                        id: "heading-main",
                        props: { text: "Kundenstammdaten", level: 1 },
                    },
                },
                {
                    region: {
                        id: "region-name",
                        layout: "grid",
                        columns: [{ span: 6 }, { span: 6 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "slot-firstname" } },
                            { slot: { id: "slot-lastname" } },
                        ],
                    },
                },
                {
                    tabs: {
                        id: "tabs-main",
                        props: {
                            defaultTab: "tab-contact",
                            tabs: [
                                {
                                    id: "tab-contact",
                                    label: "Kontakt",
                                    region: {
                                        id: "region-contact",
                                        layout: "grid",
                                        columns: [{ span: 8 }, { span: 4 }],
                                        gap: "sm",
                                        elements: [
                                            { slot: { id: "slot-email" } },
                                            { slot: { id: "slot-phone" } },
                                        ],
                                    },
                                },
                                {
                                    id: "tab-address",
                                    label: "Adresse",
                                    region: {
                                        id: "region-address",
                                        layout: "stack",
                                        gap: "sm",
                                        elements: [
                                            {
                                                region: {
                                                    id: "region-street",
                                                    layout: "grid",
                                                    columns: [{ span: 9 }, { span: 3 }],
                                                    gap: "sm",
                                                    elements: [
                                                        { slot: { id: "slot-street" } },
                                                        { slot: { id: "slot-streetnr" } },
                                                    ],
                                                },
                                            },
                                            { slot: { id: "slot-country" } },
                                        ],
                                    },
                                },
                                {
                                    id: "tab-advanced",
                                    label: "Erweitert",
                                    region: {
                                        id: "region-advanced",
                                        layout: "stack",
                                        gap: "md",
                                        elements: [
                                            {
                                                collapse: {
                                                    id: "collapse-notes",
                                                    props: {
                                                        title: "Interne Notizen",
                                                        defaultOpen: false,
                                                        region: {
                                                            id: "region-notes",
                                                            layout: "stack",
                                                            gap: "sm",
                                                            elements: [
                                                                { slot: { id: "slot-notes" } },
                                                            ],
                                                        },
                                                    },
                                                },
                                            },
                                            { slot: { id: "slot-custom-widget" } },
                                        ],
                                    },
                                },
                            ],
                        },
                    },
                },
            ],
        },
    };

    beforeAll(async () => {
        await test.beforeAll();

        schema = new LayoutSchema();
    });

    it("should build valid data", async () => {
        const data = schema.build(smallLayout);
        expect(data).toBeInstanceOf(Layout);
        expect(data.cloneValues()).toMatchObject({
            ...smallLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });

    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: ILayout = { text2: "Test Text" };
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    it("should build nested complex layout", async () => {
        const data = schema.build(bigLayout);
        expect(data).toBeInstanceOf(Layout);
        expect(data.cloneValues()).toMatchObject({
            ...bigLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });

    it("should update a layout correctly", async () => {
        const data = schema.build(bigLayout, smallLayout);
        expect(data).toBeInstanceOf(Layout);
        expect(data.cloneValues()).toMatchObject({
            ...bigLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });

    it("should build the old layouts strictly unchanged", async () => {
        expect(schema.build(smallLayout).cloneValues()).toEqual(smallLayout);
        expect(schema.build(bigLayout).cloneValues()).toEqual(bigLayout);
    });

    const region = (id: string, elements: ILayoutElement[]): ILayoutRegion => ({ id, layout: "stack", elements });
    const withRoot = (root: ILayoutRegion): ILayout => ({ ...smallLayout, root });

    const detailPage: ILayout = withRoot({
        id: "root-region",
        layout: "stack",
        gap: "md",
        elements: [
            { pageArea: { id: "area-media", props: { area: "headerMedia", region: region("media-region", [{ slot: { id: "slot-media" } }]) } } },
            { pageArea: { id: "area-meta", props: { area: "headerMeta", region: region("meta-region", [{ slot: { id: "slot-meta", layout: "inline", gap: "sm" } }]) } } },
            {
                wrapper: {
                    id: "wrapper-facts",
                    props: {
                        variant: "strip",
                        labelPlacement: "left",
                        region: region("facts-region", [
                            { slot: { id: "slot-facts", layout: "inline", labelPlacement: "left", minColumnWidth: 120 } },
                        ]),
                    },
                },
            },
            {
                tabs: {
                    id: "tabs-main",
                    props: {
                        tabs: [{
                            id: "tab-overview",
                            label: "Overview",
                            region: region("overview-region", [{
                                fieldset: {
                                    id: "fieldset-contact",
                                    props: {
                                        label: "Contact",
                                        icon: "contact_mail",
                                        description: "How to reach the customer",
                                        region: region("contact-region", [
                                            { slot: { id: "slot-contact", layout: "grid", minColumnWidth: 240, labelPlacement: "top" } },
                                        ]),
                                    },
                                },
                            }]),
                        }],
                    },
                },
            },
        ],
    });

    it("should round-trip the detail-page keys strictly", async () => {
        expect(schema.build(detailPage).cloneValues()).toEqual(detailPage);
    });

    const withRail = (sections: Array<{ id: string; label: string; icon?: string }>, enabled = true): ILayout =>
        ({ ...detailPage, sidebarRail: { enabled, sections } });

    it("should round-trip the sidebar rail strictly", async () => {
        const layout = withRail([{ id: "timeline", label: "Activity", icon: "history" }, { id: "documents", label: "Documents" }]);
        expect(schema.build(layout).cloneValues()).toEqual(layout);
        const disabled = withRail([{ id: "timeline", label: "Activity" }], false);
        expect(schema.build(disabled).cloneValues()).toEqual(disabled);
    });

    it("should refuse the old rail page area", async () => {
        const rail = { pageArea: { id: "area-rail", props: { area: "rail", region: region("rail-region", [{ slot: { id: "slot-rail" } }]) } } } as unknown as ILayoutElement;
        expect(() => schema.build(withRoot(region("root-region", [rail])))).toThrow();
    });

    it.each<[string, Array<{ id: string; label: string }>, string, string]>([
        ["without an id", [{ id: "timeline", label: "A" }, { id: "", label: "B" }], "1", "not allowed to be empty"],
        ["used twice", [{ id: "timeline", label: "A" }, { id: "timeline", label: "B" }], "1", 'Sidebar rail section "timeline" is used more than once'],
        ["with the id of a slot of the tree", [{ id: "slot-facts", label: "A" }], "0", 'has the id of a slot of the layout'],
    ])("should refuse a sidebar rail section %s", (_kind, sections, index, message) => {
        const error = buildError(withRail(sections));
        expect(error.path).toEqual(["sidebarRail", "sections", index, "id"]);
        expect(error.message).toContain(message);
    });

    it("should replace the sidebar rail sections on update", async () => {
        const previous = withRail([{ id: "timeline", label: "Activity", icon: "history" }, { id: "documents", label: "Documents", icon: "attach_file" }]);
        const next = withRail([{ id: "documents", label: "Files" }]);
        expect(schema.build(next, previous).cloneValues().sidebarRail).toEqual({ enabled: true, sections: [{ id: "documents", label: "Files" }] });
    });

    /** Builds and returns the thrown ValidationError (fails when nothing is thrown). */
    const buildError = (layout: ILayout): ValidationError => {
        try {
            schema.build(layout);
        } catch (error) {
            expect(error).toBeInstanceOf(ValidationError);
            return error as ValidationError;
        }
        throw new Error("expected the layout to be refused");
    };

    const nestedRail: ILayoutElement = { pageArea: { id: "nested-rail", props: { area: "headerMedia", region: region("nested-region", [{ slot: { id: "slot-x" } }]) } } };

    it.each<[string, ILayoutElement, string[]]>([
        ["fieldset", { fieldset: { id: "f", props: { label: "F", region: region("f-region", [nestedRail]) } } }, ["fieldset", "props", "region"]],
        ["tab", { tabs: { id: "t", props: { tabs: [{ id: "tab", label: "Tab", region: region("t-region", [nestedRail]) }] } } }, ["tabs", "props", "tabs", "0", "region"]],
        ["wrapper", { wrapper: { id: "w", props: { region: region("w-region", [nestedRail]) } } }, ["wrapper", "props", "region"]],
        ["region", { region: region("r-region", [nestedRail]) }, ["region"]],
    ])("should refuse a page area nested in a %s", (_kind, block, segments) => {
        const error = buildError(withRoot(region("root-region", [{ slot: { id: "slot-a" } }, block])));
        expect(error.path).toEqual(["root", "elements", "1", ...segments, "elements", "0"]);
        expect(error.message).toContain("A page area may only sit at the root of a layout");
    });

    it("should refuse a second page area of the same kind", async () => {
        const rail = (id: string): ILayoutElement => ({ pageArea: { id, props: { area: "headerMedia", region: region(`${id}-region`, [{ slot: { id: `${id}-slot` } }]) } } });
        const error = buildError(withRoot(region("root-region", [rail("rail-one"), rail("rail-two")])));
        expect(error.path).toEqual(["root", "elements", "1"]);
        expect(error.message).toContain('Page area "headerMedia" is used more than once');
    });

    it("should keep no field design on a slot, the key is gone", async () => {
        const slot = { slot: { id: "slot-a", fieldDesign: "none" } } as unknown as ILayoutElement;
        const built = schema.build(withRoot(region("root-region", [slot]))).cloneValues();
        expect(built.root.elements[0]).toEqual({ slot: { id: "slot-a" } });
    });

    it("should refuse the slot-only inline layout on a region", async () => {
        const inlineRegion = { region: { id: "inline-region", layout: "inline", elements: [{ slot: { id: "slot-x" } }] } } as unknown as ILayoutElement;
        expect(() => schema.build(withRoot(region("root-region", [inlineRegion])))).toThrow();
    });

    it("should replace elements on update so cleared and shifted keys never survive", async () => {
        const previous = withRoot(region("root-region", [
            { slot: { id: "slot-a", layout: "grid", minColumnWidth: 160 } },
            { fieldset: { id: "fieldset-a", props: { label: "A", description: "Old description", icon: "star", region: region("fs-region", [{ slot: { id: "slot-b" } }]) } } },
        ]));
        const next = withRoot(region("root-region", [
            { slot: { id: "slot-new" } },
            { slot: { id: "slot-a", layout: "grid" } },
            { fieldset: { id: "fieldset-a", props: { label: "A", region: region("fs-region", [{ slot: { id: "slot-b" } }]) } } },
        ]));
        const built = schema.build(next, previous).cloneValues();
        expect(built).toEqual(next);
        expect(built.root.elements[0]).toEqual({ slot: { id: "slot-new" } });
    });

    it("should replace tabs on update", async () => {
        const tabs = (entries: Array<{ id: string; label: string }>): ILayoutElement =>
            ({ tabs: { id: "tabs", props: { tabs: entries.map(entry => ({ ...entry, region: region(`${entry.id}-region`, [{ slot: { id: `${entry.id}-slot` } }]) })) } } });
        const previous = withRoot(region("root-region", [tabs([{ id: "tab-a", label: "A" }])]));
        const next = withRoot(region("root-region", [tabs([{ id: "tab-b", label: "B" }, { id: "tab-a", label: "A" }])]));
        expect(schema.build(next, previous).cloneValues()).toEqual(next);
    });

    it("should update an existing schema", async () => {
        const data = schema.build(smallLayout);
        const data2 = data.schema.build(bigLayout);
        expect(data2).toBeInstanceOf(Layout);
        expect(data2.cloneValues()).toMatchObject({
            ...bigLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });


    it("keeps the icon of a tab through build and update", async () => {
        const withIcons = (icons: [string, string]): ILayout => ({
            ...smallLayout,
            root: {
                id: "root-region", layout: "stack", gap: "md",
                elements: [{
                    tabs: {
                        id: "tabs-main",
                        props: {
                            defaultTab: "tab-b",
                            tabs: [
                                { id: "tab-a", label: "A", icon: icons[0], region: { id: "region-a", layout: "stack", elements: [{ slot: { id: "slot-a" } }] } },
                                { id: "tab-b", label: "B", icon: icons[1], region: { id: "region-b", layout: "stack", elements: [{ slot: { id: "slot-b" } }] } },
                            ],
                        },
                    },
                }],
            },
        });
        const iconsOf = (layout: ILayout): Array<string | undefined> => {
            const first = layout.root.elements[0];
            return "tabs" in first ? first.tabs.props.tabs.map((tab) => tab.icon) : [];
        };

        const built = schema.build(withIcons(["info", "tune"]));
        expect(iconsOf(built.cloneValues() as ILayout)).toEqual(["info", "tune"]);

        const updated = schema.build(withIcons(["terminal", "menu_book"]), built.cloneValues() as ILayout);
        expect(iconsOf(updated.cloneValues() as ILayout)).toEqual(["terminal", "menu_book"]);
    });

    it("does not move the settings of a deleted slot to the next one", async () => {
        const stored: ILayout = {
            ...smallLayout,
            root: {
                id: "root-region", layout: "stack", gap: "md",
                elements: [
                    { slot: { id: "slot-a", layout: "grid", gap: "xl", align: "center" } },
                    { slot: { id: "slot-b" } },
                ],
            },
        };
        const sent: ILayout = { ...smallLayout, root: { id: "root-region", layout: "stack", gap: "md", elements: [{ slot: { id: "slot-b" } }] } };
        const data = schema.build(sent, schema.build(stored).cloneValues() as ILayout);
        expect(data.cloneValues().root.elements).toEqual([{ slot: { id: "slot-b" } }]);
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new LayoutSchema(), minimalDocumentOf("layout"));
    });

});
