import type { IUser, IWorkflowTaskButton } from "herp-types";
import { Alert, CircularProgress } from "herp-ui";
import type { FormCloseRef } from "../components/forms/formHelper/FormWindowCloseHandler";
import type { ContentNavigationOverride } from "../app/navigation/ContentNavigationContext";
import type { MobileInit, PageBridge } from "./bridge/pageBridge";
import { useCallback, useEffect, useRef, useState } from "react";
import { isHid } from "herp-types";
import { useSetAtom } from "jotai";
import { useHydrateAtoms } from "jotai/utils";
import Axios from "axios";
import { Box, Button, CssBaseline } from "@mui/material";
import Config from "../Config";
import Initializer from "../Initializer";
import herpMobile from "../ui/themes/herpMobile";
import { deviceAtom, selectedTenantAtom } from "../app/AppContext";
import { setUserInfoAtom } from "../components/user/UserContext";
import { ContentNavigationContext } from "../app/navigation/ContentNavigationContext";
import useLiveQueryRefresh from "../app/useLiveQueryRefresh";
import ModalRoot from "../app/modal/ModalRoot";
import { RecordModalHost } from "../components/records/openRecord";
import { FileViewerHost } from "../components/assets/openFile";
import TenantHeaderInterceptor from "../components/app/TenantHeaderInterceptor";
import ServerAvailabilityBar from "../components/serverAvailability/ServerAvailabilityBar";
import SystemLogMessagesBar from "../components/systemLogMessages/SystemLogMessagesBar";
import SystemLogMessagesInterceptor from "../components/systemLogMessages/SystemLogMessagesInterceptor";
import T, { TranslationLoader } from "../components/translation/Translation";
import { getFreshAccessToken, setAccessToken, setRefreshHandler } from "../utils/tokenManager";
import { prefetchConfiguration } from "../utils/useConfiguration";
import { QUIET_FORBIDDEN } from "../utils/quietStatuses";
import { BUNDLE_LIST_PATH } from "../utils/bundleDirectory";
import { createMobileRefreshHandler, postMediaCookie } from "./auth/createMobileRefreshHandler";
import useMobileLifecycle from "./useMobileLifecycle";
import { FiredJobSinkContext, type FiredJobSink } from "../components/workflowTasks/useRegisterFiredJob";
import TaskScreen from "./screens/TaskScreen";
import DisplayScreen from "./screens/DisplayScreen";
import placement from "../ui/loadingIndicators/progressPlacement.module.css";

/**
 * @file Root of the mobile entry: hands token refresh to the shell, boots the session (media
 * cookie, user info, tenant from `init`, bundle list prefetch), mounts the provider stack with
 * the mobile theme and a local-only root context, marks the device as `mobile` for layout
 * visibility (`ctx_device`) from the first render on, and shows one screen (task or display)
 * chosen by the shell. Content
 * links go back to the shell as `navigate`; a workflow job started from the page goes to the shell
 * as `jobFired`, so the phone opens its triggering-device task. The task screen hands its buttons
 * to the shell's native task bar through the bridge.
 */

/**
 * Hands token management to the shell: the refresh goes through the bridge (and renews the media
 * cookie before it resolves), and the `init` token becomes the current one. Called once, before
 * the first render.
 */
export function startMobileSession(bridge: Pick<PageBridge, "requestToken">, init: MobileInit): void {
    setRefreshHandler(createMobileRefreshHandler(bridge));
    setAccessToken(init.token, init.expiresIn);
}

type Props = {
    bridge: PageBridge;
    init: MobileInit;
};

/** Root of the mobile entry: the shared providers with the mobile theme, the root data context
 *  local-only (no `/context/root` socket). */
export default function MobileApp({ bridge, init }: Props) {
    return (
        <Initializer theme={herpMobile} rootSync={false}>
            <CssBaseline />
            <MobileSession bridge={bridge} init={init} />
        </Initializer>
    );
}

type BootState = "loading" | "ready" | "failed";

type UserInfoResponse = { user: IUser; adminMode?: boolean };

function MobileSession({ bridge, init }: Props) {
    // The shell's tenant wins over whatever a desktop session left in storage.
    useHydrateAtoms([[selectedTenantAtom, init.tenant]]);
    // This page is the phone app: layouts below gate on `ctx_device` from their first render on
    // (again in every fresh session store, which remounts this component).
    useHydrateAtoms([[deviceAtom, "mobile" as const]]);
    const setTenant = useSetAtom(selectedTenantAtom);
    const setUserInfo = useSetAtom(setUserInfoAtom);
    const [boot, setBoot] = useState<BootState>("loading");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        setBoot("loading");
        void (async () => {
            const token = await getFreshAccessToken();
            if (token) {
                // Not fatal: media may fail to load until the next refresh renews the cookie.
                await postMediaCookie(token).catch(() => undefined);
            }
            try {
                const response = await Axios.get<UserInfoResponse>(`${Config.backend_uri}/users/info`);
                if (cancelled) return;
                setUserInfo({ user: response.data.user, adminMode: response.data.adminMode });
                // A user switch against the stored `lastUser` resets the UI state, tenant included.
                setTenant(init.tenant);
                // After the user info, because a user switch clears the query cache. Screens
                // wait for the bundle list to build content paths with the bundle name.
                void prefetchConfiguration(BUNDLE_LIST_PATH, QUIET_FORBIDDEN);
                setBoot("ready");
            } catch {
                if (!cancelled) setBoot("failed");
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [attempt, init.tenant, setTenant, setUserInfo]);

    const retry = useCallback(() => setAttempt((value) => value + 1), []);

    // Until the screen mounts (and takes over through useMobileLifecycle) the shell's `back` still
    // leaves the page, and `resume` retries the boot — the network may be back.
    const booted = boot === "ready";
    useEffect(() => {
        if (booted) return undefined;
        return bridge.subscribe((event) => {
            if (event.type === "back") bridge.post({ type: "close" });
            else if (event.type === "resume") retry();
        });
    }, [booted, bridge, retry]);

    // The shell shows its own loading state until the page reports that it settled.
    useEffect(() => {
        if (boot === "failed") bridge.post({ type: "loaded" });
    }, [boot, bridge]);

    return (
        <>
            <TenantHeaderInterceptor />
            <SystemLogMessagesInterceptor />
            <ServerAvailabilityBar />
            {boot === "loading" && <CircularProgress className={`${placement.centered} ${placement.spaceTop12}`} />}
            {boot === "failed" && (
                <Box sx={{ p: 2, pt: "calc(16px + env(safe-area-inset-top))" }}>
                    <Alert
                        severity="error"
                        action={<Button color="inherit" size="small" onClick={retry}><T>Retry</T></Button>}
                    >
                        <T>The server could not be reached.</T>
                    </Alert>
                </Box>
            )}
            {boot === "ready" && (
                <TranslationLoader>
                    <MobileScreen bridge={bridge} init={init} />
                </TranslationLoader>
            )}
            {/* Same diagnostics as desktop ("Save blocked", widget errors), kept above the home indicator. */}
            <Box
                sx={{
                    position: "fixed",
                    inset: 0,
                    bottom: "env(safe-area-inset-bottom)",
                    transform: "translateZ(0)",
                    pointerEvents: "none",
                    zIndex: 1500,
                }}
            >
                <SystemLogMessagesBar />
            </Box>
        </>
    );
}

/** Live refetches need the event socket — mounted only after boot. */
function LiveQueryRefresh() {
    useLiveQueryRefresh();
    return null;
}

function MobileScreen({ bridge, init }: Props) {
    const closeRef = useRef<FormCloseRef | null>(null);
    useMobileLifecycle({ bridge, closeRef });

    const onLoaded = useCallback((title?: string) => {
        bridge.post(title ? { type: "loaded", title } : { type: "loaded" });
    }, [bridge]);

    const onClose = useCallback(() => {
        bridge.post({ type: "close" });
    }, [bridge]);

    const onSubmitted = useCallback((button: IWorkflowTaskButton) => {
        if (init.screen.kind !== "task") return;
        bridge.post({ type: "submitted", taskHid: init.screen.taskHid, button: button.key });
    }, [bridge, init.screen]);

    // A job started from this page (menu or markdown workflow button) counts as fired on the phone:
    // the shell watches it and opens its triggering-device task.
    const registerFiredJob = useCallback<FiredJobSink>((jobId) => {
        bridge.post({ type: "jobFired", jobId });
    }, [bridge]);

    // Content links open a display screen in the shell; there are no tabs to open them in.
    const navigateToContent = useCallback<ContentNavigationOverride>((contentId) => {
        if (!isHid(contentId)) return;
        bridge.post({ type: "navigate", screen: { kind: "display", contentHid: contentId } });
    }, [bridge]);

    const screen = init.screen;
    return (
        <FiredJobSinkContext.Provider value={registerFiredJob}>
            <ContentNavigationContext.Provider value={navigateToContent}>
                <LiveQueryRefresh />
                {screen.kind === "task" ? (
                    <TaskScreen
                        bridge={bridge}
                        taskHid={screen.taskHid}
                        closeRef={closeRef}
                        onLoaded={onLoaded}
                        onSubmitted={onSubmitted}
                        onClose={onClose}
                    />
                ) : (
                    <DisplayScreen contentHid={screen.contentHid} displayHid={screen.displayHid} onLoaded={onLoaded} />
                )}
                <ModalRoot />
                <RecordModalHost />
                <FileViewerHost />
            </ContentNavigationContext.Provider>
        </FiredJobSinkContext.Provider>
    );
}
