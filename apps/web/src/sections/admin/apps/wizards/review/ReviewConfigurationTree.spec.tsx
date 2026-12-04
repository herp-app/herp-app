import type { IConfigChange } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { chipTextsOf } from "../../../../../../test/util/chips";
import { render, screen, within } from "../../../../../../test/util/test-utils";
import ReviewConfigurationTree from "./ReviewConfigurationTree";
import { type AppConfiguration, changesOf, groupByBundle } from "./reviewConfiguration";

/**
 * @file Spec of the configuration tree of the install review with an owner and a feature's dock
 * that share one hid. The top line counts each document once, and each row shows the kind and
 * the dock state of its own document: only the dock gets the "adds entries" chip and the line
 * that says what it adds. Given the names of the features, a row a feature delivers also gets a
 * chip with its feature's name, and a core row gets no further chip. Without them no row shows a
 * feature.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The bundle is not shipped, so its name comes from the bundle directory.
vi.mock("../../../../../utils/useBundleDirectory", () => ({
    default: () => ({ ready: true, nameOf: () => "shipping", strictNameOf: () => "shipping" }),
}));

const BUNDLE_HID = "Bundle.6b0eab277d32f7781382d3b6";
const FORM_HID = "Form.6b0eab27ac80cbd86d10f193";
const FEATURE_HID = "Feature.6b0eab279f3bb0487d62b3a8";
const LAYOUT_HID = "Layout.6b0eab589ed50ceeb3550256";

const coreForm: AppConfiguration = { _hid: FORM_HID, type: "form", bundle: BUNDLE_HID, name: "parcelForm", label: "Parcel form", layouts: [] };
const featureDock: AppConfiguration = {
    _hid: FORM_HID, type: "form", bundle: BUNDLE_HID, name: "parcelForm", feature: FEATURE_HID,
    layouts: [{ layout: LAYOUT_HID, slots: [] }],
};

const renderTree = (configurations: Array<AppConfiguration>, changes: Array<IConfigChange>, featureLabelOf?: (hid: string) => string) => render(
    <ReviewConfigurationTree bundles={groupByBundle(configurations)} changes={changesOf(configurations, changes)} featureLabelOf={featureLabelOf} />,
);

/** The changes of the owner and the dock: the core creates the form, the feature docks into it. */
const ownerAndDock: Array<IConfigChange> = [
    { hid: FORM_HID, kind: "create" },
    { hid: FORM_HID, kind: "update", dock: true, feature: FEATURE_HID },
];

/** The name of the feature by its hid, as the review answer gives it. */
const invoicingLabel = (hid: string): string => (hid === FEATURE_HID ? "Invoicing" : hid);

/** The list row that holds this text. */
const rowOf = (text: string): HTMLElement => screen.getByText(text).closest("li") as HTMLElement;

describe("ReviewConfigurationTree", () => {
    it("counts and shows an owner and a feature's dock with one hid as two documents", () => {
        renderTree([coreForm, featureDock], [
            { hid: FORM_HID, kind: "create" },
            { hid: FORM_HID, kind: "update", dock: true, feature: FEATURE_HID },
        ]);

        // Once as the top line and once as the summary of the bundle node.
        expect(screen.getAllByText("1 new · 1 changed")).toHaveLength(2);

        // Only the dock has the "adds entries" chip, and the owner keeps its own "new" chip.
        expect(screen.getAllByText("adds entries")).toHaveLength(1);
        const coreRow = rowOf("new");
        const dockRow = rowOf("adds entries");
        expect(coreRow).not.toBe(dockRow);
        expect(within(coreRow).getByText("Parcel form")).toBeTruthy();
        expect(within(coreRow).queryByText("Adds entries to: layouts")).toBeNull();
        expect(within(dockRow).getByText("Adds entries to: layouts")).toBeTruthy();
    });

    it("gives the row a feature delivers a chip with the feature's name, and the core row none", () => {
        renderTree([coreForm, featureDock], ownerAndDock, invoicingLabel);

        expect(chipTextsOf(rowOf("adds entries"))).toEqual(["Invoicing", "adds entries", "form"]);
        expect(chipTextsOf(rowOf("new"))).toEqual(["new", "form"]);
        expect(screen.getAllByText("Invoicing")).toHaveLength(1);
    });

    it("shows no feature on any row without the names of the features", () => {
        renderTree([coreForm, featureDock], ownerAndDock);

        expect(chipTextsOf(rowOf("adds entries"))).toEqual(["adds entries", "form"]);
        expect(chipTextsOf(rowOf("new"))).toEqual(["new", "form"]);
    });
});
