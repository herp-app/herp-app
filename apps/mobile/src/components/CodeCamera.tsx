import { CameraView, useCameraPermissions, type BarcodeScanningResult, type BarcodeType } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { cameraSettingsHint } from "../app/permissionHints";
import { useForeground } from "../app/useForeground";
import { useLatest } from "../app/useLatest";
import { colors, font, radius, spacing } from "../theme/theme";
import { Button } from "./Button";

/**
 * @file Reusable camera code reader. It holds the camera permission flow, the viewfinder, and a
 * scanned guard so one code is reported once. The permission is asked once and read again on
 * foreground. When it is off, a text hint shows, with no link to the system settings.
 * `onCode` decides what happens next. An invalid code shows a red badge for 2 s, then scanning
 * resumes. A skipped code is not the one wanted, for example another code in view. It shows a
 * neutral hint briefly and scanning goes on at once. An accepted code keeps the guard set until
 * `paused` toggles or the camera remounts. A refused or skipped read may name its own badge text
 * (`ICodeRefusal`), for example why this code does not fit here. Used by the scan-to-connect
 * screen, the settings, the code scan task (`ScannerOverlay`) and the home scan button
 * (`TriggerScanOverlay`).
 */

/** How long an invalid code stays marked before scanning resumes. */
export const INVALID_CODE_MS = 2_000;

/** How long the hint of a skipped code stays after the last skipped read. */
export const SKIPPED_CODE_MS = 1_200;

/** What `onCode` makes of a read code: take it, refuse it (badge, pause), or pass it over and keep scanning. */
export type CodeVerdict = "accept" | "invalid" | "skip";

/** A refused or skipped read with its own badge text instead of `invalidLabel` / `skipLabel`. */
export interface ICodeRefusal {
    verdict: "invalid" | "skip";
    label: string;
}

/** The answer of `onCode`. */
export type CodeReadResult = CodeVerdict | ICodeRefusal;

/**
 * Camera permission as the camera area sees it: "denied" was refused here but may be asked again
 * (Android after the first "Don't allow"), "blocked" cannot be asked any more.
 */
export type CameraPermissionState = "pending" | "granted" | "askable" | "denied" | "blocked";

export interface ICodeCameraProps {
    /** Square edge in points. */
    size: number;
    barcodeTypes: BarcodeType[];
    /** A read code; return "invalid" to show the badge and keep scanning (optionally with its own text). */
    onCode: (code: { data: string; type: string }) => CodeReadResult;
    /** Stops reading (the preview stays). Turning it off again re-arms the guard. */
    paused?: boolean;
    torch?: boolean;
    /** Badge text for an invalid code. */
    invalidLabel?: string;
    /** Hint text for a skipped code. */
    skipLabel?: string;
    /** What the code is for, in the permission hint: "herp needs the camera to scan …". */
    purpose?: string;
    /** Reports the permission state, e.g. to offer pasting instead when the camera is off. */
    onPermission?: (state: CameraPermissionState) => void;
}

export function CodeCamera({
    size,
    barcodeTypes,
    onCode,
    paused = false,
    torch = false,
    invalidLabel = "Not a valid code",
    skipLabel = "Not matching",
    purpose = "the code",
    onPermission,
}: ICodeCameraProps) {
    const [permission, requestPermission, getPermission] = useCameraPermissions();
    const asked = useRef(false);
    /** A permission request of this camera has come back (granted or not). */
    const [requested, setRequested] = useState(false);
    const scannedRef = useRef(false);
    /** The badge text of the invalid code shown, undefined while none is. */
    const [invalidText, setInvalidText] = useState<string | undefined>(undefined);
    const invalid = invalidText !== undefined;
    const invalidTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    /** The hint text of the skipped code shown, undefined while none is. */
    const [skippedText, setSkippedText] = useState<string | undefined>(undefined);
    const skippedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const latest = useLatest({ onCode, onPermission, invalidLabel, skipLabel });

    const permissionState: CameraPermissionState = !permission
        ? "pending"
        : permission.granted ? "granted" : !permission.canAskAgain ? "blocked" : requested ? "denied" : "askable";

    useEffect(() => {
        latest.current.onPermission?.(permissionState);
    }, [latest, permissionState]);

    // Ask once on first show; afterwards the button or the system settings take over.
    useEffect(() => {
        if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
        asked.current = true;
        requestPermission().then(() => setRequested(true), () => undefined);
    }, [permission, requestPermission]);

    // The user may have changed the permission in the system settings meanwhile.
    useForeground({
        onForeground: () => {
            getPermission().catch(() => undefined);
        },
    });

    // Resuming re-arms the guard.
    useEffect(() => {
        if (!paused) scannedRef.current = false;
    }, [paused]);

    useEffect(() => () => {
        if (invalidTimer.current !== undefined) clearTimeout(invalidTimer.current);
        if (skippedTimer.current !== undefined) clearTimeout(skippedTimer.current);
    }, []);

    const onBarcodeScanned = useCallback((result: BarcodeScanningResult) => {
        // The native side reports the same code many times per second.
        if (scannedRef.current) return;
        scannedRef.current = true;
        const answer = latest.current.onCode({ data: result.data, type: result.type });
        if (answer === "accept") return;
        const verdict = typeof answer === "string" ? answer : answer.verdict;
        if (verdict === "skip") {
            // Reported many times per second while in view: the hint stays until it is gone.
            scannedRef.current = false;
            setSkippedText(typeof answer === "string" ? latest.current.skipLabel : answer.label);
            if (skippedTimer.current !== undefined) clearTimeout(skippedTimer.current);
            skippedTimer.current = setTimeout(() => {
                skippedTimer.current = undefined;
                setSkippedText(undefined);
            }, SKIPPED_CODE_MS);
            return;
        }
        setInvalidText(typeof answer === "string" ? latest.current.invalidLabel : answer.label);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
        if (invalidTimer.current !== undefined) clearTimeout(invalidTimer.current);
        invalidTimer.current = setTimeout(() => {
            invalidTimer.current = undefined;
            setInvalidText(undefined);
            scannedRef.current = false;
        }, INVALID_CODE_MS);
    }, [latest]);

    const requestAgain = useCallback(() => {
        requestPermission().then(() => setRequested(true), () => undefined);
    }, [requestPermission]);

    const frame = { width: size, height: size };

    if (permissionState === "pending") {
        return <View style={[styles.camera, frame, styles.center]}><ActivityIndicator color={colors.text} /></View>;
    }

    if (permissionState !== "granted") {
        return (
            <View style={[styles.camera, frame, styles.center, styles.blocked]}>
                {permissionState === "askable" || permissionState === "denied"
                    ? (
                        <>
                            <Text style={styles.blockedText}>herp needs the camera to scan {purpose}.</Text>
                            <Button label="Allow camera" onPress={requestAgain} />
                        </>
                    )
                    : (
                        <>
                            <Text style={styles.blockedText}>Camera access is off.</Text>
                            <Text style={styles.blockedHint}>{cameraSettingsHint(Platform.OS)}</Text>
                        </>
                    )}
            </View>
        );
    }

    return (
        <View style={[styles.camera, frame]}>
            <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={torch}
                barcodeScannerSettings={{ barcodeTypes }}
                onBarcodeScanned={paused || invalid ? undefined : onBarcodeScanned}
            />
            <Viewfinder size={size} invalid={invalid} />
            {invalid && (
                <View style={styles.invalidBadge}>
                    <Text style={styles.invalidText}>{invalidText}</Text>
                </View>
            )}
            {!invalid && skippedText !== undefined && !paused && (
                <View style={[styles.invalidBadge, styles.skippedBadge]}>
                    <Text style={styles.invalidText}>{skippedText}</Text>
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

const styles = StyleSheet.create({
    camera: {
        borderRadius: radius.lg * 1.5,
        overflow: "hidden",
        backgroundColor: colors.background,
    },
    center: {
        alignItems: "center",
        justifyContent: "center",
    },
    blocked: {
        padding: spacing.xl,
        gap: spacing.lg,
        backgroundColor: colors.surfaceRaised,
    },
    blockedText: {
        color: colors.text,
        fontSize: font.body,
        textAlign: "center",
    },
    blockedHint: {
        color: colors.textSecondary,
        fontSize: font.footnote,
        textAlign: "center",
    },
    invalidBadge: {
        position: "absolute",
        bottom: spacing.lg,
        alignSelf: "center",
        /** A longer hint wraps inside the camera instead of running past its edges. */
        maxWidth: "88%",
        backgroundColor: colors.error,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    skippedBadge: {
        backgroundColor: colors.surfaceRaised,
    },
    invalidText: {
        color: colors.text,
        fontSize: font.footnote,
        fontWeight: "600",
        textAlign: "center",
    },
});
