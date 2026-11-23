// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarRail, type SidebarRailSection } from "./SidebarRail";

/**
 * @file Specs of the herp-ui SidebarRail: a closed section's content is unmounted unless the section
 * is kept mounted (then it stays in the tree, hidden); collapsed, the rail shows the strip and keeps
 * its sections in the tree, hidden, so a kept-mounted section stays mounted and does not mount again
 * when the rail opens. A section's `action` (one small control, e.g. a ⋮ menu button) sits in the
 * section's header beside the title, not inside the header's own button, and a press on it does not
 * open or close the section. Rendered with react-dom into jsdom (no Testing Library).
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

    it("puts a section's action in its header, beside the header's button and not inside it", () => {
        const onAction = vi.fn();
        const onOpen = vi.fn();
        act(() => root.render(
            <SidebarRail
                sections={[
                    { id: "edit", title: "Edit", action: <button type="button" data-testid="action" onClick={onAction}>more</button>, children: <span>form</span> },
                    { id: "activity", title: "Activity", children: <span>activity</span> },
                ]}
                openSection="edit"
                onOpenSectionChange={onOpen}
            />,
        ));
        const action = byTestId("action") as HTMLButtonElement;
        const headings = Array.from(container.querySelectorAll("h3"));
        expect(headings[0].contains(action)).toBe(true);
        // A button inside the header's own button would be invalid and would toggle the section.
        expect(action.parentElement?.closest("button")).toBeNull();
        expect(headings[0].hasAttribute("data-has-action")).toBe(true);
        expect(headings[1].hasAttribute("data-has-action")).toBe(false);
        act(() => action.click());
        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("keeps the chevrons in one column: the header's button leaves the action its room before the chevron", () => {
        // Vitest runs in the package folder; jsdom lays out nothing, so the rule is read from the stylesheet.
        const css = readFileSync(join(process.cwd(), "src/components/SidebarRail/SidebarRail.module.css"), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
        const room = /\.actionRoom\s*\{([^}]*)\}/.exec(css);
        const action = /\.action\s*\{([^}]*)\}/.exec(css);
        expect(room, "a rule for the room the action takes in the header's button").not.toBeNull();
        expect(action, "a rule for the action").not.toBeNull();
        expect((room as RegExpExecArray)[1]).toMatch(/width:\s*var\(--herp-size-control-height-small\)/);
        expect((action as RegExpExecArray)[1]).toMatch(/position:\s*absolute/);
        expect((action as RegExpExecArray)[1]).toMatch(/right:\s*calc\(var\(--herp-space-0-5\) \+ var\(--herp-space-1\) \+ var\(--herp-size-icon-md\) \+ var\(--herp-space-1\)\)/);
    });

    it("lets only the open section give way when the content is longer than the rail: a closed section keeps its header's height", () => {
        // All sections share the rail's column. If a closed one could shrink too, a long open section
        // squeezed it and its header slid under the next one. jsdom lays out nothing: read the rules.
        const css = readFileSync(join(process.cwd(), "src/components/SidebarRail/SidebarRail.module.css"), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
        const section = /\.section\s*\{([^}]*)\}/.exec(css);
        const open = /\.section\[data-open\]\s*\{([^}]*)\}/.exec(css);
        expect(section, "a rule for a section").not.toBeNull();
        expect(open, "a rule for the open section").not.toBeNull();
        expect((section as RegExpExecArray)[1]).toMatch(/flex:\s*none/);
        expect((open as RegExpExecArray)[1]).toMatch(/flex:\s*0 1 auto/);
    });
});
