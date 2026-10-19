import * as Application from "expo-application";
import * as Device from "expo-device";
import * as SplashScreen from "expo-splash-screen";
import type { IMobileConnectionTarget } from "herp-types/mobile";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { ALLOW_HTTP } from "../app/appVariant";
import { createSecureStoreBackend } from "./secureStoreBackend";
import {
    buildDeviceName,
    createSessionClient,
    type IMobileUserInfo,
    type ISessionClient,
    type PairOutcome,
} from "./sessionClient";
import { createSessionStore, type IServerEndpoints, type IStoredSession } from "./sessionStore";

/**
 * @file App-wide session state (plan §4 "State"): the session client lives in a ref, the phase and
 * what the screens show in `useState`. No navigation library: `App.tsx` switches on `phase`.
 */

export type AppPhase = "booting" | "scan" | "connected" | "home";

/** Why the scan screen shows up again. */
export type ScanNotice = "sessionEnded";

export interface ISessionContext {
    client: ISessionClient;
    phase: AppPhase;
    session: IStoredSession | undefined;
    endpoints: IServerEndpoints | undefined;
    /** The own user; undefined until `/users/info` answered. */
    user: IMobileUserInfo | undefined;
    notice: ScanNotice | undefined;
    pair(target: IMobileConnectionTarget): Promise<PairOutcome>;
    /** Connected screen → home. */
    continueToHome(): void;
    setUser(user: IMobileUserInfo): void;
    /** Makes `tenant` the active tenant: persisted in the stored session, sent as `x-tenant`. */
    switchTenant(tenant: string): Promise<void>;
    /** Server logout (best effort), wipe, scan screen. */
    logout(): Promise<void>;
}

const SessionContext = createContext<ISessionContext | undefined>(undefined);

export function useSession(): ISessionContext {
    const value = useContext(SessionContext);
    if (!value) throw new Error("useSession outside SessionProvider");
    return value;
}

async function readInstallTime(): Promise<number | undefined> {
    try {
        const date = await Application.getInstallationTimeAsync();
        const time = date.getTime();
        return Number.isFinite(time) ? time : undefined;
    } catch {
        return undefined;
    }
}

/** RN's own platform constants: the Android model, or "iOS 26.1" (iOS constants carry no model). */
function platformFallbackName(): string {
    if (Platform.OS === "android") {
        const constants = Platform.constants;
        return [constants.Brand, constants.Model].filter((part) => typeof part === "string" && part.length > 0).join(" ");
    }
    return `iOS ${String(Platform.Version)}`;
}

export function SessionProvider({ children }: { children: ReactNode }) {
    const clientRef = useRef<ISessionClient | null>(null);
    if (clientRef.current === null) {
        clientRef.current = createSessionClient({
            fetch: (url, init) => fetch(url, init),
            store: createSessionStore(createSecureStoreBackend()),
            allowHttp: ALLOW_HTTP,
        });
    }
    const client = clientRef.current;

    const [phase, setPhase] = useState<AppPhase>("booting");
    const [session, setSession] = useState<IStoredSession | undefined>(undefined);
    const [endpoints, setEndpoints] = useState<IServerEndpoints | undefined>(undefined);
    const [user, setUser] = useState<IMobileUserInfo | undefined>(undefined);
    const [notice, setNotice] = useState<ScanNotice | undefined>(undefined);
    const installTimeRef = useRef<number | undefined>(undefined);

    const toScan = useCallback((nextNotice: ScanNotice | undefined) => {
        setSession(undefined);
        setEndpoints(undefined);
        setUser(undefined);
        setNotice(nextNotice);
        setPhase("scan");
    }, []);

    // Boot: read the stored session, then hide the splash.
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const installTime = await readInstallTime();
            installTimeRef.current = installTime;
            let restored: IStoredSession | undefined;
            try {
                restored = await client.restore(installTime);
            } catch {
                restored = undefined;
            }
            if (cancelled) return;
            if (restored) {
                setSession(restored);
                setEndpoints(client.getEndpoints());
                setPhase("home");
            } else {
                setPhase("scan");
            }
            SplashScreen.hideAsync().catch(() => undefined);
        })();
        return () => {
            cancelled = true;
        };
    }, [client]);

    // Session end (refresh refused / revoked): everything under home unmounts, which closes the
    // sockets and drops the WebViews.
    useEffect(() => client.onSessionEnded(() => toScan("sessionEnded")), [client, toScan]);

    const pair = useCallback(async (target: IMobileConnectionTarget): Promise<PairOutcome> => {
        const deviceName = buildDeviceName({
            platform: Platform.OS,
            deviceName: Device.deviceName,
            modelName: Device.modelName,
            fallback: platformFallbackName(),
            date: new Date(),
        });
        const outcome = await client.pair(target, {
            deviceName,
            ...(installTimeRef.current !== undefined ? { installTime: installTimeRef.current } : {}),
        });
        if (outcome.kind === "paired") {
            setSession(outcome.session);
            setEndpoints(client.getEndpoints());
            setUser(outcome.user);
            setNotice(undefined);
            setPhase("connected");
        }
        return outcome;
    }, [client]);

    const continueToHome = useCallback(() => {
        setPhase((current) => (current === "connected" ? "home" : current));
    }, []);

    const switchTenant = useCallback(async (tenant: string) => {
        const next = await client.setTenant(tenant);
        setSession(next);
    }, [client]);

    const logout = useCallback(async () => {
        await client.logout();
        toScan(undefined);
    }, [client, toScan]);

    const value = useMemo<ISessionContext>(() => ({
        client,
        phase,
        session,
        endpoints,
        user,
        notice,
        pair,
        continueToHome,
        setUser,
        switchTenant,
        logout,
    }), [client, phase, session, endpoints, user, notice, pair, continueToHome, switchTenant, logout]);

    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
