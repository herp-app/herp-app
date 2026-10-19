import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { displayName } from "../home/homeModel";
import { useSession } from "../session/SessionContext";
import { colors, font, spacing } from "../theme/theme";

/**
 * @file Post-pairing confirmation screen: "Connected as …" with a success haptic, then home.
 */

/** How long the confirmation stays before home. */
const CONTINUE_AFTER_MS = 1_500;

/** "Connected as …" (plan §4 "Connected"): a success haptic, then home after 1.5 s or a tap. */
export function ConnectedScreen() {
    const { user, session, continueToHome } = useSession();

    useEffect(() => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        const timer = setTimeout(continueToHome, CONTINUE_AFTER_MS);
        return () => clearTimeout(timer);
    }, [continueToHome]);

    return (
        <Pressable style={styles.root} onPress={continueToHome} accessibilityRole="button" accessibilityLabel="Continue">
            <MaterialIcons name="check-circle" size={88} color={colors.success} />
            <Text style={styles.title}>Connected as {displayName(user)}</Text>
            {session && <Text style={styles.subtitle}>{session.name}</Text>}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: colors.background,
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
    subtitle: {
        color: colors.textSecondary,
        fontSize: font.body,
        textAlign: "center",
    },
});
