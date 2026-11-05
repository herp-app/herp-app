import * as Application from "expo-application";
import * as Device from "expo-device";
import * as Haptics from "expo-haptics";
import { parseMobileConnection, type IMobileConnectionTarget } from "herp-types/mobile";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { ALLOW_HTTP, IS_DEV_VARIANT } from "../app/appVariant";
import { formatDay, hostOf } from "../home/homeModel";
import { changeAddressMessage, repairMessage } from "../home/settingsModel";
import { useSession } from "../session/SessionContext";
import type { IStoredSession } from "../session/sessionStore";
import { colors, font, radius, spacing } from "../theme/theme";
import { Button } from "./Button";
import { CodeCamera, type CodeVerdict } from "./CodeCamera";
import { PasteConnection } from "./PasteConnection";
import { SheetGroup, SheetLinkRow, SheetRow } from "./Sheet";

/**
 * @file Settings page of the profile sheet. It shows the connection with its name, address and
 * WLAN. "Change address" moves to another address of the same server and checks it before it is
 * stored. "Connect with a new code" takes a scanned or pasted code. It pairs first, and the old
 * session stays when that fails. The page also shows the device, a link to the connect help, and
 * about.
 */

const QR_ONLY: ["qr"] = ["qr"];

type Panel = "none" | "address" | "code";

export interface ISettingsPageProps {
    session: IStoredSession;
    origin: string;
    onHelp: () => void;
}

export function SettingsPage({ session, origin, onHelp }: ISettingsPageProps) {
    const [panel, setPanel] = useState<Panel>("none");
    const toggle = useCallback((next: Panel) => setPanel((current) => (current === next ? "none" : next)), []);
    const openAddress = useCallback(() => toggle("address"), [toggle]);
    const openCode = useCallback(() => toggle("code"), [toggle]);
    const closePanel = useCallback(() => setPanel("none"), []);

    const version = [Application.nativeApplicationVersion, Application.nativeBuildVersion ? `(${Application.nativeBuildVersion})` : undefined]
        .filter(Boolean)
        .join(" ");
    const system = [Device.osName, Device.osVersion].filter(Boolean).join(" ");

    return (
        <>
            <Text style={styles.section}>Connection</Text>
            <SheetGroup>
                <SheetRow label="Server" value={session.name} />
                <SheetRow label="Address" value={origin} />
                <SheetRow label="WLAN" value={session.ssid} />
                <SheetLinkRow label="Change address" icon="edit" onPress={openAddress} />
                {panel === "address" && <ChangeAddressPanel origin={origin} onDone={closePanel} />}
                <SheetLinkRow label="Connect with a new code" icon="qr-code-scanner" onPress={openCode} />
                {panel === "code" && <NewCodePanel serverName={session.name} />}
            </SheetGroup>

            <Text style={styles.section}>Device</Text>
            <SheetGroup>
                <SheetRow label="This device" value={session.deviceName} />
                <SheetRow label="Model" value={Device.modelName ?? undefined} />
                <SheetRow label="System" value={system || undefined} />
                <SheetRow label="Session until" value={formatDay(session.refreshExpiresAt)} />
            </SheetGroup>

            <Text style={styles.section}>Help</Text>
            <SheetGroup>
                <SheetLinkRow label="How to connect" icon="help-outline" onPress={onHelp} />
            </SheetGroup>

            <Text style={styles.section}>About</Text>
            <SheetGroup>
                <SheetRow label="App" value={Application.applicationName ?? "herp"} />
                <SheetRow label="Version" value={version || undefined} />
                <SheetRow label="Build" value={IS_DEV_VARIANT ? "Development (http allowed)" : "Release"} />
            </SheetGroup>
        </>
    );
}

/**
 * "Change address": the same server under another address. The session client checks it (health,
 * same user with the current access token) before anything is stored; home reloads on success.
 */
function ChangeAddressPanel({ origin, onDone }: { origin: string; onDone: () => void }) {
    const { changeAddress } = useSession();
    const [address, setAddress] = useState(origin);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | undefined>(undefined);
    const mounted = useMounted();

    const submit = useCallback(() => {
        setBusy(true);
        setMessage(undefined);
        changeAddress(address).then((outcome) => {
            if (outcome.kind === "changed") {
                // Home remounts at the new address, which closes this sheet.
                Alert.alert("Address changed", `herp now connects to ${hostOf(outcome.session.apiBase)}.`);
                return;
            }
            if (!mounted.current) return;
            setBusy(false);
            setMessage(changeAddressMessage(outcome));
        }, () => {
            if (!mounted.current) return;
            setBusy(false);
            setMessage("The address could not be checked.");
        });
    }, [address, changeAddress, mounted]);

    return (
        <View style={styles.panel}>
            <Text style={styles.panelText}>The same herp server under a new address, e.g. after a move. Your session is checked there before it is used.</Text>
            <TextInput
                value={address}
                onChangeText={setAddress}
                placeholder="herp.example.com"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                keyboardType="url"
                inputMode="url"
                returnKeyType="done"
                onSubmitEditing={submit}
                editable={!busy}
                style={styles.input}
                accessibilityLabel="Server address"
            />
            {message && <Text style={styles.error}>{message}</Text>}
            <View style={styles.buttons}>
                <Button label="Cancel" variant="plain" onPress={onDone} disabled={busy} style={styles.flex} />
                <Button label="Check and save" onPress={submit} busy={busy} disabled={address.trim().length === 0} style={styles.flex} />
            </View>
        </View>
    );
}

/**
 * "Connect with a new code": scan or paste a connection code, confirm, then pair. Pairing comes
 * first; only then the old session is logged out, so a failure keeps everything as it was. On
 * success the connected screen follows.
 */
function NewCodePanel({ serverName }: { serverName: string }) {
    const { repair } = useSession();
    const { width } = useWindowDimensions();
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | undefined>(undefined);
    const [paused, setPaused] = useState(false);
    const mounted = useMounted();

    const connect = useCallback((target: IMobileConnectionTarget) => {
        setPaused(true);
        setMessage(undefined);
        const resume = () => {
            if (mounted.current) setPaused(false);
        };
        Alert.alert(
            `Connect to ${target.name}?`,
            `This phone disconnects from ${serverName} once the new connection works.`,
            [
                { text: "Cancel", style: "cancel", onPress: resume },
                {
                    text: "Connect",
                    onPress: () => {
                        setBusy(true);
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
                        repair(target).then((outcome) => {
                            if (!mounted.current || outcome.kind === "paired") return;
                            setBusy(false);
                            setPaused(false);
                            setMessage(repairMessage(outcome, target.name));
                        }, () => {
                            if (!mounted.current) return;
                            setBusy(false);
                            setPaused(false);
                            setMessage("Pairing failed.");
                        });
                    },
                },
            ],
            { cancelable: true, onDismiss: resume },
        );
    }, [mounted, repair, serverName]);

    const onCode = useCallback(({ data }: { data: string }): CodeVerdict => {
        const target = parseMobileConnection(data, { allowHttp: ALLOW_HTTP });
        if (!target) return "invalid";
        connect(target);
        return "accept";
    }, [connect]);

    // Group padding on both sides, and the sheet's own.
    const cameraSize = Math.min(width - spacing.lg * 4, 280);

    return (
        <View style={styles.panel}>
            <Text style={styles.panelText}>In the browser: user menu → Connect phone. The new connection replaces this one.</Text>
            {busy
                ? (
                    <View style={styles.busy}>
                        <ActivityIndicator color={colors.text} />
                        <Text style={styles.panelText}>Connecting…</Text>
                    </View>
                )
                : (
                    <>
                        <View style={styles.camera}>
                            <CodeCamera
                                size={cameraSize}
                                barcodeTypes={QR_ONLY}
                                onCode={onCode}
                                paused={paused}
                                invalidLabel="Not a herp connection code"
                                purpose="the connection code"
                            />
                        </View>
                        <PasteConnection onTarget={connect} />
                    </>
                )}
            {message && <Text style={styles.error}>{message}</Text>}
        </View>
    );
}

/** A ref that is false once the component unmounted (async results then go nowhere). */
function useMounted() {
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    return mounted;
}

const styles = StyleSheet.create({
    section: {
        color: colors.textSecondary,
        fontSize: font.footnote,
        fontWeight: "600",
        textTransform: "uppercase",
        letterSpacing: 0.5,
        marginBottom: -spacing.sm,
    },
    panel: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.md,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.separator,
    },
    panelText: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    input: {
        minHeight: 44,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        color: colors.text,
        paddingHorizontal: spacing.md,
        fontSize: font.body,
    },
    error: {
        color: colors.error,
        fontSize: font.footnote,
    },
    buttons: {
        flexDirection: "row",
        gap: spacing.sm,
    },
    flex: {
        flex: 1,
    },
    camera: {
        alignItems: "center",
    },
    busy: {
        alignItems: "center",
        gap: spacing.sm,
        paddingVertical: spacing.xl,
    },
});
