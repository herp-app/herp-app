import type { IAppMigration, IAppNodeEndpoint, IAppReviewData, IParsedAppRelease, IPermission } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chipTextsOf } from "../../../../../test/util/chips";
import { render, screen, within } from "../../../../../test/util/test-utils";
import { mockAppApi } from "../../../../../test/util/appApiMock";
import {
    DELETED_F, DEPOT, DEPOT_APP_ID, INVOICING, MASTERDATA, SAFETY_APP_ID, coActivationOf, depotReviewFor, requirementOf, reviewOf,
} from "../../../../../test/util/appReviewFixtures";
import AppInstallReview from "./AppInstallReview";

/**
 * @file Spec of the parts of the install review that features and requirements bring. What a run
 * switches on in other apps and what the cores of the package require come after the release
 * notes and before the permissions, whenever the answer carries them, also without features, and
 * they count as something delivered. A row of the configuration a feature delivers names its
 * feature, and a migration of a feature that is marked deleted says why it runs. In activation
 * mode the review shows only the other apps, the requirements, the configuration and the
 * migrations, never the release notes or what the manifest asks for, and an answer without any of
 * those four delivers nothing. A package without features, requirements and other apps shows none
 * of these sections.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// Every bundle in these answers ships its bundle yml, so the directory is never asked.
vi.mock("../../../../utils/useBundleDirectory", () => ({
    default: () => ({ ready: true, nameOf: () => undefined, strictNameOf: () => undefined }),
}));

afterEach(() => {
    vi.restoreAllMocks();
});

const renderReview = (data: IAppReviewData, activation?: boolean, nodes?: Array<IAppNodeEndpoint>) => {
    mockAppApi({});
    return render(<AppInstallReview data={data} activation={activation} nodes={nodes} />);
};

/** The notes of the version an update brings. */
const RELEASE_NOTES: Array<IParsedAppRelease> = [{ version: "1.1.0", title: "Invoices", breaking: false, attributes: {}, body: "Invoices for shipments." }];

/** A permission the app asks for. */
const PERMISSION: Omit<IPermission, "_hid"> = { label: "Shipments", type: "allow", schema: "Content__shipping", actions: ["read"] };

/**
 * What the manifest asks for besides the configuration, with the release notes: permissions, what
 * every user gets, a sidecar, a port, a public api, acting as the user.
 */
const MANIFEST_PARTS: Partial<IAppReviewData> = {
    releaseNotes: RELEASE_NOTES,
    permissions: [PERMISSION],
    userRolePermissions: [PERMISSION],
    sidecars: [{ name: "gotenberg", label: "Gotenberg", image: "gotenberg/gotenberg:8.5.0" }],
    manifest: { name: "depot", label: "Depot", bundle: "depot", hid: DEPOT_APP_ID, version: "1.1.0", ingress: [{ port: 445, label: "File share" }] },
    publicApi: { prefix: "depot" },
    actAsUser: true,
};

/** A workflow node the app serves. */
const NODES: Array<IAppNodeEndpoint> = [{ path: "/node/invoice", label: "Write invoice" }];

/** The headings of the release notes and the manifest sections. */
const MANIFEST_HEADINGS = [
    "What the app says about this",
    "Following permissions",
    "Every user gets these permissions",
    "Following workflow nodes",
    "Following sidecars",
    "Following ports it wants reachable",
    "A public api through herp Cloud",
    "Acting as the user",
];

/** Whether `first` comes before `second` in the document. */
const comesBefore = (first: HTMLElement, second: HTMLElement): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** A migration of the marked deleted Archive feature of Depot. */
const ARCHIVE_MIGRATION: IAppMigration = {
    bundle: "depot",
    version: "1.1.0",
    label: "Move the archive date",
    feature: DELETED_F,
    operations: [{ action: "renameField", params: { entity: "shipment", name: "archivedOn" } }],
};

describe("AppInstallReview with features and requirements", () => {
    it("shows no requirements and no other apps for a package without them", () => {
        renderReview(reviewOf({ permissions: [PERMISSION] }));

        expect(screen.getByText("Following permissions")).toBeTruthy();
        expect(screen.queryByText("Requirements")).toBeNull();
        expect(screen.queryByText("Also switches on in other apps")).toBeNull();
        expect(screen.queryByText("Features")).toBeNull();
    });

    it("puts the other apps after the release notes, then the requirements, then the permissions", () => {
        renderReview({
            ...depotReviewFor([INVOICING]),
            version: "1.1.0",
            installedVersion: "1.0.0",
            releaseNotes: RELEASE_NOTES,
            permissions: [PERMISSION],
        });

        const order = ["What the app says about this", "Also switches on in other apps", "Requirements", "Following permissions"]
            .map((heading) => screen.getByText(heading));
        order.slice(1).forEach((heading, index) => expect(comesBefore(order[index], heading)).toBe(true));
        // The features are not part of the review: the wizards show them above it.
        expect(screen.queryByText("Features")).toBeNull();
        expect(screen.queryByRole("checkbox")).toBeNull();
    });

    it("shows the requirements of a package that delivers nothing else, and does not say that it delivers nothing", () => {
        renderReview(reviewOf({
            requirements: [{ bundle: DEPOT, requires: [requirementOf({ bundle: MASTERDATA, label: "Masterdata" })] }],
        }));

        expect(screen.getByText("Requirements")).toBeTruthy();
        expect(screen.getByText("Needs Masterdata · installed")).toBeTruthy();
        expect(screen.queryByText("This app does not deliver anything.")).toBeNull();
    });

    it("counts what a run switches on in another app as something delivered", () => {
        renderReview(reviewOf({ alsoActivates: [coActivationOf({ app: SAFETY_APP_ID, label: "Safety net", version: "1.4.0" })] }));

        expect(screen.getByText("Also switches on in other apps")).toBeTruthy();
        expect(screen.queryByText("This app does not deliver anything.")).toBeNull();
    });

    it("shows only the other apps, the requirements, the configuration and the migrations in activation mode", () => {
        renderReview({ ...depotReviewFor([INVOICING]), ...MANIFEST_PARTS, migrations: [ARCHIVE_MIGRATION] }, true, NODES);

        for (const heading of MANIFEST_HEADINGS) {
            expect(screen.queryByText(heading)).toBeNull();
        }
        expect(screen.getByText("Also switches on in other apps")).toBeTruthy();
        expect(screen.getByText("Requirements")).toBeTruthy();
        // Once for Depot and once for Safety net.
        expect(screen.getAllByText("Following configuration")).toHaveLength(2);
        expect(screen.getByText("Following migrations")).toBeTruthy();
    });

    it("says that an activation delivers nothing when its answer carries only what the manifest asks for", () => {
        renderReview(reviewOf(MANIFEST_PARTS), true, NODES);

        expect(screen.getByText("This app does not deliver anything.")).toBeTruthy();
        expect(screen.queryByText("Following permissions")).toBeNull();
    });

    it("shows every manifest section outside activation mode", () => {
        renderReview({ ...depotReviewFor([INVOICING]), ...MANIFEST_PARTS }, false, NODES);

        for (const heading of MANIFEST_HEADINGS) {
            expect(screen.getByText(heading)).toBeTruthy();
        }
    });

    it("names the feature of a configuration row, and says why the migration of a marked deleted feature runs", () => {
        renderReview({ ...depotReviewFor([INVOICING]), migrations: [ARCHIVE_MIGRATION] });

        const ledgerRow = screen.getByText("Ledger number").closest("li") as HTMLElement;
        expect(within(ledgerRow).getByText("Ledger")).toBeTruthy();
        const coreRow = screen.getByText("Shipment").closest("li") as HTMLElement;
        expect(chipTextsOf(coreRow)).toEqual(["new", "entity"]);

        const migration = screen.getByText("Move the archive date").closest("li") as HTMLElement;
        expect(within(migration).getByText("Archive")).toBeTruthy();
        expect(within(migration).getByText("Marked deleted, but its objects are still here: their migrations run, nothing else of it is delivered.")).toBeTruthy();
    });
});
