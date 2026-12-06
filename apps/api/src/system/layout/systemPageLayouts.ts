import { SIDEBAR_RAIL_TIMELINE_SLOT } from "herp-types";
import type { ILayout } from "./Layout.js";

/**
 * @file The built-in page types: layouts of typical herp pages that configurations use instead of
 * building their own frame, so every installation looks alike.
 * Structure only, no domain: the area names (slots) are what a form, display or dashboard places
 * into.
 * - `record_simple`: a simple record page — the chips under the title (`header-chips`), one
 *   "Details" card (`details`, the host's label placement, lines between rows) and the sidebar rail
 *   with the record's workflow actions first, then the activity; empty sections and an empty header
 *   take no room.
 * - `record_card`: a record as a card (search result, a card of a board or a list): `title` as a
 *   line, a `subtitle` below it (a short description), `chips` as a line, `facts` as many columns as
 *   fit, `footer` as a line.
 * - `record_row`: a record as a row (a search row, an entry of the activity rail): `title` and
 *   `meta` as lines, optional `details` below.
 * - `record_embedded`: a record inside another page or a dialog (a reference display, a modal):
 *   its name or number as a line (`title`), a key-facts strip (`facts`) and the fields below (`main`).
 * - `record_detail`: a record's detail page: media and chips in the page header (`header-media`,
 *   `header-chips`), a key-facts strip (`facts`), then a wide column (`main`) and a narrow one (`side`)
 *   for the cards the page places itself (container placements, each card holding its fields), and
 *   the sidebar rail like the simple page.
 * Only the two record pages have a sidebar rail; the others always sit inside another page or a
 * dialog, where no rail is offered.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** The rail section of the record's workflow actions (a `workflowActions` placement goes here). */
export const SIDEBAR_RAIL_ACTIONS_SLOT = "actions";

export const SYSTEM_PAGE_LAYOUTS: ReadonlyArray<ILayout> = [
    {
        _hid: "Layout.6b06ea67dea5c4f5e2d85116",
        type: "layout",
        bundle: SYSTEM_BUNDLE,
        name: "record_simple",
        label: "Simple record page",
        description: "One details card with the chips under the title, the workflow actions and the activity in the sidebar rail",
        template: true,
        root: {
            id: "root",
            layout: "stack",
            gap: "md",
            elements: [
                {
                    pageArea: {
                        id: "header-meta",
                        props: {
                            area: "headerMeta",
                            region: {
                                id: "region-header-meta",
                                layout: "stack",
                                gap: "xs",
                                elements: [
                                    { slot: { id: "header-chips", layout: "inline" } },
                                ],
                            },
                        },
                    },
                },
                {
                    fieldset: {
                        id: "fieldset-details",
                        props: {
                            label: "Details",
                            icon: "description",
                            variant: "card",
                            region: {
                                id: "region-details",
                                layout: "stack",
                                elements: [
                                    { slot: { id: "details" } },
                                ],
                            },
                        },
                    },
                },
            ],
        },
        sidebarRail: {
            enabled: true,
            sections: [
                { id: SIDEBAR_RAIL_ACTIONS_SLOT, label: "Actions", icon: "bolt" },
                { id: SIDEBAR_RAIL_TIMELINE_SLOT, label: "Activity", icon: "history" },
            ],
        },
    } as ILayout,
    {
        _hid: "Layout.6b06ea678ecf6a03751e9a03",
        type: "layout",
        bundle: SYSTEM_BUNDLE,
        name: "record_card",
        label: "Record card",
        description: "A record as a card: title, subtitle, chips, facts in as many columns as fit, footer",
        template: true,
        root: {
            id: "root",
            layout: "stack",
            gap: "xs",
            elements: [
                { slot: { id: "title", layout: "inline", gap: "sm" } },
                { slot: { id: "subtitle" } },
                { slot: { id: "chips", layout: "inline", gap: "xs" } },
                { slot: { id: "facts", layout: "grid", minColumnWidth: 140, gap: "sm" } },
                { slot: { id: "footer", layout: "inline", gap: "sm" } },
            ],
        },
    } as ILayout,
    {
        _hid: "Layout.6b06ea67ec14a7bf6e965f55",
        type: "layout",
        bundle: SYSTEM_BUNDLE,
        name: "record_row",
        label: "Record row",
        description: "A record as a row: title and meta as lines, optional details below",
        template: true,
        root: {
            id: "root",
            layout: "stack",
            gap: "xs",
            elements: [
                { slot: { id: "title", layout: "inline", gap: "sm" } },
                { slot: { id: "meta", layout: "inline", gap: "sm" } },
                { slot: { id: "details" } },
            ],
        },
    } as ILayout,
    {
        _hid: "Layout.6b06ea67dc068f1de7583e1d",
        type: "layout",
        bundle: SYSTEM_BUNDLE,
        name: "record_embedded",
        label: "Embedded record",
        description: "A record inside another page or a dialog: a title line, a key-facts strip and the fields below",
        template: true,
        root: {
            id: "root",
            layout: "stack",
            gap: "sm",
            elements: [
                { slot: { id: "title", layout: "inline", gap: "sm" } },
                {
                    wrapper: {
                        id: "key-facts",
                        props: {
                            variant: "strip",
                            region: {
                                id: "region-facts",
                                layout: "stack",
                                elements: [
                                    { slot: { id: "facts", layout: "grid", gap: "none", minColumnWidth: 160 } },
                                ],
                            },
                        },
                    },
                },
                { slot: { id: "main" } },
            ],
        },
    } as ILayout,
    {
        _hid: "Layout.6b15d7c1acea57090e1684e0",
        type: "layout",
        bundle: SYSTEM_BUNDLE,
        name: "record_detail",
        label: "Detail page",
        description: "A record's detail page: header media and chips, a key-facts strip, cards in a wide and a narrow column, the workflow actions and the activity in the sidebar rail",
        template: true,
        root: {
            id: "root",
            layout: "stack",
            gap: "md",
            elements: [
                {
                    pageArea: {
                        id: "header-media",
                        props: {
                            area: "headerMedia",
                            region: {
                                id: "region-header-media",
                                layout: "stack",
                                elements: [
                                    { slot: { id: "header-media" } },
                                ],
                            },
                        },
                    },
                },
                {
                    pageArea: {
                        id: "header-meta",
                        props: {
                            area: "headerMeta",
                            region: {
                                id: "region-header-meta",
                                layout: "stack",
                                gap: "xs",
                                elements: [
                                    { slot: { id: "header-chips", layout: "inline" } },
                                ],
                            },
                        },
                    },
                },
                {
                    wrapper: {
                        id: "key-facts",
                        props: {
                            variant: "strip",
                            region: {
                                id: "region-facts",
                                layout: "stack",
                                elements: [
                                    { slot: { id: "facts", layout: "grid", gap: "none", minColumnWidth: 160 } },
                                ],
                            },
                        },
                    },
                },
                {
                    region: {
                        id: "region-columns",
                        layout: "grid",
                        columns: [{ span: 8 }, { span: 4 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "main", gap: "sm" } },
                            { slot: { id: "side", gap: "sm" } },
                        ],
                    },
                },
            ],
        },
        sidebarRail: {
            enabled: true,
            sections: [
                { id: SIDEBAR_RAIL_ACTIONS_SLOT, label: "Actions", icon: "bolt" },
                { id: SIDEBAR_RAIL_TIMELINE_SLOT, label: "Activity", icon: "history" },
            ],
        },
    } as ILayout,
];
