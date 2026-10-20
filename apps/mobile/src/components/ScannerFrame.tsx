import type { BarcodeType } from "expo-camera";
import { useCallback, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, font, spacing } from "../theme/theme";
import { CodeCamera, type ICodeCameraProps } from "./CodeCamera";
import { GlassButton, GlassIconButton } from "./GlassButton";
import { useLiquidGlass } from "./GlassSurface";

/**
 * @file Full-screen scanner chrome shared by the phone's camera views over home: Cancel and the
 * torch on top, title and description, the `CodeCamera`, the owner's status under it, its footer
 * controls and an optional cover. Liquid Glass controls on iOS 26+, the black theme elsewhere. Used
 * by the code scan task (`ScannerOverlay`) and the home scan button (`TriggerScanOverlay`).
 */

const MAX_CAMERA_SIZE = 360;

/** Edge of the scanner's square camera on this screen. */
export function useScannerCameraSize(): number {
    const { width } = useWindowDimensions();
    return Math.min(width - spacing.xl * 2, MAX_CAMERA_SIZE);
}

export interface IScannerFrameProps {
    title: string;
    description?: string;
    barcodeTypes: BarcodeType[];
    onCode: ICodeCameraProps["onCode"];
    /** Stops reading, e.g. while a code is sent. */
    paused?: boolean;
    /** What the camera is for, in its permission hint. */
    purpose: string;
    invalidLabel?: string;
    skipLabel?: string;
    onCancel: () => void;
    /** Under the camera: the owner's status or failure. */
    children?: ReactNode;
    /** The bottom controls. */
    footer?: ReactNode;
    /** Covers the whole frame (e.g. "Continuing…"). */
    cover?: ReactNode;
}

export function ScannerFrame({
    title,
    description,
    barcodeTypes,
    onCode,
    paused = false,
    purpose,
    invalidLabel,
    skipLabel,
    onCancel,
    children,
    footer,
    cover,
}: IScannerFrameProps) {
    const insets = useSafeAreaInsets();
    const glass = useLiquidGlass();
    const cameraSize = useScannerCameraSize();
    const [torch, setTorch] = useState(false);
    const toggleTorch = useCallback(() => setTorch((current) => !current), []);

    return (
        <View style={styles.root}>
            <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
                <GlassButton glass={glass} label="Cancel" onPress={onCancel} plain={PLAIN_CANCEL} />
                <GlassIconButton
                    glass={glass}
                    icon={torch ? "flashlight-off" : "flashlight-on"}
                    accessibilityLabel={torch ? "Turn the light off" : "Turn the light on"}
                    onPress={toggleTorch}
                    plain={PLAIN_TORCH}
                />
            </View>

            <View style={styles.body}>
                <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{title}</Text>
                {description ? <Text style={styles.description} numberOfLines={3}>{description}</Text> : null}
                <CodeCamera
                    size={cameraSize}
                    barcodeTypes={barcodeTypes}
                    onCode={onCode}
                    paused={paused}
                    torch={torch}
                    purpose={purpose}
                    {...(invalidLabel !== undefined ? { invalidLabel } : {})}
                    {...(skipLabel !== undefined ? { skipLabel } : {})}
                />
                {children}
            </View>

            <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
                {footer}
            </View>

            {cover}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.background,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.lg,
    },
    body: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.lg,
        paddingHorizontal: spacing.xl,
    },
    title: {
        color: colors.text,
        fontSize: font.title,
        fontWeight: "600",
        textAlign: "center",
    },
    description: {
        color: colors.textSecondary,
        fontSize: font.body,
        textAlign: "center",
    },
    footer: {
        alignItems: "center",
        paddingHorizontal: spacing.xl,
        minHeight: 48,
    },
    pressed: {
        opacity: 0.5,
    },
    plainCancel: {
        minHeight: 44,
        justifyContent: "center",
    },
    plainCancelText: {
        color: colors.primary,
        fontSize: font.headline,
    },
    plainIcon: {
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
    },
});

/** The controls without glass (Android, older iOS, Reduce Transparency): the black theme. */
const PLAIN_CANCEL = { hitSlop: 8, style: styles.plainCancel, pressedStyle: styles.pressed, textStyle: styles.plainCancelText };
const PLAIN_TORCH = { size: 26, color: colors.text, hitSlop: 8, style: styles.plainIcon, pressedStyle: styles.pressed };
