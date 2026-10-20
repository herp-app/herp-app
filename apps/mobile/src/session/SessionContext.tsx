import * as Application from "expo-application";
import * as Device from "expo-device";
import * as SplashScreen from "expo-splash-screen";
import type { IMobileConnectionTarget } from "herp-types/mobile";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Platform } from "react-native";
import { ALLOW_HTTP } from "../app/appVariant";
import { repairMessage } from "../home/settingsModel";
import { createSecureStoreBackend } from "./secureStoreBackend";
import {
    buildDeviceName,
    createSessionClient,
    type ChangeAddressOutcome,
    type IMobileUserInfo,
    type ISessionClient,
    type PairOutcome,
} from "./sessionClient";
import { createSessionStore, type IServerEndpoints, type IStoredSession } from "./sessionStore";

/**
 * @file App-wide session state (plan §4 "State"): the session client lives in a ref, the phase and
 * what the screens show in `useState`. No navigation library: `App.tsx` switches on `phase`.
 * Also the settings' verified address change and re-pairing with a new code (follow-ups plan §6):
 * a re-pairing unmounts home (phase "switching") before the client switches servers, so nothing
 * bound to the old server ever gets the new server's tokens.
 */

export type AppPhase = "booting" | "scan" | "connected" | "home" | "switching";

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
    /** The server name while phase is "switching". */
    switchingTo: string | undefined;
    pair(target: IMobileConnectionTarget): Promise<PairOutcome>;
    /** Connected screen → home. */
    continueToHome(): void;
    setUser(user: IMobileUserInfo): void;
    /** Makes `tenant` the active tenant: persisted in the stored session, sent as `x-tenant`. */
    switchTenant(tenant: string): Promise<void>;
    /** Server logout (best effort), wipe, scan screen. */
    logout(): Promise<void>;
    /** Same server and user under a new address (`ISessionClient.changeApiBase`); home reloads on success. */
    changeAddress(input: string): Promise<ChangeAddressOutcome>;
    /**
     * Connect with a new code: pair first; once the new server accepted, home unmounts, the client
     * switches and the connected screen follows (the old session is logged out in the background).
     * Any failure before that keeps home and the old session as they were.
     */
    repair(target: IMobileConnectionTarget): Promise<PairOutcome>;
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
    const [switchingTo, setSwitchingTo] = useState<string | undefined>(undefined);
    /** Resolves `beforeSwitch` once the "switching" phase is committed (home and its effects gone). */
    const switchWaiter = useRef<(() => void) | undefined>(undefined);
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

    // Passive effects run after every unmount cleanup of the commit: home's sockets, timers and
    // WebViews are gone when the re-pairing goes on.
    useEffect(() => {
        if (phase !== "switching") return;
        const resolve = switchWaiter.current;
        switchWaiter.current = undefined;
        resolve?.();
    }, [phase]);

    const pairWith = useCallback(async (target: IMobileConnectionTarget, mode: "pair" | "repair"): Promise<PairOutcome> => {
        const deviceName = buildDeviceName({
            platform: Platform.OS,
            deviceName: Device.deviceName,
            modelName: Device.modelName,
            fallback: platformFallbackName(),
            date: new Date(),
        });
        const input = {
            deviceName,
            ...(installTimeRef.current !== undefined ? { installTime: installTimeRef.current } : {}),
        };
        let switched = false;
        const beforeSwitch = () => new Promise<void>((resolve) => {
            switched = true;
            switchWaiter.current = resolve;
            setSwitchingTo(target.name);
            setPhase("switching");
        });
        const outcome = mode === "repair" ? await client.repair(target, input, { beforeSwitch }) : await client.pair(target, input);
        setSwitchingTo(undefined);
        if (outcome.kind === "paired") {
            setSession(outcome.session);
            setEndpoints(client.getEndpoints());
            setUser(outcome.user);
            setNotice(undefined);
            setPhase("connected");
        } else if (switched) {
            // Home is gone already (its settings cannot show this): back to the untouched old session.
            if (client.getSession()) {
                setPhase("home");
                Alert.alert("Could not connect", repairMessage(outcome, target.name) ?? "Pairing failed.");
            } else {
                toScan(undefined);
            }
        }
        return outcome;
    }, [client, toScan]);

    const pair = useCallback((target: IMobileConnectionTarget) => pairWith(target, "pair"), [pairWith]);
    const repair = useCallback((target: IMobileConnectionTarget) => pairWith(target, "repair"), [pairWith]);

    const changeAddress = useCallback(async (input: string): Promise<ChangeAddressOutcome> => {
        const outcome = await client.changeApiBase(input);
        if (outcome.kind === "changed") {
            setSession(outcome.session);
            setEndpoints(client.getEndpoints());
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
        switchingTo,
        pair,
        continueToHome,
        setUser,
        switchTenant,
        logout,
        changeAddress,
        repair,
    }), [client, phase, session, endpoints, user, notice, switchingTo, pair, continueToHome, switchTenant, logout, changeAddress, repair]);

    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
