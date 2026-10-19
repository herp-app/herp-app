import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { IMobileTrigger } from "herp-types";
import { memo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { cardColors } from "../theme/colors";
import { resolveMaterialIcon } from "../theme/icons";
import { font, radius, spacing } from "../theme/theme";

/**
 * @file Home grid card for a mobile trigger: icon, colour, label and description, with starting
 * and blocked states.
 */

export interface ITriggerCardProps {
    trigger: IMobileTrigger;
    width: number;
    /** This card's run is starting: pressed state with a spinner. */
    starting: boolean;
    /** Another run is active. */
    blocked: boolean;
    onPress: (trigger: IMobileTrigger) => void;
}

/** One home card (plan §4): icon, colour, label and description of a mobile trigger. */
export const TriggerCard = memo(function TriggerCard({ trigger, width, starting, blocked, onPress }: ITriggerCardProps) {
    const { background, text } = cardColors(trigger.color);
    const icon = resolveMaterialIcon(trigger.icon, MaterialIcons.glyphMap);
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={trigger.label}
            accessibilityHint={trigger.description}
            accessibilityState={{ disabled: blocked || starting, busy: starting }}
            disabled={blocked || starting}
            onPress={() => onPress(trigger)}
            style={({ pressed }) => [
                styles.card,
                { width, backgroundColor: background },
                (pressed || starting) && styles.pressed,
                blocked && !starting && styles.blocked,
            ]}
        >
            <View style={styles.top}>
                <MaterialIcons name={icon} size={30} color={text} />
                {starting && <ActivityIndicator color={text} />}
            </View>
            <Text style={[styles.label, { color: text }]} numberOfLines={2}>{trigger.label}</Text>
            {trigger.description ? (
                <Text style={[styles.description, { color: text }]} numberOfLines={2}>{trigger.description}</Text>
            ) : null}
        </Pressable>
    );
});

const styles = StyleSheet.create({
    card: {
        minHeight: 124,
        borderRadius: radius.lg,
        padding: spacing.lg,
        gap: spacing.xs,
    },
    pressed: {
        opacity: 0.75,
        transform: [{ scale: 0.97 }],
    },
    blocked: {
        opacity: 0.45,
    },
    top: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: spacing.sm,
    },
    label: {
        fontSize: font.headline,
        fontWeight: "600",
    },
    description: {
        fontSize: font.footnote,
        opacity: 0.8,
    },
});
