import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
    AccessibilityInfo,
    Keyboard,
    KeyboardAvoidingView,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
    type LayoutChangeEvent,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
    Easing,
    Extrapolation,
    ReduceMotion,
    cancelAnimation,
    interpolate,
    scrollTo,
    useAnimatedRef,
    useAnimatedScrollHandler,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
    withTiming,
    type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useLatest } from "../app/useLatest";
import { colors, font, radius, spacing } from "../theme/theme";
import { GlassButton, GlassIconButton } from "./GlassButton";
import { GlassSurface, useLiquidGlass } from "./GlassSurface";
import {
    SHEET_DRAG_SLOP,
    SHEET_HORIZONTAL_FAIL,
    contentDragStartAnchor,
    contentDragStep,
    sheetDismissDecision,
    sheetDragOffset,
    velocityPerMs,
} from "./sheetGesture";

/**
 * @file Bottom sheet modal with title, optional back button and header accessory, and Done
 * (plan §6 "Gesture sheets"). It slides in and follows the finger when dragged down — on the
 * handle and header always, on the content once it is scrolled to the top — then dismisses or
 * springs back (`sheetGesture.ts`). The drag runs on the UI thread: react-native-gesture-handler
 * pans (inside the modal's own GestureHandlerRootView) drive Reanimated shared values. Done, the
 * backdrop, Android back and `visible=false` all animate out first; Android back goes to the
 * previous sub page when there is one. The keyboard pads the sheet up on both platforms (the modal
 * window is edge-to-edge on Android, where adjustResize no longer resizes). Reduce motion skips the
 * slide. On iOS 26+ the surface is Liquid Glass (`GlassSurface`) and the header controls (back,
 * Done, `SheetHeaderButton`) are interactive glass buttons (`GlassButton`); elsewhere they stay the
 * plain controls. Also the grouped label/value rows (`SheetGroup`, `SheetRow`) of the sheets.
 */

const OPEN_DAMPING = 28;
const OPEN_STIFFNESS = 260;
const CLOSE_MS = 220;

/** Which close finished: one the sheet asked for (Done, backdrop, drag, back) or the parent's. */
type CloseKind = "requested" | "parent";

/** The sheet draws Liquid Glass: its groups use a translucent fill instead of the solid one. */
const SheetGlassContext = createContext(false);

export interface ISheetProps {
    visible: boolean;
    title: string;
    /** Asked to close: called once the sheet has animated out. The parent then sets `visible=false`. */
    onClose: () => void;
    children: ReactNode;
    /** Shown in the header before Done, e.g. a settings button. */
    headerAccessory?: ReactNode;
    /** Shows a back chevron before the title (sub pages of a sheet). */
    onBack?: () => void;
    /** The sheet is fully gone (after the close animation), e.g. to reset sub pages. */
    onClosed?: () => void;
    /** Identifies the shown page of a sheet with sub pages: a new key starts its content at the top. */
    contentKey?: string;
}

/** The system's reduce-motion setting, live, mirrored into a shared value for the UI thread. */
function useReduceMotion(): SharedValue<boolean> {
    const reduce = useSharedValue(false);
    useEffect(() => {
        let active = true;
        AccessibilityInfo.isReduceMotionEnabled().then((value) => {
            if (active) reduce.value = value;
        }, () => undefined);
        const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
            reduce.value = value;
        });
        return () => {
            active = false;
            subscription.remove();
        };
    }, [reduce]);
    return reduce;
}

/**
 * Whether the keyboard is up, as a shared value: then someone is typing or selecting inside the
 * sheet and a drag on the content scrolls instead of moving the sheet.
 */
function useKeyboardUp(): SharedValue<boolean> {
    const up = useSharedValue(Keyboard.isVisible());
    useEffect(() => {
        const show = Keyboard.addListener("keyboardDidShow", () => {
            up.value = true;
        });
        const hide = Keyboard.addListener("keyboardDidHide", () => {
            up.value = false;
        });
        return () => {
            show.remove();
            hide.remove();
        };
    }, [up]);
    return up;
}

function motion(reduce: boolean): ReduceMotion {
    "worklet";
    return reduce ? ReduceMotion.Always : ReduceMotion.Never;
}

function openSpring(reduce: boolean) {
    "worklet";
    return withSpring(0, { damping: OPEN_DAMPING, stiffness: OPEN_STIFFNESS, overshootClamping: true, reduceMotion: motion(reduce) });
}

/**
 * A bottom sheet as an RN `<Modal>` without the native slide (plan §4: Profile and Tenant). Android's
 * back closes it through `onRequestClose` before the home's BackHandler sees the press.
 *
 * Gestures: a pan on the handle/header always moves the sheet. A pan on the content runs
 * simultaneously with the scroll view's native gesture; it engages once the content sits at the
 * top (`contentDragStep`) and, while the sheet is pulled down, pins the scroll view to the top so
 * the two never move at once.
 */
export function Sheet({ visible, title, onClose, children, headerAccessory, onBack, onClosed, contentKey }: ISheetProps) {
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const glass = useLiquidGlass();
    const reduceMotion = useReduceMotion();
    const keyboardUp = useKeyboardUp();
    const [shown, setShownState] = useState(visible);
    /** `shown` for the effects, current between renders. */
    const shownRef = useRef(visible);
    const heightRef = useRef(windowHeight);
    /** The next layout starts the open animation. */
    const openPending = useRef(visible);
    /** An animated close is under way (JS side; `closingUi` mirrors it for the gestures). */
    const closing = useRef(false);
    const latest = useLatest({ onBack, onClose, onClosed, visible, windowHeight });

    const translateY = useSharedValue(windowHeight);
    const sheetHeight = useSharedValue(windowHeight);
    const closingUi = useSharedValue(false);
    const scrollY = useSharedValue(0);
    /** Where the sheet sat when a header drag began (it may still have been moving). */
    const dragStart = useSharedValue(0);
    /** Anchor of the content drag (`contentDragStep`), `NaN` while it scrolls the content. */
    const contentAnchor = useSharedValue(Number.NaN);
    /** The content drag holds the sheet below its rest position: the scroll view stays at the top. */
    const scrollLocked = useSharedValue(false);
    const scrollRef = useAnimatedRef<Animated.ScrollView>();

    const setClosing = useCallback((value: boolean) => {
        closing.current = value;
        closingUi.value = value;
    }, [closingUi]);

    const setShown = useCallback((value: boolean) => {
        shownRef.current = value;
        setShownState(value);
    }, []);

    const hide = useCallback(() => {
        setClosing(false);
        setShown(false);
        latest.current.onClosed?.();
    }, [latest, setClosing, setShown]);

    /** The out animation finished; a close that was taken back (re-opened) in the meantime is ignored. */
    const finishClose = useCallback((kind: CloseKind) => {
        if (!closing.current) return;
        if (kind === "requested") {
            latest.current.onClose();
            hide();
        } else if (!latest.current.visible) {
            hide();
        }
    }, [hide, latest]);

    const slideIn = useCallback(() => {
        translateY.value = openSpring(reduceMotion.value);
    }, [reduceMotion, translateY]);

    const slideOut = useCallback((kind: CloseKind) => {
        translateY.value = withTiming(
            heightRef.current,
            { duration: CLOSE_MS, easing: Easing.in(Easing.quad), reduceMotion: motion(reduceMotion.value) },
            (finished) => {
                "worklet";
                if (finished) scheduleOnRN(finishClose, kind);
            },
        );
    }, [finishClose, reduceMotion, translateY]);

    /** Done, backdrop, Android back or a dismissing drag: out first, then `onClose`. */
    const requestClose = useCallback(() => {
        if (closing.current) return;
        setClosing(true);
        slideOut("requested");
    }, [setClosing, slideOut]);

    /** Android back: the previous sub page first, then the whole sheet. */
    const onBackPress = useCallback(() => {
        const back = latest.current.onBack;
        if (back && !closing.current) back();
        else requestClose();
    }, [latest, requestClose]);

    // A new page starts at the top; the drag rule must not see the old page's offset. The scroll
    // view is kept (not re-keyed) so its native gesture stays attached to the same view.
    useLayoutEffect(() => {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        scrollY.value = 0;
    }, [contentKey, scrollRef, scrollY]);

    // The parent opens or closes the sheet.
    useEffect(() => {
        if (visible) {
            setClosing(false);
            cancelAnimation(translateY);
            if (shownRef.current) {
                // Mounted visible: the first layout starts the slide.
                if (!openPending.current) slideIn();
            } else {
                openPending.current = true;
                // Fully off-screen until the new mount's layout reports its height: the previous
                // session's height may be shorter than the content now shown (another page, keyboard).
                translateY.value = Math.max(heightRef.current, latest.current.windowHeight);
                // The modal remounts its content, so the scroll view starts at the top again.
                scrollY.value = 0;
                scrollLocked.value = false;
                contentAnchor.value = Number.NaN;
                setShown(true);
            }
            return;
        }
        if (!shownRef.current || closing.current) return;
        setClosing(true);
        slideOut("parent");
    }, [contentAnchor, latest, scrollLocked, scrollY, setClosing, setShown, slideIn, slideOut, translateY, visible]);

    const onLayout = useCallback((event: LayoutChangeEvent) => {
        const height = event.nativeEvent.layout.height;
        heightRef.current = height;
        sheetHeight.value = height;
        if (openPending.current) {
            openPending.current = false;
            translateY.value = height;
            slideIn();
        }
    }, [sheetHeight, slideIn, translateY]);

    const onScroll = useAnimatedScrollHandler({
        onScroll: (event) => {
            if (scrollLocked.value && event.contentOffset.y > 0) {
                scrollTo(scrollRef, 0, 0, false);
                scrollY.value = 0;
                return;
            }
            scrollY.value = event.contentOffset.y;
        },
        // Resync with the native offset when a scroll starts, in case an offset change sent no event.
        onBeginDrag: (event) => {
            if (!scrollLocked.value) scrollY.value = event.contentOffset.y;
        },
    }, [scrollLocked, scrollRef, scrollY]);

    const gestures = useMemo(() => {
        /** A released drag: dismiss (animated out from JS, then `onClose`) or spring back. */
        const settle = (velocityY: number) => {
            "worklet";
            if (closingUi.value) return;
            if (sheetDismissDecision(translateY.value, velocityPerMs(velocityY), sheetHeight.value) === "dismiss") {
                closingUi.value = true;
                scheduleOnRN(requestClose);
            } else if (translateY.value > 0) {
                translateY.value = openSpring(reduceMotion.value);
            }
        };
        const restore = () => {
            "worklet";
            if (!closingUi.value && translateY.value > 0) translateY.value = openSpring(reduceMotion.value);
        };

        const header = Gesture.Pan()
            .activeOffsetY([-SHEET_DRAG_SLOP, SHEET_DRAG_SLOP])
            .failOffsetX([-SHEET_HORIZONTAL_FAIL, SHEET_HORIZONTAL_FAIL])
            .onStart(() => {
                "worklet";
                if (closingUi.value) return;
                cancelAnimation(translateY);
                dragStart.value = sheetDragOffset(translateY.value);
            })
            .onUpdate((event) => {
                "worklet";
                // A close that started during the drag (the parent hid the sheet) wins over the finger.
                if (!closingUi.value) translateY.value = sheetDragOffset(dragStart.value + event.translationY);
            })
            .onEnd((event, success) => {
                "worklet";
                if (success) settle(event.velocityY);
                else restore();
            });

        const scroll = Gesture.Native();
        const content = Gesture.Pan()
            .activeOffsetY([-SHEET_DRAG_SLOP, SHEET_DRAG_SLOP])
            .failOffsetX([-SHEET_HORIZONTAL_FAIL, SHEET_HORIZONTAL_FAIL])
            .simultaneousWithExternalGesture(scroll)
            .onStart(() => {
                "worklet";
                contentAnchor.value = Number.NaN;
                if (closingUi.value) return;
                // A sheet still sliding in or springing back is taken where it is.
                const anchor = contentDragStartAnchor(translateY.value);
                if (Number.isFinite(anchor)) cancelAnimation(translateY);
                contentAnchor.value = anchor;
            })
            .onUpdate((event) => {
                "worklet";
                if (closingUi.value) return;
                const wasEngaged = Number.isFinite(contentAnchor.value);
                const step = contentDragStep({
                    translationY: event.translationY,
                    anchor: contentAnchor.value,
                    scrollY: scrollY.value,
                    inputFocused: keyboardUp.value,
                });
                contentAnchor.value = step.anchor;
                scrollLocked.value = step.offset > 0;
                if (wasEngaged || Number.isFinite(step.anchor)) translateY.value = step.offset;
            })
            .onEnd((event, success) => {
                "worklet";
                if (success) settle(event.velocityY);
                else restore();
            })
            .onFinalize(() => {
                "worklet";
                contentAnchor.value = Number.NaN;
                scrollLocked.value = false;
            });
        scroll.simultaneousWithExternalGesture(content);

        return { header, content, scroll };
    }, [closingUi, contentAnchor, dragStart, keyboardUp, reduceMotion, requestClose, scrollLocked, scrollY, sheetHeight, translateY]);

    const backdropStyle = useAnimatedStyle(() => ({
        opacity: interpolate(translateY.value, [0, Math.max(1, sheetHeight.value)], [1, 0], Extrapolation.CLAMP),
    }));
    const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

    return (
        <Modal
            visible={shown}
            transparent
            animationType="none"
            onRequestClose={onBackPress}
            statusBarTranslucent
            navigationBarTranslucent
        >
            {/* Gestures inside an RN Modal need their own root: the modal is a separate native window. */}
            <GestureHandlerRootView style={styles.root}>
                <KeyboardAvoidingView style={styles.root} behavior="padding">
                    <Animated.View style={[styles.backdrop, backdropStyle]}>
                        <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} accessibilityLabel="Close" />
                    </Animated.View>
                    <Animated.View
                        style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }, sheetStyle]}
                        onLayout={onLayout}
                        accessibilityViewIsModal
                    >
                        <GlassSurface glass={glass} style={styles.surface} />
                        <SheetGlassContext.Provider value={glass}>
                            <GestureDetector gesture={gestures.header}>
                                <View>
                                    <View style={styles.handle} />
                                    <View style={[styles.header, glass && styles.glassHeader]}>
                                        {onBack && (
                                            <GlassIconButton
                                                glass={glass}
                                                icon="chevron-left"
                                                glassIconSize={28}
                                                accessibilityLabel="Back"
                                                onPress={onBack}
                                                plain={PLAIN_BACK}
                                            />
                                        )}
                                        <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>{title}</Text>
                                        {headerAccessory}
                                        <GlassButton glass={glass} label="Done" onPress={requestClose} plain={PLAIN_DONE} />
                                    </View>
                                </View>
                            </GestureDetector>
                            <GestureDetector gesture={gestures.content}>
                                <View style={styles.body}>
                                    <GestureDetector gesture={gestures.scroll}>
                                        <Animated.ScrollView
                                            ref={scrollRef}
                                            bounces={false}
                                            overScrollMode="never"
                                            onScroll={onScroll}
                                            scrollEventThrottle={16}
                                            keyboardShouldPersistTaps="handled"
                                            contentContainerStyle={styles.content}
                                        >
                                            {children}
                                        </Animated.ScrollView>
                                    </GestureDetector>
                                </View>
                            </GestureDetector>
                        </SheetGlassContext.Provider>
                    </Animated.View>
                </KeyboardAvoidingView>
            </GestureHandlerRootView>
        </Modal>
    );
}

export interface ISheetRowProps {
    label: string;
    value: string | undefined;
}

/** A label/value row of a sheet's grouped list; rows without a value are left out. */
export function SheetRow({ label, value }: ISheetRowProps) {
    if (!value) return null;
    return (
        <View style={styles.row}>
            <Text style={styles.rowLabel}>{label}</Text>
            <Text style={styles.rowValue} selectable>{value}</Text>
        </View>
    );
}

export interface ISheetLinkRowProps {
    label: string;
    onPress: () => void;
    /** MaterialIcons name shown before the label. */
    icon?: keyof typeof MaterialIcons.glyphMap;
}

/** A tappable row of a sheet's grouped list with a trailing chevron. */
export function SheetLinkRow({ label, onPress, icon }: ISheetLinkRowProps) {
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, styles.linkRow, pressed && styles.pressed]}>
            {icon && <MaterialIcons name={icon} size={20} color={colors.textSecondary} />}
            <Text style={[styles.rowValue, styles.linkLabel]}>{label}</Text>
            <MaterialIcons name="chevron-right" size={22} color={colors.textTertiary} />
        </Pressable>
    );
}

/** A rounded group of rows: solid on the dark surface, translucent on glass. */
export function SheetGroup({ children }: { children: ReactNode }) {
    const glass = useContext(SheetGlassContext);
    return <View style={[styles.group, glass && styles.glassGroup]}>{children}</View>;
}

/** A small round icon button for `headerAccessory`: a glass circle on a glass sheet. */
export function SheetHeaderButton({ icon, label, onPress }: { icon: keyof typeof MaterialIcons.glyphMap; label: string; onPress: () => void }) {
    const glass = useContext(SheetGlassContext);
    return <GlassIconButton glass={glass} icon={icon} accessibilityLabel={label} onPress={onPress} plain={PLAIN_HEADER_BUTTON} />;
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        justifyContent: "flex-end",
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.backdrop,
    },
    sheet: {
        maxHeight: "85%",
    },
    surface: {
        ...StyleSheet.absoluteFill,
        borderTopLeftRadius: radius.lg,
        borderTopRightRadius: radius.lg,
    },
    handle: {
        alignSelf: "center",
        width: 36,
        height: 5,
        borderRadius: 3,
        backgroundColor: colors.separator,
        marginTop: spacing.sm,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
    },
    /** The 44 pt glass buttons carry their own height: less padding keeps the header compact. */
    glassHeader: {
        gap: spacing.sm,
        paddingVertical: spacing.sm,
    },
    back: {
        marginLeft: -spacing.sm,
        marginRight: -spacing.sm,
    },
    title: {
        flex: 1,
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
    },
    done: {
        color: colors.primary,
        fontSize: font.headline,
    },
    headerButton: {
        padding: 2,
    },
    body: {
        flexShrink: 1,
    },
    content: {
        paddingHorizontal: spacing.lg,
        gap: spacing.lg,
    },
    group: {
        backgroundColor: colors.surfaceRaised,
        borderRadius: radius.md,
        overflow: "hidden",
    },
    glassGroup: {
        backgroundColor: colors.glassFill,
    },
    row: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.separator,
        gap: 2,
    },
    linkRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        minHeight: 48,
    },
    linkLabel: {
        flex: 1,
    },
    pressed: {
        backgroundColor: colors.separator,
    },
    rowLabel: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    rowValue: {
        color: colors.text,
        fontSize: font.body,
    },
});

/** The plain header controls without glass, unchanged from before glass. */
const PLAIN_BACK = { size: 28, color: colors.primary, hitSlop: 12, style: styles.back };
const PLAIN_DONE = { textStyle: styles.done, hitSlop: 12 };
const PLAIN_HEADER_BUTTON = { size: 24, color: colors.textSecondary, hitSlop: 10, style: styles.headerButton };
