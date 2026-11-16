import TestSetup from "../../../test/TestSetup.js";
import Layout, { type ILayout } from "./Layout.js";
import LayoutSchema from "./LayoutSchema.js";

/**
 * @file Unit tests for the layout schema: valid and invalid layouts, nested blocks, updates of an
 * existing layout, that an update takes the sent elements and tabs as they are, and that a tab
 * keeps its icon.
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

});
