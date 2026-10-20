import * as Haptics from "expo-haptics";
import type { IMobileConnectionTarget } from "herp-types/mobile";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Image,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ALLOW_HTTP } from "../app/appVariant";
import { LOCAL_NETWORK_HINT } from "../app/permissionHints";
import { WORDMARK, WORDMARK_ASPECT } from "../assets/images";
import { Button } from "../components/Button";
import { CodeCamera, type CameraPermissionState, type CodeReadResult } from "../components/CodeCamera";
import { ConnectHelp } from "../components/ConnectHelp";
import { GlassIconButton } from "../components/GlassButton";
import { useLiquidGlass } from "../components/GlassSurface";
import { PasteConnection } from "../components/PasteConnection";
import { Sheet } from "../components/Sheet";
import { connectScanRead } from "../run/scanRead";
import { useSession } from "../session/SessionContext";
import type { PairOutcome } from "../session/sessionClient";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Scan-to-connect screen: reads the connection QR code with `CodeCamera`, parses it and pairs
 * through the session; handles pairing failures. A herp scan code (a printed workflow code) is
 * refused with "Connect first", anything else as not a connection code. Pasting the code is offered when the camera is
 * off (and always in dev builds); a "?" opens the connect help (a Liquid Glass button on iOS 26+).
 */

const QR_ONLY: ["qr"] = ["qr"];

type ScanState =
    | { kind: "camera" }
    | { kind: "pairing"; target: IMobileConnectionTarget }
    | { kind: "result"; target: IMobileConnectionTarget; outcome: Exclude<PairOutcome, { kind: "paired" }> };

/**
 * Scan to connect (plan §4 "Scan"): the camera reads the browser's connection QR code, the code is
 * parsed with `parseMobileConnection` (`connectScanRead`), and the session client pairs (health
 * probe first, so the one-time token is never spent on an unreachable server).
 */
export function ScanScreen() {
    const { pair, notice } = useSession();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const glass = useLiquidGlass();
    const [state, setState] = useState<ScanState>({ kind: "camera" });
    const [camera, setCamera] = useState<CameraPermissionState>("pending");
    const [helpOpen, setHelpOpen] = useState(false);
    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const startPairing = useCallback((target: IMobileConnectionTarget) => {
        setState({ kind: "pairing", target });
    }, []);

    const onCode = useCallback(({ data }: { data: string }): CodeReadResult => {
        const read = connectScanRead(data, { allowHttp: ALLOW_HTTP });
        if (read.kind === "refuse") return { verdict: "invalid", label: read.text };
        // The camera unmounts with this state change; the haptic follows in the pairing effect.
        startPairing(read.target);
        return "accept";
    }, [startPairing]);

    const pairingTarget = state.kind === "pairing" ? state.target : undefined;
    useEffect(() => {
        if (!pairingTarget) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        void pair(pairingTarget).then((outcome) => {
            if (!mounted.current || outcome.kind === "paired") return;
            setState({ kind: "result", target: pairingTarget, outcome });
        }, () => {
            if (!mounted.current) return;
            setState({ kind: "result", target: pairingTarget, outcome: { kind: "failed", status: undefined, message: "Pairing failed" } });
        });
    }, [pairingTarget, pair]);

    const scanAgain = useCallback(() => {
        setState({ kind: "camera" });
    }, []);

    const retryPairing = useCallback(() => {
        if (state.kind === "result") setState({ kind: "pairing", target: state.target });
    }, [state]);

    const openHelp = useCallback(() => setHelpOpen(true), []);
    const closeHelp = useCallback(() => setHelpOpen(false), []);

    const cameraSize = Math.min(width - spacing.xxl * 2, 320);
    // Pasting is the way in once the camera was refused (asked again or not); dev builds always offer it.
    const offerPaste = __DEV__ || camera === "denied" || camera === "blocked";

    return (
        // "padding" on Android too: the activity is edge-to-edge, so adjustResize does not resize.
        <KeyboardAvoidingView style={styles.root} behavior="padding">
            <ScrollView
                contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}
                keyboardShouldPersistTaps="handled"
            >
                <Image source={WORDMARK} style={{ width: 88, height: 88 / WORDMARK_ASPECT }} resizeMode="contain" accessibilityLabel="herp" />
                {notice === "sessionEnded" && state.kind === "camera" && (
                    <View style={styles.notice}>
                        <Text style={styles.noticeText}>Session ended</Text>
                    </View>
                )}

                {state.kind === "camera" && (
                    <>
                        <Text style={styles.title}>Scan to connect to herp</Text>
                        <CodeCamera
                            size={cameraSize}
                            barcodeTypes={QR_ONLY}
                            onCode={onCode}
                            purpose="the connection code"
                            onPermission={setCamera}
                        />
                        {offerPaste && <PasteConnection onTarget={startPairing} style={{ width: cameraSize }} />}
                    </>
                )}

                {state.kind === "pairing" && (
                    <View style={styles.status}>
                        <ActivityIndicator color={colors.text} size="large" />
                        <Text style={styles.statusTitle}>Connecting to {state.target.name}…</Text>
                    </View>
                )}

                {state.kind === "result" && (
                    <PairFailure target={state.target} outcome={state.outcome} onRetry={retryPairing} onScanAgain={scanAgain} />
                )}
            </ScrollView>

            <GlassIconButton
                glass={glass}
                icon="help-outline"
                glassIcon="question-mark"
                accessibilityLabel="How to connect"
                onPress={openHelp}
                plain={PLAIN_HELP}
                style={[styles.helpPlace, { top: insets.top + spacing.sm }]}
            />

            <Sheet visible={helpOpen} title="How to connect" onClose={closeHelp}>
                <ConnectHelp />
            </Sheet>
        </KeyboardAvoidingView>
    );
}

interface IPairFailureProps {
    target: IMobileConnectionTarget;
    outcome: Exclude<PairOutcome, { kind: "paired" }>;
    onRetry: () => void;
    onScanAgain: () => void;
}

function PairFailure({ target, outcome, onRetry, onScanAgain }: IPairFailureProps) {
    if (outcome.kind === "unreachable") {
        // The token was not sent: trying the same code again is fine.
        return (
            <View style={styles.status}>
                <Text style={styles.statusTitle}>Cannot reach {target.name}</Text>
                <Text style={styles.statusText}>{target.ssid ? `Are you on ${target.ssid}?` : "Is this phone on the right network?"}</Text>
                {Platform.OS === "ios" && <Text style={styles.hint}>{LOCAL_NETWORK_HINT}</Text>}
                <Button label="Retry" onPress={onRetry} style={styles.wide} />
                <Button label="Scan again" variant="plain" onPress={onScanAgain} />
            </View>
        );
    }
    const message = outcome.kind === "rejected"
        ? "Code expired or already used"
        : outcome.kind === "offline"
            ? "The connection was lost while pairing. Scan a new code."
            : outcome.message;
    return (
        <View style={styles.status}>
            <Text style={styles.statusTitle}>Could not connect</Text>
            <Text style={styles.statusText}>{message}</Text>
            <Button label="Scan again" onPress={onScanAgain} style={styles.wide} />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: colors.background,
    },
    content: {
        flexGrow: 1,
        alignItems: "center",
        paddingHorizontal: spacing.xl,
        gap: spacing.xl,
    },
    title: {
        color: colors.text,
        fontSize: font.title,
        fontWeight: "600",
        textAlign: "center",
    },
    notice: {
        backgroundColor: colors.surface,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    noticeText: {
        color: colors.warning,
        fontSize: font.footnote,
        fontWeight: "600",
    },
    status: {
        alignItems: "center",
        gap: spacing.lg,
        paddingTop: spacing.xl,
        alignSelf: "stretch",
    },
    statusTitle: {
        color: colors.text,
        fontSize: font.title,
        fontWeight: "600",
        textAlign: "center",
    },
    statusText: {
        color: colors.textSecondary,
        fontSize: font.body,
        textAlign: "center",
    },
    wide: {
        alignSelf: "stretch",
    },
    hint: {
        color: colors.textTertiary,
        fontSize: font.footnote,
        textAlign: "center",
    },
    helpPlace: {
        position: "absolute",
        right: spacing.lg,
    },
    helpPlain: {
        padding: spacing.xs,
        borderRadius: radius.pill,
    },
    pressed: {
        opacity: 0.6,
    },
});

/** The help button without glass, unchanged from before glass. */
const PLAIN_HELP = { size: 26, color: colors.textSecondary, hitSlop: 8, style: styles.helpPlain, pressedStyle: styles.pressed };
