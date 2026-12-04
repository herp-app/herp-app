import type { IAppInstallRun, IAppInstallStep } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "../../../../../test/util/test-utils";
import AppInstallProgress from "./AppInstallProgress";

/**
 * @file Spec of the live view of a run (install, update, uninstall, core update, activation). It
 * reads the run document `appInstall/<appId>`. Until a run is there it shows a spinner with its
 * placeholder ("Installing…" when none is given). With `since` it shows only a run that started
 * at that time or later, so the last run of the app does not show as the new one. A run shows each
 * step with its translated label and its time, or its error, the log, and, while configuration is
 * applied, how many operations of how many went through. Once the caller says its run is over
 * (`running` false) and no run of its own is there, it shows nothing: the request was refused
 * before the run wrote anything, so there is nothing to wait for.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

/** The run document the hook answers, and the options it was asked with. */
const shared: { document?: IAppInstallRun; calls: Array<{ namespace?: string; enabled?: boolean }> } = { calls: [] };

vi.mock("../../../../utils/useSharedDocument", () => ({
    useSharedDocument: (options: { namespace?: string; enabled?: boolean }) => {
        shared.calls.push(options);
        return { document: shared.document, updateDocument: () => undefined };
    },
}));

const APP_ID = "App.6af985b88aca89115f880039";
const STARTED = 1_764_000_000_000;

const step = (parts: Partial<IAppInstallStep> & Pick<IAppInstallStep, "key" | "label">): IAppInstallStep => ({ status: "pending", ...parts });

/** A run of the app that started at STARTED: validation done, configuration failed, the rest pending. */
const RUN: IAppInstallRun = {
    appHid: APP_ID,
    appName: "depot",
    status: "failed",
    startedAt: STARTED,
    steps: [
        step({ key: "validation", label: "Validation", status: "done", startedAt: STARTED, endedAt: STARTED + 1500 }),
        step({ key: "configuration", label: "Configuration", status: "failed", startedAt: STARTED + 1500, endedAt: STARTED + 2000, error: "Field \"sku\" is missing" }),
        step({ key: "container", label: "Container" }),
    ],
    operations: { total: 10, done: 3, failed: 1 },
    log: [
        { at: STARTED, level: "info", message: "Checked 12 configurations" },
        { at: STARTED + 2000, level: "error", message: "Applying Field.sku failed" },
    ],
    error: "Field \"sku\" is missing",
};

beforeEach(() => {
    shared.document = undefined;
    shared.calls.length = 0;
    // jsdom has no layout, so it has no scrollIntoView. The view follows the newest log line with it.
    HTMLElement.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
    vi.clearAllMocks();
});

describe("AppInstallProgress", () => {
    it("reads the run document of the app", () => {
        render(<AppInstallProgress appId={APP_ID} />);
        expect(shared.calls.at(-1)).toMatchObject({ namespace: `/appInstall/${APP_ID}`, enabled: true });

        render(<AppInstallProgress appId={APP_ID} enabled={false} />);
        expect(shared.calls.at(-1)).toMatchObject({ namespace: `/appInstall/${APP_ID}`, enabled: false });
    });

    it("shows a spinner with its placeholder until the run document is there", () => {
        const { rerender } = render(<AppInstallProgress appId={APP_ID} />);
        expect(screen.getByRole("progressbar")).toBeTruthy();
        expect(screen.getByText("Installing…")).toBeTruthy();

        rerender(<AppInstallProgress appId={APP_ID} placeholder="Switching on…" />);
        expect(screen.getByText("Switching on…")).toBeTruthy();
        expect(screen.queryByText("Installing…")).toBeNull();
    });

    it("shows only a run that started at `since` or later", () => {
        shared.document = RUN;
        const { rerender } = render(<AppInstallProgress appId={APP_ID} since={STARTED + 1} placeholder="Switching on…" />);
        expect(screen.getByText("Switching on…")).toBeTruthy();
        expect(screen.queryByText("Validation")).toBeNull();

        rerender(<AppInstallProgress appId={APP_ID} since={STARTED} placeholder="Switching on…" />);
        expect(screen.getByText("Validation")).toBeTruthy();
        expect(screen.queryByText("Switching on…")).toBeNull();

        // Without `since` the last run of the app shows.
        rerender(<AppInstallProgress appId={APP_ID} />);
        expect(screen.getByText("Validation")).toBeTruthy();
    });

    it("shows each step with its label and its time or its error, and the log", () => {
        shared.document = RUN;
        render(<AppInstallProgress appId={APP_ID} since={STARTED} />);

        expect(screen.getByText("Validation")).toBeTruthy();
        expect(screen.getByText("1.5s")).toBeTruthy();
        expect(screen.getByText("Configuration")).toBeTruthy();
        expect(screen.getByText("Field \"sku\" is missing")).toBeTruthy();
        expect(screen.getByText("Container")).toBeTruthy();
        expect(screen.getByText("Checked 12 configurations")).toBeTruthy();
        expect(screen.getByText("Applying Field.sku failed")).toBeTruthy();
        expect(screen.queryByText("Installing…")).toBeNull();
    });

    it("shows how many operations of the configuration went through, only when there are any", () => {
        shared.document = RUN;
        const { rerender } = render(<AppInstallProgress appId={APP_ID} />);
        expect(screen.getByText("Applied configuration")).toBeTruthy();
        expect(screen.getByText("4 / 10")).toBeTruthy();
        expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40");

        shared.document = { ...RUN, operations: { total: 0, done: 0, failed: 0 } };
        rerender(<AppInstallProgress appId={APP_ID} />);
        expect(screen.queryByText("Applied configuration")).toBeNull();
        expect(screen.queryByRole("progressbar")).toBeNull();
    });

    it("shows nothing once the run is over and no run of its own is there", () => {
        // Refused before the run: nothing was written.
        const { container, rerender } = render(<AppInstallProgress appId={APP_ID} since={STARTED + 1} running={false} placeholder="Switching on…" />);
        expect(container.textContent).toBe("");
        expect(screen.queryByRole("progressbar")).toBeNull();

        // The run document holds an older run.
        shared.document = RUN;
        rerender(<AppInstallProgress appId={APP_ID} since={STARTED + 1} running={false} placeholder="Switching on…" />);
        expect(container.textContent).toBe("");

        // While the run is on its way, it waits for it.
        rerender(<AppInstallProgress appId={APP_ID} since={STARTED + 1} running placeholder="Switching on…" />);
        expect(screen.getByText("Switching on…")).toBeTruthy();
    });

    it("keeps a run of its own once the run is over", () => {
        shared.document = RUN;
        render(<AppInstallProgress appId={APP_ID} since={STARTED} running={false} />);
        expect(screen.getByText("Validation")).toBeTruthy();
        expect(screen.getByText("Applying Field.sku failed")).toBeTruthy();
    });
});
