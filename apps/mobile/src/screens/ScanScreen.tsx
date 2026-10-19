import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Haptics from "expo-haptics";
import { parseMobileConnection, type IMobileConnectionTarget } from "herp-types/mobile";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Image,
    KeyboardAvoidingView,
    Linking,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ALLOW_HTTP } from "../app/appVariant";
import { WORDMARK, WORDMARK_ASPECT } from "../assets/images";
import { useForeground } from "../app/useForeground";
import { Button } from "../components/Button";
import { useSession } from "../session/SessionContext";
import type { PairOutcome } from "../session/sessionClient";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Scan-to-connect screen: reads the connection QR code with the camera (dev builds can paste it),
 * parses it and pairs through the session; handles camera permission and pairing failures.
 */

/** How long "not a herp code" stays before scanning resumes. */
const INVALID_CODE_MS = 2_000;

type ScanState =
    | { kind: "camera" }
    | { kind: "pairing"; target: IMobileConnectionTarget }
    | { kind: "result"; target: IMobileConnectionTarget; outcome: Exclude<PairOutcome, { kind: "paired" }> };

/**
 * Scan to connect (plan §4 "Scan"): the camera reads the browser's connection QR code, the code is
 * parsed with `parseMobileConnection`, and the session client pairs (health probe first, so the
 * one-time token is never spent on an unreachable server).
 */
export function ScanScreen() {
    const { pair, notice } = useSession();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const [state, setState] = useState<ScanState>({ kind: "camera" });
    const [invalid, setInvalid] = useState(false);
    const [pasted, setPasted] = useState("");
    const scannedRef = useRef(false);
    const invalidTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (invalidTimer.current !== undefined) clearTimeout(invalidTimer.current);
        };
    }, []);

    const accept = useCallback((raw: string) => {
        const target = parseMobileConnection(raw, { allowHttp: ALLOW_HTTP });
        if (!target) {
            setInvalid(true);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
            if (invalidTimer.current !== undefined) clearTimeout(invalidTimer.current);
            invalidTimer.current = setTimeout(() => {
                invalidTimer.current = undefined;
                setInvalid(false);
                scannedRef.current = false;
            }, INVALID_CODE_MS);
            return;
        }
        // The camera unmounts with this state change; the haptic follows in the pairing effect.
        setInvalid(false);
        setState({ kind: "pairing", target });
    }, []);

    const onBarcodeScanned = useCallback((result: BarcodeScanningResult) => {
        // The native side reports the same code many times per second.
        if (scannedRef.current) return;
        scannedRef.current = true;
        accept(result.data);
    }, [accept]);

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
        scannedRef.current = false;
        setPasted("");
        setState({ kind: "camera" });
    }, []);

    const retryPairing = useCallback(() => {
        if (state.kind === "result") setState({ kind: "pairing", target: state.target });
    }, [state]);

    const submitPasted = useCallback(() => {
        if (pasted.trim().length === 0) return;
        accept(pasted.trim());
    }, [accept, pasted]);

    const cameraSize = Math.min(width - spacing.xxl * 2, 320);

    return (
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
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
                        <CameraArea size={cameraSize} invalid={invalid} onBarcodeScanned={invalid ? undefined : onBarcodeScanned} />
                        {__DEV__ && (
                            <View style={[styles.devPaste, { width: cameraSize }]}>
                                <TextInput
                                    value={pasted}
                                    onChangeText={setPasted}
                                    placeholder="Paste connection code (dev)"
                                    placeholderTextColor={colors.textTertiary}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    multiline
                                    style={styles.devInput}
                                />
                                <Button label="Connect" variant="secondary" onPress={submitPasted} disabled={pasted.trim().length === 0} />
                            </View>
                        )}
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
        </KeyboardAvoidingView>
    );
}

interface ICameraAreaProps {
    size: number;
    invalid: boolean;
    onBarcodeScanned: ((result: BarcodeScanningResult) => void) | undefined;
}

function CameraArea({ size, invalid, onBarcodeScanned }: ICameraAreaProps) {
    const [permission, requestPermission, getPermission] = useCameraPermissions();
    const asked = useRef(false);

    // Ask once on first show; afterwards the button or the settings take over.
    useEffect(() => {
        if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
        asked.current = true;
        requestPermission().catch(() => undefined);
    }, [permission, requestPermission]);

    // The user may have changed the permission in the settings meanwhile.
    useForeground({
        onForeground: () => {
            getPermission().catch(() => undefined);
        },
    });

    const frame = { width: size, height: size };

    if (!permission) {
        return <View style={[styles.camera, frame, styles.cameraCenter]}><ActivityIndicator color={colors.text} /></View>;
    }

    if (!permission.granted) {
        return (
            <View style={[styles.camera, frame, styles.cameraCenter, styles.cameraBlocked]}>
                <Text style={styles.blockedText}>
                    {permission.canAskAgain ? "herp needs the camera to scan the code." : "Camera access is off."}
                </Text>
                {permission.canAskAgain
                    ? <Button label="Allow camera" onPress={() => { requestPermission().catch(() => undefined); }} />
                    : <Button label="Open settings" onPress={() => { Linking.openSettings().catch(() => undefined); }} />}
            </View>
        );
    }

    return (
        <View style={[styles.camera, frame]}>
            <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={onBarcodeScanned}
            />
            <Viewfinder size={size} invalid={invalid} />
            {invalid && (
                <View style={styles.invalidBadge}>
                    <Text style={styles.invalidText}>Not a herp connection code</Text>
                </View>
            )}
        </View>
    );
}

/** Four corner marks over the camera; red while an invalid code is shown. */
function Viewfinder({ size, invalid }: { size: number; invalid: boolean }) {
    const corner = Math.round(size * 0.16);
    const inset = Math.round(size * 0.12);
    const color = invalid ? colors.error : colors.text;
    const base = { position: "absolute" as const, width: corner, height: corner, borderColor: color };
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <View style={[base, { top: inset, left: inset, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: radius.md }]} />
            <View style={[base, { top: inset, right: inset, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: radius.md }]} />
            <View style={[base, { bottom: inset, left: inset, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: radius.md }]} />
            <View style={[base, { bottom: inset, right: inset, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: radius.md }]} />
        </View>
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
                {Platform.OS === "ios" && (
                    <>
                        <Text style={styles.statusText}>Local Network access may be off.</Text>
                        <Button label="Open settings" variant="secondary" onPress={() => { Linking.openSettings().catch(() => undefined); }} style={styles.wide} />
                    </>
                )}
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
    camera: {
        borderRadius: radius.lg * 1.5,
        overflow: "hidden",
        backgroundColor: colors.surface,
    },
    cameraCenter: {
        alignItems: "center",
        justifyContent: "center",
    },
    cameraBlocked: {
        padding: spacing.xl,
        gap: spacing.lg,
    },
    blockedText: {
        color: colors.text,
        fontSize: font.body,
        textAlign: "center",
    },
    invalidBadge: {
        position: "absolute",
        bottom: spacing.lg,
        alignSelf: "center",
        backgroundColor: colors.error,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    invalidText: {
        color: colors.text,
        fontSize: font.footnote,
        fontWeight: "600",
    },
    devPaste: {
        gap: spacing.sm,
    },
    devInput: {
        minHeight: 72,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        color: colors.text,
        padding: spacing.md,
        fontSize: font.footnote,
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
});
