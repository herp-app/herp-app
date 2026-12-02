import type { MobileTaskButton } from "herp-types/mobile";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Keyboard, LayoutAnimation, Platform, StyleSheet, View, type KeyboardEvent, type LayoutChangeEvent, type ViewInstance } from "react-native";
import { useLiquidGlass } from "../components/GlassSurface";
import { TaskButtonRows } from "../components/TaskButtons";
import { keyboardOverlap, taskBarBottomPadding } from "../components/taskButtonLayout";
import { colors, spacing } from "../theme/theme";

/**
 * @file The floating task bar over a `/mobile.html` page: the open workflow task's buttons as the
 * page reported them (`taskButtons`), drawn natively at the bottom of the page and always in view —
 * Liquid Glass buttons floating over the content on iOS 26+, a black strip with the black theme's
 * buttons elsewhere. With the keyboard open the bar rides on top of it; without, it keeps clear of
 * the home indicator. It reports how much of the page it covers from the bottom edge — its height
 * plus the keyboard under it — so the page can pad its content and the focused field above it.
 */

export interface ITaskButtonBarProps {
    buttons: ReadonlyArray<MobileTaskButton>;
    busy: boolean;
    pressed?: string;
    onPress: (key: string) => void;
    /** The bottom safe area the page extends under (iOS home indicator); 0 where the page ends above it. */
    safeAreaBottom: number;
    /**
     * How much of the page the bar covers, in points from the page's bottom edge: its rendered
     * height plus the keyboard it rides on (the page subtracts what its visual viewport already
     * leaves out).
     */
    onCoverage: (points: number) => void;
}

export function TaskButtonBar({ buttons, busy, pressed, onPress, safeAreaBottom, onCoverage }: ITaskButtonBarProps) {
    const glass = useLiquidGlass();
    const frameRef = useRef<ViewInstance>(null);
    const overlap = useKeyboardOverlap(frameRef);
    const paddingBottom = taskBarBottomPadding(overlap, safeAreaBottom, spacing.sm);
    const [height, setHeight] = useState(0);
    const onLayout = useCallback((event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height), []);
    useEffect(() => {
        if (height > 0) onCoverage(height + overlap);
    }, [height, overlap, onCoverage]);

    return (
        <View ref={frameRef} style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <View style={[styles.bar, !glass && styles.plainBar, { bottom: overlap, paddingBottom }]} onLayout={onLayout}>
                <TaskButtonRows
                    glass={glass}
                    buttons={buttons}
                    busy={busy}
                    {...(pressed !== undefined ? { pressed } : {})}
                    onPress={onPress}
                />
            </View>
        </View>
    );
}

/**
 * How far the keyboard reaches into the view behind `frameRef`, following its frame changes (iOS
 * animates the bar along with the keyboard). Measured against the view's window frame, so a window
 * that already shrank above the keyboard gives 0.
 */
function useKeyboardOverlap(frameRef: RefObject<ViewInstance | null>): number {
    const [overlap, setOverlap] = useState(0);
    const overlapRef = useRef(0);

    useEffect(() => {
        let active = true;
        const ios = Platform.OS === "ios";
        const apply = (keyboardTop: number | undefined, duration: number | undefined) => {
            const view = frameRef.current;
            if (!view) return;
            view.measureInWindow((_x, y, _width, height) => {
                if (!active) return;
                const next = keyboardOverlap(y + height, keyboardTop);
                if (next === overlapRef.current) return;
                overlapRef.current = next;
                if (ios && duration !== undefined && duration > 0) {
                    LayoutAnimation.configureNext({ duration, update: { type: LayoutAnimation.Types.keyboard } });
                }
                setOverlap(next);
            });
        };
        const onFrame = (event: KeyboardEvent) => apply(event.endCoordinates.screenY, event.duration);
        const onHide = (event: KeyboardEvent) => apply(undefined, event.duration);

        const subscriptions = ios
            ? [Keyboard.addListener("keyboardWillChangeFrame", onFrame), Keyboard.addListener("keyboardWillHide", onHide)]
            : [Keyboard.addListener("keyboardDidShow", onFrame), Keyboard.addListener("keyboardDidHide", onHide)];
        // Mounted while the keyboard is already open (the bar appears during typing).
        const metrics = Keyboard.isVisible() ? Keyboard.metrics() : undefined;
        if (metrics) apply(metrics.screenY, undefined);
        return () => {
            active = false;
            for (const subscription of subscriptions) subscription.remove();
        };
    }, [frameRef]);

    return overlap;
}

const styles = StyleSheet.create({
    bar: {
        position: "absolute",
        left: 0,
        right: 0,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
    },
    /** Without glass the buttons sit on a black strip, so the page never shows through behind them. */
    plainBar: {
        backgroundColor: colors.background,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.separator,
    },
});
