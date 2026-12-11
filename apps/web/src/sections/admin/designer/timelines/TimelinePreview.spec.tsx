import type { QueryFunctionContext } from "@tanstack/react-query";
import type { ITimeline } from "herp-types";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";

/**
 * @file Spec of the preview pane of the timeline designer. It lists example records of the
 * timeline's target entity. The entity keeps its bundle as a hid, so the list path takes the
 * bundle name from the bundle list. The first record is picked once the list is there, and the
 * record picker shows the chosen record by its label.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// The runtime timeline is not under test, only the record list of the preview.
vi.mock("../../../../components/timeline/LayoutTimeline", () => ({ default: () => null }));

const { TimelinePreview } = await import("./TimelineDesigner");

const TIMELINE_HID = "Timeline.65f000000000000000000301";
const ENTITY_HID = "Entity.65f000000000000000000302";
const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const RECORD_HID = "Content__ordermanagement__inquiry.65f000000000000000000303";
const BUNDLE = { _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" };
const OTHER_BUNDLE = { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" };

function serve() {
    const requests: string[] = [];
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        requests.push(path);
        if (path === `/entities/${ENTITY_HID}`) return { _hid: ENTITY_HID, type: "entity", name: "inquiry", bundle: BUNDLE_HID, fields: {} };
        // The bundle name comes from the bundle itself or from the bundle list.
        if (path === `/bundles/${BUNDLE_HID}`) return BUNDLE;
        if (path === "/bundles") return [OTHER_BUNDLE, BUNDLE];
        if (path === "/content/ordermanagement/inquiry") return { data: [{ _hid: RECORD_HID, label: "First inquiry" }], length: 1 };
        throw new Error(`unexpected request ${path}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

describe("TimelinePreview", () => {
    it("lists the records of the target entity under its bundle name and picks the first one", async () => {
        const { client, requests } = serve();
        const timeline = { _hid: TIMELINE_HID, type: "timeline", target: ENTITY_HID, sources: {} } as unknown as ITimeline;
        const onContentIdChange = vi.fn<(id: string) => void>();
        render(
            <QueryClientProvider client={client}>
                <Provider>
                    <TimelinePreview
                        hid={TIMELINE_HID}
                        timeline={timeline}
                        contentId=""
                        onContentIdChange={onContentIdChange}
                        configOverride={timeline}
                    />
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(onContentIdChange).toHaveBeenCalledWith(RECORD_HID));
        expect(requests.filter((path) => path.startsWith("/content/"))).toEqual(["/content/ordermanagement/inquiry"]);
    });

    it("shows the chosen record by its label in the record picker", async () => {
        const { client } = serve();
        const timeline = { _hid: TIMELINE_HID, type: "timeline", target: ENTITY_HID, sources: {} } as unknown as ITimeline;
        const { getByRole } = render(
            <QueryClientProvider client={client}>
                <Provider>
                    <TimelinePreview
                        hid={TIMELINE_HID}
                        timeline={timeline}
                        contentId={RECORD_HID}
                        onContentIdChange={vi.fn()}
                        configOverride={timeline}
                    />
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(getByRole("combobox", { name: "Preview record" }).textContent).toContain("First inquiry"));
    });
});
