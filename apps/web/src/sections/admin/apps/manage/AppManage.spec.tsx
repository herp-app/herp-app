import type { IApp, IAppCapabilities, IAppDocs, IAppSettingsSchema, ISchema } from "herp-types";
import type { IAppReview, IAppReviewOptions } from "../shared/useAppReview";
import { AxiosError } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { mockAppApi, respond } from "../../../../../test/util/appApiMock";
import { depotReviewFor } from "../../../../../test/util/appReviewFixtures";
import { queryClient } from "../../../../utils/queryClient";
import { appFeatureReviewPath } from "../shared/appQueries";
import AppManage from "./AppManage";

/**
 * @file Spec of the page of one app. The left column holds the general card, the lifecycle and,
 * for an installed app, the tasks. The right column holds the tabs. Tabs are situational: Info is
 * always there, Configuration only for an installed app with a settings schema and a viewer who
 * holds App settings (`_can.settings`), Documentation only when the app ships a docs folder with
 * an `index.md`, Container log only for an app the core runs that has a container and a viewer who
 * holds App logs (`_can.logs`). Info shows the description, the readme and
 * the release note of the running version, or why the docs could not be read. Info opens first,
 * and only the open tab is mounted. After an install the page jumps to Configuration when it is
 * there, else to Documentation, but not again on a later change. The page state belongs to one
 * app, so another app opens on Info again. The docs are read again on a later visit.
 * The Features tab sits right after Info, only for an installed app whose package has features
 * (`hasFeatures`). Only then the page reads the review of its features without a choice, and it
 * declares 400, 403 and 503 quiet. A 403 (the viewer may not install apps) hides the tab. A 400 or
 * a 503 keeps it, so the tab can say why nothing can be switched on. The left column has no
 * features. What the open Features tab shows stays when the page reads the app and its features
 * again after a run, so the dialog it opened stays too. After an install the page never jumps to
 * Features.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const APP_ID = "App.6af985b88aca89115f880039";
const SETTINGS_SCHEMA: IAppSettingsSchema = {
    fields: {
        url: { _hid: "Field__string.6af985b88aca89115f880040", type: "field", fieldType: "string", bundle: BUNDLE, name: "url", label: "Url" },
    } as ISchema,
};

type ViewedApp = IApp & { _can?: IAppCapabilities };

const BASE: ViewedApp = {
    _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", description: "Makes PDF files",
    host: "pdf", port: 6100, version: "1.0.0", installed: false,
};

const OTHER_APP_ID = "App.6af985b88aca89115f880041";
const CONTAINER_ID = "pdf-herp-app";

const state: { app: ViewedApp; contentId: string; docs?: IAppDocs; docsError?: string } = { app: BASE, contentId: APP_ID };

const DOCS: IAppDocs = {
    readme: { name: "README.md", title: "PDF", body: "Renders **documents**." },
    documentation: { pages: [{ name: "index.md", title: "Start", body: "# Start" }] },
    release: { version: "1.0.0", title: "First release", breaking: false, attributes: {}, body: "Notes of the first release." },
    images: [],
};

vi.mock("../../../../app/dataContext/DataContext", async (importOriginal) => {
    const original = await importOriginal<typeof import("../../../../app/dataContext/DataContext")>();
    return {
        ...original,
        useDataContextById: (id: string) => (id === "contentId" ? { _hid: "", contentId: state.contentId } : undefined),
        useMergedDataContext: () => ({}),
    };
});

const docsQueryOptions: Array<Record<string, unknown> | undefined> = [];

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string, options?: Record<string, unknown>) => {
        if (!path?.endsWith("/docs")) {
            return { data: state.app, refetch: () => undefined };
        }
        docsQueryOptions.push(options);
        return { data: state.docs, error: state.docsError ? { response: { data: { message: state.docsError } } } : null };
    },
}));

vi.mock("./AppManageWizard", () => ({
    default: ({ onInstalled }: { onInstalled?: () => void }) => <button onClick={() => onInstalled?.()}>Finish install</button>,
}));
vi.mock("./lifecycle/AppManageLifecycle", () => ({ default: () => <p>Lifecycle card</p> }));
vi.mock("./AppManageTaskRunner", () => ({ default: () => <p>Tasks card</p> }));
vi.mock("./AppManageSettings", () => ({ default: () => <p>Settings form</p> }));
vi.mock("../shared/AppHealthIndicator", () => ({ default: () => <span>Health</span> }));
vi.mock("../shared/useAppHealthPoll", () => ({ default: () => undefined }));
vi.mock("./docs/AppManageDocs", () => ({ default: () => <p>Docs pages</p> }));
vi.mock("./containerLog/AppManageLogs", () => ({ default: () => <p>Log lines</p> }));

/** What the page asked of the review read, and the answer a row gives it. Without an answer the real read answers. */
const featureReview: {
    calls: Array<{ path: string; choice: ReadonlyArray<string> | undefined; options: IAppReviewOptions }>;
    answer?: IAppReview;
} = { calls: [] };

vi.mock("../shared/useAppReview", async (importOriginal) => {
    const original = await importOriginal<typeof import("../shared/useAppReview")>();
    return {
        default: (path: string, choice: ReadonlyArray<string> | undefined, options: IAppReviewOptions): IAppReview => {
            featureReview.calls.push({ path, choice, options });
            const read = original.default(path, choice, options);
            return featureReview.answer ?? read;
        },
    };
});

// The tab content has its own spec. Here it names the status of a refused read it got, and it holds
// a state of its own, as the real one holds whether its dialog is open.
vi.mock("./features/AppManageFeatures", async () => {
    const { useState } = await import("react");
    return {
        default: function FeaturesTab({ review }: { review: IAppReview }) {
            const [opened, setOpened] = useState(false);
            return <>
                <p>{`Features card${review.error ? ` ${review.error.response?.status}` : ""}`}</p>
                <button onClick={() => setOpened(true)}>Open the wizard</button>
                {opened && <p>Wizard open</p>}
            </>;
        },
    };
});

const tabNames = (): Array<string> => screen.queryAllByRole("tab").map((tab) => tab.textContent ?? "");

beforeEach(() => {
    state.app = BASE;
    state.contentId = APP_ID;
    state.docs = undefined;
    state.docsError = undefined;
    docsQueryOptions.length = 0;
});

afterEach(() => {
    vi.clearAllMocks();
});

describe("AppManage", () => {
    it("shows the general card and the lifecycle, and the tasks only for an installed app", () => {
        const { rerender } = render(<AppManage />);
        expect(screen.getByText("Acts as user")).toBeTruthy();
        expect(screen.getByText("Public API")).toBeTruthy();
        expect(screen.getByText("Lifecycle card")).toBeTruthy();
        expect(screen.queryByText("Tasks card")).toBeNull();

        state.app = { ...BASE, installed: true };
        rerender(<AppManage />);
        expect(screen.getByText("Tasks card")).toBeTruthy();
    });

    it("shows Configuration only for an installed app with a settings schema and the right to use it", () => {
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        const { rerender } = render(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo", "tuneConfiguration"]);

        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: false, logs: false } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: false, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: true, _can: { settings: true, logs: true } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);
    });

    it("shows Container log last, only for an app the core runs with a container and a viewer who holds App logs", () => {
        state.app = { ...BASE, installed: true, managed: true, containerId: CONTAINER_ID, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: true } };
        const { rerender } = render(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo", "tuneConfiguration", "terminalContainer log"]);

        // The tab follows the container, not the installed flag.
        state.app = { ...BASE, installed: false, managed: true, containerId: CONTAINER_ID, _can: { settings: true, logs: true } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo", "terminalContainer log"]);

        // Not installed yet, or the container is gone after a failed update: there is nothing to read.
        state.app = { ...BASE, installed: false, managed: true, _can: { settings: true, logs: true } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: true, managed: true, containerId: "", _can: { settings: true, logs: true } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: true, managed: true, containerId: CONTAINER_ID, _can: { settings: false, logs: false } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: true, managed: false, _can: { settings: false, logs: true } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo"]);
    });

    it("shows the log lines on the Container log tab", () => {
        state.app = { ...BASE, installed: true, managed: true, containerId: CONTAINER_ID, _can: { settings: false, logs: true } };
        render(<AppManage />);
        expect(screen.queryByText("Log lines")).toBeNull();

        fireEvent.click(screen.getByRole("tab", { name: /Container log/ }));
        expect(screen.getByText("Log lines")).toBeTruthy();
    });

    it("opens Info with the description first", () => {
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: true } };
        render(<AppManage />);
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
        expect(screen.getByText("Makes PDF files")).toBeTruthy();
        expect(screen.queryByText("Settings form")).toBeNull();
    });

    it("jumps to Configuration after an install", () => {
        const { rerender } = render(<AppManage />);
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        rerender(<AppManage />);
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");

        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));
        expect(screen.getByRole("tab", { name: /Configuration/ }).getAttribute("aria-selected")).toBe("true");
        expect(screen.getByText("Settings form")).toBeTruthy();
    });

    it("stays on Info after an install when the app has no settings", () => {
        const { rerender } = render(<AppManage />);
        state.app = { ...BASE, installed: true, _can: { settings: true, logs: false } };
        rerender(<AppManage />);

        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("does not jump to Configuration when a later change brings settings after an install", () => {
        const { rerender } = render(<AppManage />);
        state.app = { ...BASE, installed: true, _can: { settings: true, logs: false } };
        rerender(<AppManage />);
        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));

        // An update or a redeploy brings a settings schema later.
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo", "tuneConfiguration"]);
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("opens Info for the next app after an install on another one", () => {
        const { rerender } = render(<AppManage />);
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        rerender(<AppManage />);
        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));
        expect(screen.getByRole("tab", { name: /Configuration/ }).getAttribute("aria-selected")).toBe("true");

        state.contentId = OTHER_APP_ID;
        state.app = { ...state.app, _hid: OTHER_APP_ID, name: "mail", label: "Mail" };
        rerender(<AppManage />);
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("opens Info for the next app when the user picked another tab on the one before", () => {
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        const { rerender } = render(<AppManage />);
        fireEvent.click(screen.getByRole("tab", { name: /Configuration/ }));
        expect(screen.getByText("Settings form")).toBeTruthy();

        state.contentId = OTHER_APP_ID;
        state.app = { ...state.app, _hid: OTHER_APP_ID, name: "mail", label: "Mail" };
        rerender(<AppManage />);
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("shows Documentation only when the app ships docs pages, before Configuration", () => {
        state.app = { ...BASE, installed: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        state.docs = DOCS;
        const { rerender } = render(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo", "menu_bookDocumentation", "tuneConfiguration"]);

        state.docs = { ...DOCS, documentation: undefined };
        rerender(<AppManage />);
        expect(tabNames()).toEqual(["infoInfo", "tuneConfiguration"]);
    });

    it("shows the docs pages on the Documentation tab", () => {
        state.docs = DOCS;
        render(<AppManage />);
        fireEvent.click(screen.getByRole("tab", { name: /Documentation/ }));
        expect(screen.getByText("Docs pages")).toBeTruthy();
    });

    it("shows the readme and the release note of the running version on Info", () => {
        state.docs = DOCS;
        render(<AppManage />);
        expect(screen.getByText("Makes PDF files")).toBeTruthy();
        expect(screen.getByText("documents")).toBeTruthy();
        expect(screen.getByText("First release")).toBeTruthy();
        expect(screen.getByText("Notes of the first release.")).toBeTruthy();
    });

    it("says on Info why the docs could not be read", () => {
        state.docsError = '"manifest.yml" declares readme as "INFO.md", but that file does not exist';
        render(<AppManage />);
        expect(screen.getByText(state.docsError)).toBeTruthy();
        expect(screen.getByText("Makes PDF files")).toBeTruthy();
    });

    // An external app that was offline or on an old SDK answers no docs. Registering does not
    // refresh the page queries, so the answer must not stay for the whole session.
    it("reads the docs again on a later visit", () => {
        render(<AppManage />);
        const staleTime = docsQueryOptions[0]?.staleTime;
        expect(typeof staleTime).toBe("number");
        expect(Number.isFinite(staleTime)).toBe(true);
    });

    it("jumps to Documentation after an install when the app has no settings", () => {
        state.docs = DOCS;
        const { rerender } = render(<AppManage />);
        state.app = { ...BASE, installed: true, _can: { settings: true, logs: false } };
        rerender(<AppManage />);

        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));
        expect(screen.getByRole("tab", { name: /Documentation/ }).getAttribute("aria-selected")).toBe("true");
    });
});

/** A refused read of the features, as the server answers it. */
function refusedRead(status: number): IAppReview {
    const code = status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST;
    return {
        current: false,
        loading: false,
        error: new AxiosError<{ message: string }>(`Request failed with status code ${status}`, code, undefined, undefined, respond({ message: "Refused" }, status)),
        askAgain: () => undefined,
    };
}

const FEATURE_REVIEW_PATH = appFeatureReviewPath(APP_ID);

describe("AppManage Features tab", () => {
    beforeEach(() => {
        featureReview.calls.length = 0;
        featureReview.answer = undefined;
    });

    afterEach(() => {
        queryClient.clear();
        vi.restoreAllMocks();
    });

    const page = () => <QueryClientProvider client={queryClient}><AppManage /></QueryClientProvider>;
    const answered = (): IAppReview => ({ shown: depotReviewFor([]), current: true, loading: false, askAgain: () => undefined });
    const openFeatures = () => fireEvent.click(screen.getByRole("tab", { name: /Features/ }));

    it("sits right after Info and before Documentation for an installed app whose package has features", () => {
        state.app = {
            ...BASE, installed: true, hasFeatures: true, managed: true, containerId: CONTAINER_ID,
            settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: true },
        };
        state.docs = DOCS;
        featureReview.answer = answered();
        render(page());

        expect(tabNames()).toEqual(["infoInfo", "toggle_onFeatures", "menu_bookDocumentation", "tuneConfiguration", "terminalContainer log"]);
    });

    it("opens on Info and shows the features only on their tab, not in the left column", () => {
        state.app = { ...BASE, installed: true, hasFeatures: true };
        featureReview.answer = answered();
        render(page());

        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
        expect(screen.getByText("Lifecycle card")).toBeTruthy();
        expect(screen.getByText("Tasks card")).toBeTruthy();
        expect(screen.queryByText(/Features card/)).toBeNull();

        openFeatures();
        expect(screen.getByText("Features card")).toBeTruthy();
        expect(screen.queryByText("Makes PDF files")).toBeNull();
    });

    it("is not there for an app whose package has no features, or that is not installed", () => {
        // The flag of the record decides, not an answer of the read.
        featureReview.answer = answered();
        state.app = { ...BASE, installed: true };
        const { rerender } = render(page());
        expect(screen.getByText("Tasks card")).toBeTruthy();
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: true, hasFeatures: false };
        rerender(page());
        expect(tabNames()).toEqual(["infoInfo"]);

        state.app = { ...BASE, installed: false, hasFeatures: true };
        rerender(page());
        expect(screen.getByText("Lifecycle card")).toBeTruthy();
        expect(tabNames()).toEqual(["infoInfo"]);
    });

    it("reads the features without a choice only for an installed app whose package has features, and declares 400, 403 and 503 quiet", () => {
        state.app = { ...BASE, installed: true, hasFeatures: true };
        featureReview.answer = { current: false, loading: true, askAgain: () => undefined };
        const { rerender } = render(page());
        expect(featureReview.calls.at(-1)).toEqual({
            path: FEATURE_REVIEW_PATH,
            choice: undefined,
            options: { enabled: true, quietStatuses: [400, 403, 503] },
        });

        for (const app of [{ ...BASE, installed: true }, { ...BASE, installed: true, hasFeatures: false }, { ...BASE, installed: false, hasFeatures: true }]) {
            state.app = app;
            rerender(page());
            expect(featureReview.calls.at(-1)?.options.enabled).toBe(false);
        }
    });

    it("sends no review GET at all for an app whose package has no features", async () => {
        const api = mockAppApi({ get: { [FEATURE_REVIEW_PATH]: () => respond(depotReviewFor([])) } });
        state.app = { ...BASE, installed: true };
        const { rerender } = render(page());
        state.app = { ...BASE, installed: true, hasFeatures: false };
        rerender(page());
        state.app = { ...BASE, installed: false, hasFeatures: true };
        rerender(page());
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
        expect(api.to("get", FEATURE_REVIEW_PATH)).toHaveLength(0);

        // The same page reads it once the record says the package has features.
        state.app = { ...BASE, installed: true, hasFeatures: true };
        rerender(page());
        await waitFor(() => expect(api.to("get", FEATURE_REVIEW_PATH)).toHaveLength(1));
        expect(api.to("get", FEATURE_REVIEW_PATH)[0]).toMatchObject({ quietStatuses: [400, 403, 503] });
        expect(api.to("get", FEATURE_REVIEW_PATH)[0].features).toBeUndefined();
        openFeatures();
        expect(screen.getByText("Features card")).toBeTruthy();
    });

    it("hides the tab when the viewer may not install apps", () => {
        state.app = { ...BASE, installed: true, hasFeatures: true };
        featureReview.answer = refusedRead(403);
        render(page());

        expect(screen.getByText("Tasks card")).toBeTruthy();
        expect(tabNames()).toEqual(["infoInfo"]);
        expect(screen.queryByText(/Features card/)).toBeNull();
    });

    it("keeps the tab when an update waits or the app cannot be reached, so the tab can say why", () => {
        state.app = { ...BASE, installed: true, hasFeatures: true };
        featureReview.answer = refusedRead(400);
        const { rerender } = render(page());
        openFeatures();
        expect(screen.getByText("Features card 400")).toBeTruthy();

        featureReview.answer = refusedRead(503);
        rerender(page());
        expect(screen.getByRole("tab", { name: /Features/ }).getAttribute("aria-selected")).toBe("true");
        expect(screen.getByText("Features card 503")).toBeTruthy();
    });

    it("keeps what the open Features tab shows when the page reads the app and its features again after a run", () => {
        state.app = { ...BASE, installed: true, hasFeatures: true };
        featureReview.answer = answered();
        const { rerender } = render(page());
        openFeatures();
        fireEvent.click(screen.getByRole("button", { name: "Open the wizard" }));
        expect(screen.getByText("Wizard open")).toBeTruthy();

        // The run is over: the page holds a new record of the app and a new answer of its features.
        state.app = { ...BASE, installed: true, hasFeatures: true, version: "1.0.1" };
        featureReview.answer = answered();
        rerender(page());
        featureReview.answer = refusedRead(400);
        rerender(page());

        expect(screen.getByRole("tab", { name: /Features/ }).getAttribute("aria-selected")).toBe("true");
        expect(screen.getByText("Wizard open")).toBeTruthy();
    });

    it("jumps to Configuration after an install, never to Features", () => {
        featureReview.answer = answered();
        const { rerender } = render(page());
        state.app = { ...BASE, installed: true, hasFeatures: true, settingsSchema: SETTINGS_SCHEMA, _can: { settings: true, logs: false } };
        rerender(page());
        expect(tabNames()).toEqual(["infoInfo", "toggle_onFeatures", "tuneConfiguration"]);

        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));
        expect(screen.getByRole("tab", { name: /Configuration/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("stays on Info after an install when the app has features but no settings and no docs", () => {
        featureReview.answer = answered();
        const { rerender } = render(page());
        state.app = { ...BASE, installed: true, hasFeatures: true };
        rerender(page());

        fireEvent.click(screen.getByRole("button", { name: "Finish install" }));
        expect(screen.getByRole("tab", { name: /Info/ }).getAttribute("aria-selected")).toBe("true");
    });
});
