import TestSetup from "../../../test/TestSetup.js";
import Layout, { type ILayout } from "./Layout.js";
import LayoutSchema from "./LayoutSchema.js";
describe("LayoutSchema Tests", () => {

    const test = new TestSetup();

    let schema: LayoutSchema;

    const smallLayout: ILayout = {
        _hid: "Layout.5e464570b8bb5fe826741c97",
        label: "Test",
        name: "test",
        type: "layout",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        rows: [
            {
                columns: [
                    {
                        size: 5,
                        content: {
                            region: {
                                name: "top",
                            }
                        }
                    },
                    {
                        content: {
                            region: {
                                name: "top",
                            },
                        }
                    },
                ]
            }
        ]
    };

    const bigLayout: ILayout = {
        _hid: "Layout.5e464570b8bb5fe826741c97",
        label: "Test",
        name: "test",
        type: "layout",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        rows: [
            {
                columns: [
                    {
                        size: 5,
                        content: {
                            region: {
                                name: "top_left",
                            }
                        }
                    },
                    {
                        content: {
                            region: {
                                name: "top_right",
                            }
                        }
                    },
                ]
            },
            {
                columns: [
                    {
                        content: {
                            rows: [
                                {
                                    columns: [
                                        {
                                            size: 6,
                                            content: {
                                                region: {
                                                    name: "second_left",
                                                }
                                            }
                                        },
                                        {
                                            size: 6,
                                            content: {
                                                region: {
                                                    name: "second_right",
                                                }
                                            }
                                        },
                                    ]
                                },
                                {
                                    columns: [
                                        {
                                            size: 12,
                                            content: {
                                                rows: [
                                                    {
                                                        columns: [
                                                            {
                                                                size: 6,
                                                                content: {
                                                                    region: {
                                                                        name: "third_left",
                                                                    }
                                                                }
                                                            },
                                                            {
                                                                size: 6,
                                                                content: {
                                                                    region: {
                                                                        name: "third_right",
                                                                    }
                                                                }
                                                            },
                                                        ]
                                                    },
                                                ]
                                            }
                                        }
                                    ]
                                }
                            ],
                        }
                    },
                ]
            }
        ]
    };

    beforeAll(async () => {
        await test.beforeAll();

        schema  = new LayoutSchema();
    });
    
    it("should build valid data", async () => {
        

        const data = schema.build(smallLayout);
        expect(data).toBeInstanceOf(Layout);
        expect(data.getValuesSave()).toMatchObject({
            ...smallLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: ILayout = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    it("should build nested complex layout", async () => {
        const data = schema.build(bigLayout);
        expect(data).toBeInstanceOf(Layout);
        expect(data.getValuesSave()).toMatchObject({
            ...bigLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });

    it("should update a layout correctly", async () => {
        const data = schema.build(bigLayout, smallLayout);
        expect(data).toBeInstanceOf(Layout);
        expect(data.getValuesSave()).toMatchObject({
            ...bigLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });

    it("should update an existing schema", async () => {
        const data = schema.build(smallLayout);
        const data2 = data.schema.build(bigLayout);
        expect(data2).toBeInstanceOf(Layout);
        expect(data2.getValuesSave()).toMatchObject({
            ...bigLayout,
            _hid: "Layout.5e464570b8bb5fe826741c97",
        });
    });

});
