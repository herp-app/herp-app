// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SidebarRail, type SidebarRailSection } from "./SidebarRail";

/**
 * @file Specs of the herp-ui SidebarRail: a closed section's content is unmounted unless the section
 * is kept mounted (then it stays in the tree, hidden); collapsed, the rail shows the strip and keeps
 * its sections in the tree, hidden, so a kept-mounted section stays mounted and does not mount again
 * when the rail opens. Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

/** Counts how often it mounts. */
const mounts = { count: 0 };
function Counted({ id }: { id: string }) {
    React.useEffect(() => {
        mounts.count += 1;
    }, []);
    return <span data-testid={id}>{id}</span>;
}

function sections(keepFields: boolean): SidebarRailSection[] {
    return [
        { id: "activity", title: "Activity", children: <span data-testid="activity">activity</span> },
        { id: "fields", title: "Fields", keepMounted: keepFields, children: <Counted id="fields" /> },
    ];
}

const byTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`);

function render(props: { keepFields: boolean; collapsed?: boolean }) {
    act(() => root.render(
        <SidebarRail sections={sections(props.keepFields)} openSection="activity" collapsed={props.collapsed} onCollapse={() => undefined} expandLabel="Expand" collapseLabel="Collapse" />,
    ));
}

describe("SidebarRail", () => {
    it("unmounts a closed section's content", () => {
        render({ keepFields: false });
        expect(byTestId("activity")).not.toBeNull();
        expect(byTestId("fields")).toBeNull();
    });

    it("keeps a kept-mounted closed section's content in the tree, hidden", () => {
        render({ keepFields: true });
        expect(byTestId("fields")).not.toBeNull();
        expect(byTestId("fields")?.closest("[hidden]")).not.toBeNull();
    });

    it("keeps a kept-mounted section mounted while collapsed and does not mount it again on opening", () => {
        mounts.count = 0;
        render({ keepFields: true });
        expect(mounts.count).toBe(1);

        render({ keepFields: true, collapsed: true });
        expect(container.querySelector("aside")?.hasAttribute("data-collapsed")).toBe(true);
        expect(byTestId("fields")).not.toBeNull();
        expect(byTestId("fields")?.closest("[hidden]")).not.toBeNull();
        // The open section of a collapsed rail is not kept: nothing of it shows or loads.
        expect(byTestId("activity")).toBeNull();

        render({ keepFields: true });
        expect(byTestId("activity")).not.toBeNull();
        expect(mounts.count).toBe(1);
    });
});
