import type { IMenu, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of a timeline entry's actions with the real MenuAction: under a host record, a
 * create form's prefill pill resolves to the entry's record (the entry publishes its own data
 * context), a navigation in the overflow menu closes it, a delete arm closes it too while its
 * confirmation stays (rendered beside the menu), and a page action offers a new tab and a split.
 */

vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
    getTranslations: () => ({}),
    reportMissingTranslationKey: () => undefined,
}));
// The navigation is reported; a delete arm puts the record into the `delete` context, as the real one does.
type NavigateOptions = { prefill?: IValues };
const go = vi.fn<(menu: IMenu, item?: IValues, options?: NavigateOptions) => void>();
vi.mock("../../app/tabs/useTabNavigate", async () => {
    const { useDataContextSet } = await import("../../app/dataContext/DataContext");
    return {
        default: () => {
            const [, setDelete] = useDataContextSet("delete");
            return {
                go: (menu: IMenu, item?: IValues, options?: NavigateOptions) => {
                    go(menu, item, options);
                    if (item && menu.action.delete) setDelete(item);
                },
            };
        },
    };
});

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { default: RecordContextPublisher } = await import("../records/RecordContextPublisher");
const { default: MenuAction } = await import("../menus/MenuAction");
const { default: TimelineEntryActions } = await import("./TimelineEntryActions");

const SCHEMA = {} as ISchema;
const HOST_HID = "Content__crm__customer.65f000000000000000000001";
const HOST: IValues = { _hid: HOST_HID, name: "ACME" };
const MAIL_HID = "Content__mail__mails.65f000000000000000000003";
const MAIL: IValues = { _hid: MAIL_HID, subject: "Offer 4711" };

function linkMenu(hid: string, label: string, prefill?: IMenu["prefill"]): IMenu {
    return { _hid: hid, type: "menu", bundle: "mail", name: label.toLowerCase(), label, prefill, action: { _hid: "", link: { _hid: "", type: "form", bundle: "mail", name: "mail" } } };
}
const REPLY = linkMenu("Menu.65f000000000000000000011", "Reply", [{ field: "inReplyTo", source: "{{context(contentId:contentId)}}" }]);
const FORWARD = linkMenu("Menu.65f000000000000000000012", "Forward");
const DELETE: IMenu = { _hid: "Menu.65f000000000000000000013", type: "menu", bundle: "mail", name: "delete", label: "Delete mail", action: { _hid: "", delete: true } };

/** The entry's actions under a host record, next to a host-level action using the same prefill. */
function renderUnderHost(actions: IMenu[]) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <DataContextProvider contextName="host">
                        <RecordContextPublisher hid={HOST_HID} values={HOST} schema={SCHEMA} />
                        <MenuAction menu={{ ...REPLY, _hid: "Menu.65f000000000000000000019", label: "Host reply" }}><span>Host reply</span></MenuAction>
                        <TimelineEntryActions actions={actions} item={MAIL} schema={SCHEMA} />
                    </DataContextProvider>
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

describe("timeline entry actions with the real MenuAction", () => {
    it("resolves a create form's prefill pill to the entry's record, not the host's", async () => {
        go.mockClear();
        renderUnderHost([REPLY]);
        fireEvent.click(await screen.findByText("Host reply"));
        expect(go).toHaveBeenLastCalledWith(expect.objectContaining({ label: "Host reply" }), undefined, { prefill: { _hid: "", inReplyTo: HOST_HID } });
        fireEvent.click(screen.getByText("Reply"));
        expect(go).toHaveBeenLastCalledWith(REPLY, MAIL, { prefill: { _hid: "", inReplyTo: MAIL_HID } });
    });

    it("closes the overflow menu on a navigation", async () => {
        go.mockClear();
        renderUnderHost([REPLY, FORWARD, DELETE]);
        fireEvent.click(await screen.findByLabelText("Actions"));
        fireEvent.click(await screen.findByText("Forward"));
        expect(go).toHaveBeenLastCalledWith(FORWARD, MAIL, { prefill: { _hid: "" } });
        await waitFor(() => expect(screen.queryByText("Forward")).toBeNull());
    });

    it("closes the overflow menu on a delete arm and keeps its confirmation", async () => {
        go.mockClear();
        renderUnderHost([REPLY, FORWARD, DELETE]);
        fireEvent.click(await screen.findByLabelText("Actions"));
        fireEvent.click(await screen.findByText("Delete mail"));
        expect(go).toHaveBeenLastCalledWith(DELETE, MAIL, { prefill: { _hid: "" } });
        // Past the menu's exit transition: the confirmation sits beside the menu, not inside it.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 500)); });
        expect(screen.getByText("Delete entry?")).toBeDefined();
        expect(screen.queryByText("Delete mail")).toBeNull();
    });

    it("offers a new tab and a split behind a page action in the overflow menu", async () => {
        renderUnderHost([REPLY, FORWARD, DELETE]);
        fireEvent.click(await screen.findByLabelText("Actions"));
        await screen.findByText("Forward");
        expect(screen.getAllByLabelText("Open in new tab").length).toBeGreaterThan(0);
        expect(screen.getAllByLabelText("Open in split").length).toBeGreaterThan(0);
    });
});
