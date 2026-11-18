import type { IAppNodeEndpoint, IAppReviewData } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import AppInstallReview from "../AppInstallReview";

/**
 * @file Spec of the sections of the install review other than the sidecars: permissions, the ask
 * to act as the user, the public api, ports, workflow nodes, configuration and migrations. A
 * section the app delivers nothing for is not shown, and an app that delivers nothing says so.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE_HID = "Bundle.6af000000000000000000001";
const FOREIGN_BUNDLE_HID = "Bundle.6af000000000000000000002";
const ENTITY_HID = "Entity.6af000000000000000000003";
const FIELD_HID = "Field__string.6af000000000000000000004";

const review = (values: Record<string, unknown>): IAppReviewData =>
    ({ configurations: [], migrations: [], permissions: [], ...values } as unknown as IAppReviewData);

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

beforeEach(() => {
    // The name of a bundle the app extends but does not ship is looked up: by its hid or in the
    // bundle list.
    const foreignBundle = { _hid: FOREIGN_BUNDLE_HID, type: "bundle", name: "masterdata", label: "Master data" };
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => respond(
        url.endsWith("/bundles") ? [foreignBundle] : foreignBundle,
    )) as unknown as typeof Axios.get);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderReview = (data: IAppReviewData, nodes?: Array<IAppNodeEndpoint>) => render(
    <QueryClientProvider client={queryClient}>
        <AppInstallReview data={data} nodes={nodes} />
    </QueryClientProvider>,
);

/** The table row that holds this text. */
const rowOf = (text: string): HTMLElement => screen.getByText(text).closest("tr") as HTMLElement;

describe("AppInstallReview sections", () => {
    it("says so when the app delivers nothing", () => {
        renderReview(review({}));

        expect(screen.getByText("This app does not deliver anything.")).toBeTruthy();
        expect(screen.queryByText("Following permissions")).toBeNull();
    });

    it("lists each permission with its type, the parts of its schema and its actions", () => {
        renderReview(review({ permissions: [{ type: "allow", schema: "Content__shipping", actions: ["read", "update"] }] }));

        expect(screen.getByText("Following permissions")).toBeTruthy();
        const row = rowOf("allow");
        expect(within(row).getByText("Content")).toBeTruthy();
        expect(within(row).getByText("shipping")).toBeTruthy();
        expect(within(row).getByText("read")).toBeTruthy();
        expect(within(row).getByText("update")).toBeTruthy();
        expect(screen.queryByText("Following configuration")).toBeNull();
    });

    it("warns when the app acts as the user and when it gets a public api", () => {
        renderReview(review({ actAsUser: true, publicApi: { prefix: "pdf" } }));

        expect(screen.getByText("Acting as the user")).toBeTruthy();
        expect(screen.getByText("A public api through herp Cloud")).toBeTruthy();
    });

    it("lists the ports the app asks for and whether each is required", () => {
        renderReview(review({
            manifest: { ingress: [
                { port: 445, label: "File share", description: "For the file manager" },
                { port: 8080, protocol: "udp", label: "Metrics", required: false },
            ] },
        }));

        expect(screen.getByText("Following ports it wants reachable")).toBeTruthy();
        expect(within(rowOf("File share")).getByText("445/tcp")).toBeTruthy();
        expect(within(rowOf("File share")).getByText("For the file manager")).toBeTruthy();
        expect(within(rowOf("File share")).getByText("Required")).toBeTruthy();
        expect(within(rowOf("Metrics")).getByText("8080/udp")).toBeTruthy();
        expect(within(rowOf("Metrics")).getByText("Optional")).toBeTruthy();
    });

    it("lists the workflow nodes with their label or else their path", () => {
        renderReview(review({}), [
            { path: "/node/render", label: "Render pdf", description: "Renders a document" },
            { path: "/node/merge", description: "Merges documents" },
        ] as unknown as Array<IAppNodeEndpoint>);

        expect(screen.getByText("Following workflow nodes")).toBeTruthy();
        expect(within(rowOf("Render pdf")).getByText("Renders a document")).toBeTruthy();
        expect(within(rowOf("/node/merge")).getByText("Merges documents")).toBeTruthy();
    });

    it("groups the configuration by bundle, counts the changes and marks a bundle the app does not ship", async () => {
        renderReview(review({
            configurations: [
                { _hid: BUNDLE_HID, type: "bundle", name: "shipping" },
                { _hid: ENTITY_HID, type: "entity", bundle: BUNDLE_HID, name: "parcel", label: "Parcel" },
                { _hid: FIELD_HID, type: "field", bundle: FOREIGN_BUNDLE_HID, name: "weight", label: "Weight" },
            ],
            changes: [
                { hid: BUNDLE_HID, kind: "unchanged" },
                { hid: ENTITY_HID, kind: "update" },
                { hid: FIELD_HID, kind: "create" },
            ],
        }));

        expect(screen.getByText("Following configuration")).toBeTruthy();
        expect(screen.getByText("1 new · 1 changed · 1 unchanged")).toBeTruthy();
        // Once as the name of the bundle and once as the object the app ships for it.
        expect(screen.getAllByText("shipping")).toHaveLength(2);
        expect(screen.getByText("1 changed · 1 unchanged")).toBeTruthy();
        expect(await screen.findByText("masterdata")).toBeTruthy();
        expect(screen.getAllByText("Existing bundle")).toHaveLength(1);
        // The changed object comes before the unchanged one.
        const labels = screen.getAllByText(/^(Parcel|shipping)$/).map((element) => element.textContent);
        expect(labels.indexOf("Parcel")).toBeLessThan(labels.lastIndexOf("shipping"));
        expect(screen.getByText("changed")).toBeTruthy();
        expect(screen.getByText("new")).toBeTruthy();
    });

    it("lists the migrations with the number and the short text of their operations", () => {
        renderReview(review({
            migrations: [{
                bundle: "shipping", label: "Add the weight",
                operations: [{ action: "addField", params: { entity: "parcel", name: "weight" } }],
            }],
        }));

        expect(screen.getByText("Following migrations")).toBeTruthy();
        expect(screen.getByText("Add the weight")).toBeTruthy();
        expect(screen.getByText("addField")).toBeTruthy();
        expect(screen.getByText("parcel · weight")).toBeTruthy();
    });
});
