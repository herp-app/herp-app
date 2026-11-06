import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IMenu, ITimeline, ITimelineEntry, IValues } from "herp-types";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of a timeline plug-in entry's actions: the actions of the entry's display show
 * in its header and act on the entry's own record (populated menus and hids alike), more than two
 * usable ones fold into an overflow menu, a workflow action the user may not execute is left out
 * of that count, a click on one does not reach the card's surroundings, and a display without
 * actions adds nothing.
 */

vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// The display draws the record's subject; MenuAction reports the menu and the acting record.
vi.mock("../displays/Display", () => ({
    default: ({ values }: { values: IValues }) => <span>{String(values.subject)}</span>,
}));
vi.mock("../menus/MenuAction", () => ({
    default: ({ menu, item, children }: { menu: IMenu; item?: IValues; children: ReactNode }) => (
        <div data-testid="menu-action" data-menu={String(menu._hid)} data-item={String(item?._hid ?? "")}>{children}</div>
    ),
}));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { menusAtom } = await import("../menus/MenuContext");
const { default: TimelineEntry } = await import("./TimelineRows");

const MAIL_ENTITY = "Entity.65f000000000000000000001";
const DISPLAY_HID = "Display.65f000000000000000000002";
const MAIL_HID = "Content__mail__mails.65f000000000000000000003";
const MAIL: IValues = { _hid: MAIL_HID, subject: "Offer 4711" };

function menu(hid: string, label: string, workflow: string, icon?: string): IMenu {
    return { _hid: hid, type: "menu", bundle: "mail", name: label.toLowerCase(), label, icon, action: { _hid: "", workflow: { _hid: "", workflow } } };
}
const REPLY_WORKFLOW = "Workflow.65f000000000000000000021";
const FORWARD_WORKFLOW = "Workflow.65f000000000000000000022";
const ARCHIVE_WORKFLOW = "Workflow.65f000000000000000000023";
const REPLY = menu("Menu.65f000000000000000000011", "Reply", REPLY_WORKFLOW, "reply");
const FORWARD = menu("Menu.65f000000000000000000012", "Forward", FORWARD_WORKFLOW);
const ARCHIVE = menu("Menu.65f000000000000000000013", "Archive", ARCHIVE_WORKFLOW, "archive");

/** A refused read, as axios rejects it. */
function forbidden(): Error {
    return Object.assign(new Error("Request failed with status code 403"), { response: { status: 403 } });
}

const CONFIG = {
    _hid: "Timeline.65f000000000000000000004",
    sources: { plugins: [{ entity: MAIL_ENTITY, display: DISPLAY_HID, label: "Mail", parentReferenceField: "customer", datetimeField: "sentAt" }] },
} as unknown as ITimeline;
const ENTRY: ITimelineEntry = { source: MAIL_ENTITY, hid: MAIL_HID, ts: "2026-11-03T09:00:00.000Z", data: MAIL };

function renderEntry(actions: ReadonlyArray<IMenu | string> | undefined, options: { known?: IMenu[]; onOuterClick?: () => void; forbiddenWorkflows?: string[] } = {}) {
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        if (path === `/displays/${DISPLAY_HID}`) return { _hid: DISPLAY_HID, entity: { _hid: MAIL_ENTITY, fields: {} }, layouts: [], actions };
        // A workflow action's trigger metadata: refused for the workflows the user may not execute.
        const trigger = /^\/workflows\/([^/]+)\/trigger-info\?/.exec(path);
        if (trigger) {
            expect(path).toContain(`contentId=${encodeURIComponent(MAIL_HID)}`);
            if (options.forbiddenWorkflows?.includes(trigger[1])) throw forbidden();
            return { disabled: false };
        }
        throw new Error(`unexpected request ${path}`);
    });
    // Refused reads are expected here: keep react-query from logging them.
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } }, logger: { log: () => undefined, warn: () => undefined, error: () => undefined } });
    const store = createStore();
    store.set(menusAtom, options.known ?? []);
    return render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <div onClick={options.onOuterClick}>
                        <TimelineEntry entry={ENTRY} config={CONFIG} resolveChange={() => ({ label: "" })} />
                    </div>
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

/** The acting records the rendered MenuActions were handed, by menu hid. */
function actingRecords(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const element of screen.queryAllByTestId("menu-action")) out[element.dataset.menu ?? ""] = element.dataset.item ?? "";
    return out;
}

describe("timeline plug-in entry actions", () => {
    it("renders the display's actions in the entry, each acting on the entry's record", async () => {
        renderEntry([REPLY, FORWARD]);
        await screen.findByText("Offer 4711");
        expect(screen.getByText("Reply")).toBeDefined();
        expect(screen.getByText("Forward")).toBeDefined();
        expect(actingRecords()).toEqual({ [REPLY._hid]: MAIL_HID, [FORWARD._hid]: MAIL_HID });
        expect(screen.queryByLabelText("More actions")).toBeNull();
    });

    it("resolves actions that arrive as hids against the app's menus", async () => {
        renderEntry([String(REPLY._hid), "Menu.65f000000000000000000019"], { known: [REPLY] });
        await screen.findByText("Offer 4711");
        expect(actingRecords()).toEqual({ [REPLY._hid]: MAIL_HID });
    });

    it("folds more than two actions into an overflow menu acting on the same record", async () => {
        renderEntry([REPLY, FORWARD, ARCHIVE]);
        await screen.findByText("Offer 4711");
        expect(screen.queryAllByTestId("menu-action")).toHaveLength(0);
        fireEvent.click(screen.getByLabelText("More actions"));
        await waitFor(() => expect(screen.queryAllByTestId("menu-action")).toHaveLength(3));
        expect(actingRecords()).toEqual({ [REPLY._hid]: MAIL_HID, [FORWARD._hid]: MAIL_HID, [ARCHIVE._hid]: MAIL_HID });
    });

    it("lays out only the actions the user may execute: no overflow for one usable action", async () => {
        renderEntry([REPLY, FORWARD, ARCHIVE], { forbiddenWorkflows: [FORWARD_WORKFLOW, ARCHIVE_WORKFLOW] });
        await screen.findByText("Offer 4711");
        await waitFor(() => expect(actingRecords()).toEqual({ [REPLY._hid]: MAIL_HID }));
        expect(screen.queryByLabelText("More actions")).toBeNull();
    });

    it("shows no overflow button when the user may execute none of the actions", async () => {
        renderEntry([REPLY, FORWARD, ARCHIVE], { forbiddenWorkflows: [REPLY_WORKFLOW, FORWARD_WORKFLOW, ARCHIVE_WORKFLOW] });
        await screen.findByText("Offer 4711");
        await waitFor(() => expect(screen.queryByLabelText("More actions")).toBeNull());
        expect(screen.queryAllByTestId("menu-action")).toHaveLength(0);
    });

    it("keeps a click on an action from reaching the card's surroundings", async () => {
        const onOuterClick = vi.fn();
        renderEntry([REPLY], { onOuterClick });
        fireEvent.click(await screen.findByText("Reply"));
        expect(onOuterClick).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText("Offer 4711"));
        expect(onOuterClick).toHaveBeenCalledTimes(1);
    });

    it("renders nothing extra for a display without actions", async () => {
        renderEntry(undefined, { known: [REPLY] });
        await screen.findByText("Offer 4711");
        expect(screen.queryAllByTestId("menu-action")).toHaveLength(0);
        expect(screen.queryByRole("button")).toBeNull();
    });
});
