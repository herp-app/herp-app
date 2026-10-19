import type { IMobileTrigger, IWorkflowMessageSignal, IWorkflowTaskWire } from "herp-types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    BackHandler,
    Image,
    Linking,
    Platform,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useForeground } from "../app/useForeground";
import { useLatest } from "../app/useLatest";
import { LOGO, LOGO_ASPECT } from "../assets/images";
import { TenantLogo, UserAvatar } from "../components/Avatars";
import { BottomBar } from "../components/BottomBar";
import { Button } from "../components/Button";
import { MessageBanner, type IBannerMessage } from "../components/MessageBanner";
import { OpenTasksSection } from "../components/OpenTasksSection";
import { ProfileSheet } from "../components/ProfileSheet";
import { StatusStrip } from "../components/StatusStrip";
import { TenantSheet } from "../components/TenantSheet";
import { TriggerCard } from "../components/TriggerCard";
import { activeTenant, groupTriggers, hostOf, initials, otherTenantHids, triggerKey } from "../home/homeModel";
import { tenantSwitchBlock } from "../home/tenantSwitch";
import type { IImageRefresh } from "../media/assetImage";
import { useHomeData } from "../home/useHomeData";
import { useTenantSwitch } from "../home/useTenantSwitch";
import { useWorkflowMessages } from "../messages/useWorkflowMessages";
import { useRun } from "../run/useRun";
import { topEntry, visibleEntries } from "../run/webStack";
import { useSession } from "../session/SessionContext";
import type { IStoredSession, IServerEndpoints } from "../session/sessionStore";
import { colors, font, spacing } from "../theme/theme";
import { RESUME_MIN_BACKGROUND_MS } from "../web/shellBridge";
import type { IWebScreenHandle } from "../web/WebScreen";
import { WebStackView } from "../web/WebStackView";

/**
 * @file Home screen of a paired session: trigger cards, open tasks, offline and error states, bottom
 * bar with profile and tenant sheets, status strip, message banners and the WebView stack on top.
 * Wires lifecycle, Android back and tenant switching to `useHomeData`, `useRun` and `useTenantSwitch`.
 */

/** Banners queued at most; older ones are dropped. */
const MAX_BANNERS = 3;
const GRID_GAP = spacing.md;

/** Home (plan §4/§5) for a stored session; renders nothing until the endpoints are known. */
export function HomeScreen() {
    const { session, endpoints } = useSession();
    if (!session || !endpoints) return <View style={styles.root} />;
    return <Home session={session} endpoints={endpoints} />;
}

function Home({ session, endpoints }: { session: IStoredSession; endpoints: IServerEndpoints }) {
    const { client, user, setUser, switchTenant, logout } = useSession();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const data = useHomeData(client, setUser);
    const run = useRun({ client, endpoints, refreshTasks: data.refreshTasks, refreshTriggers: data.refreshTriggers });
    const handles = useRef(new Map<string, IWebScreenHandle>());
    const [sheet, setSheet] = useState<"profile" | "tenant" | undefined>(undefined);
    const [banners, setBanners] = useState<IBannerMessage[]>([]);
    const bannerSeq = useRef(0);

    // ── Lifecycle ─────────────────────────────────────────────────

    const foreground = useForeground({
        onBackground: () => run.suspend(),
        onForeground: (backgroundMs) => {
            run.resume();
            if (backgroundMs < RESUME_MIN_BACKGROUND_MS) return;
            for (const handle of handles.current.values()) handle.resume();
            data.refresh();
        },
    });

    const onMessage = useCallback((signal: IWorkflowMessageSignal) => {
        bannerSeq.current += 1;
        const id = bannerSeq.current;
        setBanners((current) => [...current, { id, signal }].slice(-MAX_BANNERS));
    }, []);
    const dismissBanner = useCallback((id: number) => {
        setBanners((current) => current.filter((banner) => banner.id !== id));
    }, []);
    useWorkflowMessages(client, endpoints.origin, foreground, onMessage);

    // Android back: an open sheet handles it itself (Modal), then the top WebView, then the system.
    const stackRef = useLatest(run.stack);
    const pageHandlers = useLatest(run.page);
    useEffect(() => {
        const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
            const top = topEntry(stackRef.current);
            if (!top) return false;
            const handle = handles.current.get(top.key);
            if (handle) handle.back();
            else pageHandlers.current.onClose(top.key);
            return true;
        });
        return () => subscription.remove();
    }, [pageHandlers, stackRef]);

    // ── Tenant ────────────────────────────────────────────────────

    const closeSheet = useCallback(() => setSheet(undefined), []);
    const block = tenantSwitchBlock({ running: run.busy, openPages: visibleEntries(run.stack).length });
    const tenantSwitch = useTenantSwitch({ current: session.tenant, tenants: data.tenants, block, isBlocked: run.isActive, switchTenant, onSwitched: closeSheet });
    // While the new tenant is written, no run starts: it would start in the old tenant and its
    // pages would open in the new one. The cards and Open tasks are blocked meanwhile.
    const switchingTenant = tenantSwitch.state.kind === "switching";
    const isSwitching = tenantSwitch.isSwitching;
    const runStartTrigger = run.startTrigger;
    const runOpenTask = run.openTask;
    const startTrigger = useCallback((trigger: IMobileTrigger) => {
        if (!isSwitching()) runStartTrigger(trigger);
    }, [isSwitching, runStartTrigger]);
    const openTask = useCallback((task: IWorkflowTaskWire) => {
        if (!isSwitching()) runOpenTask(task);
    }, [isSwitching, runOpenTask]);
    const dismissSwitch = tenantSwitch.dismiss;
    const onTenantSheetClose = useCallback(() => {
        dismissSwitch();
        closeSheet();
    }, [closeSheet, dismissSwitch]);

    // A new tenant (a tap, or the automatic choice of the first one): a prewarmed page booted for
    // the old tenant goes, and everything tenant-scoped loads again. The session client already
    // sends the new `x-tenant`; answers of the old one still under way are dropped.
    const refresh = data.refresh;
    const dropPrewarmed = run.dropPrewarmed;
    const shownTenant = useRef(session.tenant);
    useEffect(() => {
        if (shownTenant.current === session.tenant) return;
        shownTenant.current = session.tenant;
        dropPrewarmed();
        refresh({ reset: true });
    }, [dropPrewarmed, refresh, session.tenant]);

    // ── Rendering ─────────────────────────────────────────────────

    const groups = useMemo(() => groupTriggers(data.triggers), [data.triggers]);
    const cardWidth = Math.floor((width - spacing.lg * 2 - GRID_GAP) / 2);
    const tenant = activeTenant(session.tenant, data.tenants);
    const otherTenants = useMemo(() => otherTenantHids(session.tenant, data.tenants), [data.tenants, session.tenant]);
    // One cache version per home session: a replaced logo or avatar shows after the next start.
    const [imageVersion] = useState(() => Date.now().toString(36));
    const imageRefresh = useMemo<IImageRefresh>(() => ({ version: imageVersion, retrySignal: data.generation }), [data.generation, imageVersion]);
    const onPull = useCallback(() => refresh({ pull: true }), [refresh]);
    const userInitials = initials(user);

    const offline = data.state === "offline";

    return (
        <View style={styles.root}>
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.md }]}
                refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={onPull} tintColor={colors.text} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
            >
                <View style={styles.header}>
                    <Image source={LOGO} style={{ width: 30, height: 30 / LOGO_ASPECT }} resizeMode="contain" accessibilityLabel="herp" />
                    <Text style={styles.instance} numberOfLines={1}>{session.name}</Text>
                </View>

                {data.state === "loading" && <ActivityIndicator color={colors.text} style={styles.loading} />}

                {offline && <OfflineHome session={session} origin={endpoints.origin} onRetry={onPull} retrying={data.refreshing} />}

                {data.state === "error" && (
                    <View style={styles.message}>
                        <Text style={styles.messageTitle}>Could not load your workflows</Text>
                        {data.errorMessage ? <Text style={styles.messageText}>{data.errorMessage}</Text> : null}
                        <Button label="Retry" onPress={onPull} busy={data.refreshing} style={styles.wide} />
                    </View>
                )}

                {data.state === "ready" && (
                    <>
                        <OpenTasksSection tasks={data.tasks} blocked={run.busy || switchingTenant} onOpen={openTask} />
                        {groups.map((group) => (
                            <View key={group.group ?? ""} style={styles.group}>
                                {group.group !== undefined && <Text style={styles.groupHeader} accessibilityRole="header">{group.group}</Text>}
                                <View style={styles.grid}>
                                    {group.triggers.map((trigger) => {
                                        const key = triggerKey(trigger);
                                        return (
                                            <TriggerCard
                                                key={key}
                                                trigger={trigger}
                                                width={cardWidth}
                                                starting={run.startingKey === key}
                                                blocked={(run.busy && run.startingKey !== key) || switchingTenant}
                                                onPress={startTrigger}
                                            />
                                        );
                                    })}
                                </View>
                            </View>
                        ))}
                        {groups.length === 0 && (
                            <View style={styles.message}>
                                <Text style={styles.messageText}>No workflows for this phone yet</Text>
                            </View>
                        )}
                    </>
                )}
            </ScrollView>

            <StatusStrip status={run.status} onDismiss={run.dismissStatus} />
            <BottomBar
                avatar={<UserAvatar client={client} avatar={user?.avatar} initials={userInitials} tenant={session.tenant} otherTenants={otherTenants} refresh={imageRefresh} size={32} />}
                username={user?.username ?? user?.realName ?? ""}
                tenant={tenant.label}
                tenantLogo={<TenantLogo client={client} logo={tenant.logo} owner={session.tenant} sessionTenant={session.tenant} refresh={imageRefresh} size={22} />}
                onProfile={() => setSheet("profile")}
                onTenant={() => setSheet("tenant")}
            />

            <WebStackView
                stack={run.stack}
                endpoints={endpoints}
                tenant={session.tenant}
                client={client}
                handlers={run.page}
                handles={handles}
            />

            <MessageBanner message={banners[0]} onDismiss={dismissBanner} />

            <ProfileSheet
                visible={sheet === "profile"}
                onClose={closeSheet}
                user={user}
                avatar={<UserAvatar client={client} avatar={user?.avatar} initials={userInitials} tenant={session.tenant} otherTenants={otherTenants} refresh={imageRefresh} size={72} />}
                session={session}
                origin={endpoints.origin}
                onLogout={logout}
            />
            <TenantSheet
                visible={sheet === "tenant"}
                onClose={onTenantSheetClose}
                client={client}
                tenant={session.tenant}
                tenants={data.tenants}
                imageRefresh={imageRefresh}
                onRetry={data.refreshTenants}
                switchState={tenantSwitch.state}
                block={block}
                onSelect={tenantSwitch.select}
            />
        </View>
    );
}

interface IOfflineHomeProps {
    session: IStoredSession;
    origin: string;
    retrying: boolean;
    onRetry: () => void;
}

/** A stored session whose server does not answer (plan §4 "Offline home"); the session is kept. */
function OfflineHome({ session, origin, retrying, onRetry }: IOfflineHomeProps) {
    return (
        <View style={styles.message}>
            <Text style={styles.messageTitle}>Cannot reach {hostOf(origin)}</Text>
            <Text style={styles.messageText}>{session.ssid ? `Are you on ${session.ssid}?` : "Is this phone on the right network?"}</Text>
            {Platform.OS === "ios" && (
                <>
                    <Text style={styles.messageText}>Local Network access may be off.</Text>
                    <Button
                        label="Open settings"
                        variant="secondary"
                        onPress={() => { Linking.openSettings().catch(() => undefined); }}
                        style={styles.wide}
                    />
                </>
            )}
            <Button label="Retry" onPress={onRetry} busy={retrying} style={styles.wide} />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: colors.background,
    },
    scroll: {
        flex: 1,
    },
    content: {
        paddingHorizontal: spacing.lg,
        paddingBottom: spacing.xl,
        gap: spacing.xl,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
    },
    instance: {
        flex: 1,
        color: colors.text,
        fontSize: font.largeTitle,
        fontWeight: "700",
    },
    group: {
        gap: spacing.sm,
    },
    groupHeader: {
        color: colors.textSecondary,
        fontSize: font.footnote,
        fontWeight: "600",
        textTransform: "uppercase",
        letterSpacing: 0.5,
    },
    grid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: GRID_GAP,
    },
    message: {
        alignItems: "center",
        gap: spacing.md,
        paddingTop: spacing.xl,
    },
    messageTitle: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
        textAlign: "center",
    },
    messageText: {
        color: colors.textSecondary,
        fontSize: font.body,
        textAlign: "center",
    },
    wide: {
        alignSelf: "stretch",
    },
    loading: {
        paddingTop: spacing.xxl,
    },
});
