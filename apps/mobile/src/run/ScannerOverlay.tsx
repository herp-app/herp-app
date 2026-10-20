import * as Haptics from "expo-haptics";
import type { IWorkflowTaskScannerPresentation } from "herp-types";
import type { MobileTaskButton } from "herp-types/mobile";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useLatest } from "../app/useLatest";
import { Button } from "../components/Button";
import type { CodeVerdict } from "../components/CodeCamera";
import { GlassButton } from "../components/GlassButton";
import { useLiquidGlass } from "../components/GlassSurface";
import { ScannerFrame, useScannerCameraSize } from "../components/ScannerFrame";
import { TaskButtonRows } from "../components/TaskButtons";
import { SessionEndedError, type ISessionClient } from "../session/sessionClient";
import { colors, font, radius, spacing } from "../theme/theme";
import {
    SCANNER_SUBMIT_BUTTON,
    scannedCodeVerdict,
    scannerButtonBody,
    scannerBarcodeTypes,
    scannerSubmitBody,
    scannerSubmitErrorText,
    type IReadCode,
    type ITakenCode,
} from "./scannerTask";

/**
 * @file Native renderer of a code scan task (presentation `scanner`): a full-screen camera over home
 * that looks for the task's formats, passes over codes that are not the wanted one (another format,
 * or not matching the pattern — a brief "Not matching" hint, scanning goes on), and on a match
 * gives a haptic and submits the task's form the normal way (`POST /workflows/tasks/:id/submit`,
 * code and format as form values, the standard submit button). The run then continues as after a
 * page submit ("Continuing…" until the next task or the outcome; a following scan task takes this
 * view over and the camera keeps running). The task's custom buttons (e.g. "No code") show above
 * "Type code" as task buttons; one completes the task without a code through the same submit
 * endpoint with its key, a spinner on it meanwhile. A failed submit shows inline with Retry. "Type code"
 * hands over to the task's form page; Cancel (and Android back) leaves the task open. The camera,
 * Cancel and the torch come from the shared `ScannerFrame`; Liquid Glass controls on iOS 26+, the
 * black theme elsewhere.
 */

export interface IScannerOverlayProps {
    entryKey: string;
    taskHid: string;
    presentation: IWorkflowTaskScannerPresentation;
    title: string;
    description?: string;
    /** Submitted: waits under "Continuing…" for the next task or the outcome. */
    continuing: boolean;
    client: ISessionClient;
    onSubmitted(key: string, taskHid: string, button: string): void;
    onClose(key: string): void;
    onShowForm(key: string): void;
    /** The task's custom buttons (`scannerCustomButtons`); each completes it without a code. */
    buttons?: ReadonlyArray<MobileTaskButton>;
}

/** What is sent: a scanned code with the standard submit, or a custom button without values. */
type Submission = { kind: "code"; taken: ITakenCode } | { kind: "button"; key: string };

type ScanPhase =
    | { kind: "scanning" }
    | { kind: "sending"; submission: Submission }
    | { kind: "failed"; submission: Submission; message: string };

const NO_BUTTONS: ReadonlyArray<MobileTaskButton> = [];

const SCANNING: ScanPhase = { kind: "scanning" };

export function ScannerOverlay({
    entryKey,
    taskHid,
    presentation,
    title,
    description,
    continuing,
    client,
    onSubmitted,
    onClose,
    onShowForm,
    buttons = NO_BUTTONS,
}: IScannerOverlayProps) {
    const glass = useLiquidGlass();
    // The phase belongs to one task: a following scan task (same view, same camera) starts scanning.
    const [state, setState] = useState<{ taskHid: string; phase: ScanPhase }>({ taskHid, phase: SCANNING });
    const phase = state.taskHid === taskHid ? state.phase : SCANNING;
    const mounted = useRef(true);
    const latest = useLatest({ entryKey, taskHid, presentation, client, onSubmitted, onClose, onShowForm });

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const send = useCallback((forTask: string, submission: Submission) => {
        setState({ taskHid: forTask, phase: { kind: "sending", submission } });
        const { client: apiClient, presentation: current } = latest.current;
        apiClient.apiJson<unknown>(`/workflows/tasks/${encodeURIComponent(forTask)}/submit`, {
            method: "POST",
            body: submission.kind === "code" ? scannerSubmitBody(current, submission.taken) : scannerButtonBody(submission.key),
        }).then(() => {
            if (!mounted.current || latest.current.taskHid !== forTask) return;
            // The run takes over: "Continuing…", the next task or the outcome.
            const button = submission.kind === "code" ? SCANNER_SUBMIT_BUTTON : submission.key;
            latest.current.onSubmitted(latest.current.entryKey, forTask, button);
        }, (error: unknown) => {
            if (!mounted.current || latest.current.taskHid !== forTask || error instanceof SessionEndedError) return;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
            setState({ taskHid: forTask, phase: { kind: "failed", submission, message: scannerSubmitErrorText(error) } });
        });
    }, [latest]);

    const onCode = useCallback((read: IReadCode): CodeVerdict => {
        const verdict = scannedCodeVerdict(latest.current.presentation, read);
        if (verdict.kind === "skip") return "skip";
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        send(latest.current.taskHid, { kind: "code", taken: verdict.taken });
        return "accept";
    }, [latest, send]);

    const pressButton = useCallback((key: string) => send(latest.current.taskHid, { kind: "button", key }), [latest, send]);

    const retry = useCallback(() => {
        if (phase.kind === "failed") send(taskHid, phase.submission);
    }, [phase, send, taskHid]);
    const scanAgain = useCallback(() => setState({ taskHid, phase: SCANNING }), [taskHid]);
    const cancel = useCallback(() => latest.current.onClose(latest.current.entryKey), [latest]);
    const typeCode = useCallback(() => latest.current.onShowForm(latest.current.entryKey), [latest]);

    const barcodeTypes = useMemo(() => scannerBarcodeTypes(presentation), [presentation]);
    const cameraSize = useScannerCameraSize();
    const sending = phase.kind === "sending";
    const sendingCode = sending && phase.submission.kind === "code";
    const pressedKey = sending && phase.submission.kind === "button" ? phase.submission.key : undefined;
    const failedCode = phase.kind === "failed" && phase.submission.kind === "code" ? phase.submission.taken.code : undefined;

    return (
        <ScannerFrame
            title={title}
            {...(description ? { description } : {})}
            barcodeTypes={barcodeTypes}
            onCode={onCode}
            paused={phase.kind !== "scanning" || continuing}
            purpose="the code"
            onCancel={cancel}
            footer={!sendingCode && (
                <View style={styles.footer}>
                    {buttons.length > 0 && (
                        <TaskButtonRows
                            glass={glass}
                            buttons={buttons}
                            busy={sending}
                            {...(pressedKey !== undefined ? { pressed: pressedKey } : {})}
                            onPress={pressButton}
                        />
                    )}
                    {!sending && <GlassButton glass={glass} label="Type code" onPress={typeCode} plain={PLAIN_TYPE_CODE} style={styles.typeCode} />}
                </View>
            )}
            cover={continuing && (
                <View style={styles.continuing}>
                    <ActivityIndicator color={colors.text} size="large" />
                    <Text style={styles.statusText}>Continuing…</Text>
                </View>
            )}
        >
            {sendingCode && (
                <View style={styles.status}>
                    <ActivityIndicator color={colors.text} />
                    <Text style={styles.statusText}>Sending…</Text>
                </View>
            )}
            {phase.kind === "failed" && (
                <View style={[styles.failure, { width: cameraSize }]}>
                    <Text style={styles.failureText}>{phase.message}</Text>
                    {failedCode !== undefined && <Text style={styles.code} numberOfLines={2}>{failedCode}</Text>}
                    <Button label="Retry" onPress={retry} style={styles.wide} />
                    <Button label="Scan again" variant="plain" onPress={scanAgain} />
                </View>
            )}
        </ScannerFrame>
    );
}

const styles = StyleSheet.create({
    footer: {
        alignSelf: "stretch",
        gap: spacing.sm,
    },
    typeCode: {
        alignSelf: "center",
    },
    status: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
    },
    statusText: {
        color: colors.textSecondary,
        fontSize: font.body,
    },
    failure: {
        alignItems: "center",
        gap: spacing.sm,
    },
    failureText: {
        color: colors.error,
        fontSize: font.body,
        textAlign: "center",
    },
    code: {
        color: colors.textSecondary,
        fontSize: font.footnote,
        textAlign: "center",
    },
    wide: {
        alignSelf: "stretch",
    },
    continuing: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.background,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.lg,
    },
    pressed: {
        opacity: 0.5,
    },
    plainTypeCode: {
        alignSelf: "stretch",
        minHeight: 48,
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surfaceRaised,
    },
    plainTypeCodeText: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
    },
});

/** The "Type code" control without glass (Android, older iOS, Reduce Transparency): the black theme. */
const PLAIN_TYPE_CODE = { style: styles.plainTypeCode, pressedStyle: styles.pressed, textStyle: styles.plainTypeCodeText };
