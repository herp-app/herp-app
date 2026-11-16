import type { ILayoutTabsData } from "herp-types";
import { useEffect } from "react";
import { useSetAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "../../../test/util/test-utils";
import FormErrorCounter from "../forms/FormErrorCounter";
import { addPathAtom, FormLayoutFormInfoProvider } from "./LayoutFormInfoContext";
import LayoutTabs from "./LayoutTabs";

/**
 * @file Spec of the tabs element of a layout in a form. A field tells its layout container its
 * path when it mounts, and the tabs pass the path on to the container around them. An error badge
 * of an outer container (a fieldset around the tabs, for example) counts the errors of these
 * paths. So by default every tab stays mounted, and the badge also counts an error in a tab the
 * user never opened. A layout made in code can set `onlyActivePanel`, then a closed tab is not
 * mounted at all.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

/** The paths that have an error in this spec. */
const ERROR_PATHS = ["street"];

vi.mock("../forms/formContext/FormContext", () => ({
    useFormErrorCount: (paths: Array<string>) => paths.filter((path) => ERROR_PATHS.includes(path)).length,
}));

/** Registers its path with its layout container on mount, like a form field does. */
function FakeField({ path }: { path: string }) {
    const addPath = useSetAtom(addPathAtom);
    useEffect(() => {
        addPath(path);
    }, [addPath, path]);
    return <span>{`field ${path}`}</span>;
}

const tabsData = (onlyActivePanel?: boolean): ILayoutTabsData => ({
    id: "tabs",
    props: {
        onlyActivePanel,
        tabs: [
            { id: "main", label: "Main", region: { id: "mainTab", layout: "stack", elements: [{ slot: { id: "name" } }] } },
            { id: "address", label: "Address", region: { id: "addressTab", layout: "stack", elements: [{ slot: { id: "street" } }] } },
        ],
    },
});

const slotMap = new Map([
    ["name", <FakeField key="name" path="name" />],
    ["street", <FakeField key="street" path="street" />],
]);

/** An outer container with its own error badge around the tabs. */
const outer = (data: ILayoutTabsData) => (
    <FormLayoutFormInfoProvider>
        <div data-testid="outer-badge"><FormErrorCounter /></div>
        <LayoutTabs data={data} slotMap={slotMap} />
    </FormLayoutFormInfoProvider>
);

describe("LayoutTabs", () => {
    it("lets an outer error badge count an error in a tab that was never opened", async () => {
        render(outer(tabsData()));
        expect(screen.getByRole("tab", { name: "Main" }).getAttribute("aria-selected")).toBe("true");

        const badge = screen.getByTestId("outer-badge");
        await waitFor(() => expect(badge.textContent).toBe("1"));
    });

    it("does not mount a closed tab with onlyActivePanel", () => {
        render(outer(tabsData(true)));
        expect(screen.getByText("field name")).toBeTruthy();
        expect(screen.queryByText("field street")).toBeNull();
    });
});
