import type { IListResponse, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ViewsListView from "./ViewsListView";

/**
 * @file Tests that the view type label on the cards of the admin list of views is translated.
 * The translation mock puts "de:" in front of every text it translates.
 */

const { CONFIG } = vi.hoisted(() => ({ CONFIG: {} as Record<string, unknown> }));

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string) => {
        const data = path ? CONFIG[path] : undefined;
        return { data, isLoading: data === undefined };
    },
}));

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>de:{children}</>,
    t: (input: string) => `de:${input}`,
    useT: () => (input: string) => `de:${input}`,
}));

vi.mock("../../../../ui/section/Section", () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("../../../../ui/section/SectionHeader", () => ({ default: () => null }));
vi.mock("../../../../ui/section/SectionContent", () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("../../../../components/menus/MenuAction", () => ({ default: () => null }));
vi.mock("../../adminMenuItems", () => ({ getAdminMenu: (name: string) => ({ name }) }));
vi.mock("../../../../app/tabs/useTabNavigate", () => ({ default: () => ({ go: () => undefined }) }));

function viewOf(name: string, viewType: Record<string, unknown>): IView {
    return {
        _hid: `View.${name.padEnd(24, "0")}`,
        type: "view",
        bundle: "Bundle.6179165c20b32aa362bfba11",
        name,
        label: `Label of ${name}`,
        viewType,
    } as unknown as IView;
}

function showView(view: IView) {
    const list: IListResponse<IView> = { data: [view], length: 1 };
    CONFIG["/views"] = list;
    render(<ViewsListView />);
}

// The text of the card of a view without its label and name. Only the type label stays.
function typeLabelOf(name: string): string {
    const text = screen.getByText(name).closest("button")?.textContent ?? "";
    return text.slice(`Label of ${name}${name}`.length);
}

afterEach(() => {
    cleanup();
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
});

describe("ViewsListView translated view type label", () => {
    it.each([
        ["table", { table: { columns: [] } }, "de:Table"],
        ["kanban", { kanban: { columns: {} } }, "de:Kanban"],
        ["cardList", { cardList: { columnsCount: 4 } }, "de:Card List"],
        ["listDetail", { listDetail: {} }, "de:List and detail"],
    ])("translates the label of a %s view", (name, viewType, expected) => {
        showView(viewOf(name, viewType));
        expect(typeLabelOf(name)).toBe(expected);
    });

    it("shows the dash for a view without a view type as it is", () => {
        showView(viewOf("empty", {}));
        expect(typeLabelOf("empty")).toBe("—");
    });
});
