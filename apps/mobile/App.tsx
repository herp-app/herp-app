import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GlassProvider, useGlassPending } from "./src/components/GlassSurface";
import { ConnectedScreen } from "./src/screens/ConnectedScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ScanScreen } from "./src/screens/ScanScreen";
import { SessionProvider, useSession } from "./src/session/SessionContext";
import { colors, font, spacing } from "./src/theme/theme";

/**
 * @file Root component of the herp phone shell: holds the splash until the session is read, wraps
 * everything in the gesture-handler root, GlassProvider and SessionProvider and switches between
 * the scan, connected and home screens by phase (plus a short "Connecting…" while a re-pairing
 * switches servers). On a Liquid Glass device no screen mounts before Reduce Transparency is
 * known, so none starts on glass and then turns solid.
 */

// The splash stays until the stored session is read (SessionProvider hides it).
SplashScreen.preventAutoHideAsync().catch(() => undefined);

/**
 * The herp phone shell (notes/MOBILE_SHELL_PLAN.md §4): no navigation library — a switch on the
 * session phase. A native-stack swipe would drop typed input in the WebViews.
 */
export default function App() {
    return (
        <GestureHandlerRootView style={styles.root}>
            <SafeAreaProvider style={styles.root}>
                <GlassProvider>
                    <SessionProvider>
                        <Phase />
                    </SessionProvider>
                </GlassProvider>
                <StatusBar style="light" />
            </SafeAreaProvider>
        </GestureHandlerRootView>
    );
}

function Phase() {
    const { phase, switchingTo } = useSession();
    // A few milliseconds on iOS 26+ only: the screens lay out for glass or solid from the start.
    const glassPending = useGlassPending();
    if (glassPending) return <View style={styles.root} />;
    switch (phase) {
        case "booting":
            return <View style={styles.root} />;
        case "scan":
            return <ScanScreen />;
        case "connected":
            return <ConnectedScreen />;
        case "home":
            return <HomeScreen />;
        case "switching":
            return (
                <View style={[styles.root, styles.center]}>
                    <ActivityIndicator color={colors.text} size="large" />
                    <Text style={styles.title}>Connecting to {switchingTo ?? "the new server"}…</Text>
                </View>
            );
    }
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: colors.background,
    },
    center: {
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
});
