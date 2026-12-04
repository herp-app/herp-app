// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { IAppPaletteEntry } from "herp-types";
import type { PalettePanelProps } from "herp-widget";
import type { LoadedAppWidget } from "../fields/appWidgets/loadAppWidgetModule";

/**
 * @file Specs of the panel of an app's palette entry: it loads the panel bundle from the entry's url
 * with the shared widget loader, and hands the panel the typed question, whether it can be seen,
 * how and when it was opened (`via`, `openedAt`), a fetch bound to the entry's app, and the host's signals (something new, close, hide, and the row
 * "Continue: …", kept for the tab under the entry's id). A bundle that cannot be loaded, and
 * a panel that fails while rendering, leave a message in place of the panel.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
const appFetch = vi.fn(async () => new Response("ok"));
vi.mock("herp-widget/runtime", () => ({ appFetch }));

const { default: AppPalettePanel } = await import("./AppPalettePanel");
const { AppWidgetLoadError } = await import("../fields/appWidgets/loadAppWidgetModule");

const ENTRY: IAppPaletteEntry = {
    id: "App.6ae000000000000000000001/ask",
    app: "App.6ae000000000000000000001",
    appName: "helper.herp.app",
    name: "ask",
    label: "Ask the helper",
    url: "/apps/helper-herp-app/ui/widgets/palette.js?v=1.0.0",
    export: "Panel",
};

/** The panel the spec loader serves: it shows what it got and uses each callback on a click. */
function Panel(props: PalettePanelProps) {
    return (
        <div>
            <span>{`Question: ${props.question}`}</span>
            <span>{props.visible ? "Visible" : "Hidden"}</span>
            <span>{`Via: ${props.via} at ${props.openedAt}`}</span>
            <button type="button" onClick={() => { void props.appFetch("/turns", { method: "POST" }); }}>Fetch</button>
            <button type="button" onClick={props.notify}>Notify</button>
            <button type="button" onClick={props.close}>Done</button>
            <button type="button" onClick={props.hide}>Hide</button>
            <button type="button" onClick={() => props.setResume("Why late?")}>Resume</button>
            <button type="button" onClick={() => props.setResume(null)}>Forget</button>
        </div>
    );
}

function loaderOf(component: LoadedAppWidget<PalettePanelProps>["Component"]) {
    const calls: Array<{ url: string; exportName?: string }> = [];
    const loader = async <P,>(url: string, exportName?: string): Promise<LoadedAppWidget<P>> => {
        calls.push({ url, exportName });
        return { Component: component as unknown as LoadedAppWidget<P>["Component"], hasDataInput: false, rendersDocument: false };
    };
    return { loader, calls };
}

afterEach(() => {
    cleanup();
    appFetch.mockClear();
    vi.restoreAllMocks();
});

describe("AppPalettePanel", () => {
    it("loads the entry's bundle and hands the panel the question, its visibility and the host's signals", async () => {
        const { loader, calls } = loaderOf(Panel);
        const notify = vi.fn();
        const close = vi.fn();
        const hide = vi.fn();

        render(<AppPalettePanel via="search" openedAt={1} entry={ENTRY} question="why?" visible notify={notify} close={close} hide={hide} loader={loader} />);

        await waitFor(() => expect(screen.getByText("Question: why?")).toBeTruthy());
        expect(calls).toEqual([{ url: ENTRY.url, exportName: "Panel" }]);
        expect(screen.getByText("Visible")).toBeTruthy();
        expect(screen.getByText("Via: search at 1")).toBeTruthy();

        act(() => { fireEvent.click(screen.getByText("Notify")); });
        act(() => { fireEvent.click(screen.getByText("Done")); });
        act(() => { fireEvent.click(screen.getByText("Hide")); });
        expect(notify).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledTimes(1);
        expect(hide).toHaveBeenCalledTimes(1);
    });

    it("binds the fetch to the entry's app", async () => {
        const { loader } = loaderOf(Panel);
        render(<AppPalettePanel via="search" openedAt={1} entry={ENTRY} question="why?" visible={false} notify={() => undefined} close={() => undefined} hide={() => undefined} loader={loader} />);
        await waitFor(() => expect(screen.getByText("Hidden")).toBeTruthy());

        act(() => { fireEvent.click(screen.getByText("Fetch")); });

        expect(appFetch).toHaveBeenCalledWith("helper.herp.app", "/turns", { method: "POST" });
    });

    it("takes the default export when the entry names none", async () => {
        const { loader, calls } = loaderOf(Panel);
        const { export: _export, ...withoutExport } = ENTRY;

        render(<AppPalettePanel via="search" openedAt={1} entry={withoutExport} question="why?" visible notify={() => undefined} close={() => undefined} hide={() => undefined} loader={loader} />);

        await waitFor(() => expect(screen.getByText("Question: why?")).toBeTruthy());
        expect(calls[0]?.exportName).toBe("default");
    });

    it("says so when the bundle cannot be loaded", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const loader = async <P,>(): Promise<LoadedAppWidget<P>> => {
            throw new AppWidgetLoadError("network", "unreachable");
        };

        render(<AppPalettePanel via="search" openedAt={1} entry={ENTRY} question="why?" visible notify={() => undefined} close={() => undefined} hide={() => undefined} loader={loader} />);

        await waitFor(() => expect(screen.getByText("The panel of this app could not be loaded.")).toBeTruthy());
    });

    it("says so when the panel fails while rendering", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const Broken = (): ReactNode => { throw new Error("boom"); };
        const { loader } = loaderOf(Broken);

        render(<AppPalettePanel via="search" openedAt={1} entry={ENTRY} question="why?" visible notify={() => undefined} close={() => undefined} hide={() => undefined} loader={loader} />);

        await waitFor(() => expect(screen.getByText("The panel of this app failed.")).toBeTruthy());
    });

    it("keeps the panel's row \"Continue\" for the tab under the entry's id, and removes it with null", async () => {
        const { readResumes } = await import("./paletteResume");
        const { loader } = loaderOf(Panel);
        render(<AppPalettePanel via="search" openedAt={1} entry={ENTRY} question="" visible notify={vi.fn()} close={vi.fn()} hide={vi.fn()} loader={loader} />);
        await waitFor(() => expect(screen.getByText("Resume")).toBeTruthy());

        act(() => { fireEvent.click(screen.getByText("Resume")); });
        expect(readResumes()).toEqual({ [ENTRY.id]: "Why late?" });

        act(() => { fireEvent.click(screen.getByText("Forget")); });
        expect(readResumes()).toEqual({});
    });
});
