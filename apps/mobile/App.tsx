import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConnectedScreen } from "./src/screens/ConnectedScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ScanScreen } from "./src/screens/ScanScreen";
import { SessionProvider, useSession } from "./src/session/SessionContext";
import { colors } from "./src/theme/theme";

/**
 * @file Root component of the herp phone shell: holds the splash until the session is read, wraps
 * everything in SessionProvider and switches between the scan, connected and home screens by phase.
 */

// The splash stays until the stored session is read (SessionProvider hides it).
SplashScreen.preventAutoHideAsync().catch(() => undefined);

/**
 * The herp phone shell (notes/MOBILE_SHELL_PLAN.md §4): no navigation library — a switch on the
 * session phase. A native-stack swipe would drop typed input in the WebViews.
 */
export default function App() {
    return (
        <SafeAreaProvider style={styles.root}>
            <SessionProvider>
                <Phase />
            </SessionProvider>
            <StatusBar style="light" />
        </SafeAreaProvider>
    );
}

function Phase() {
    const { phase } = useSession();
    switch (phase) {
        case "booting":
            return <View style={styles.root} />;
        case "scan":
            return <ScanScreen />;
        case "connected":
            return <ConnectedScreen />;
        case "home":
            return <HomeScreen />;
    }
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: colors.background,
    },
});
