import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Connect help (follow-ups plan §6 "Help"): what herp is and how a phone connects to it. Shown
 * in a sheet from the "?" on the scan-to-connect screen and from the settings.
 */

const STEPS = [
    "Open herp in a browser on your computer and sign in.",
    "Open the user menu and choose “Connect phone”.",
    "Confirm with your password.",
    "Scan the code that appears with this phone.",
];

/** The help text: what herp is, the four steps, and what to check when it does not work. */
export function ConnectHelp() {
    return (
        <View style={styles.root}>
            <Section title="What is herp?">
                <Text style={styles.text}>
                    herp is your company's business system. This app starts its workflows on your phone and shows the
                    tasks they give you.
                </Text>
            </Section>

            <Section title="How to connect">
                <View style={styles.steps}>
                    {STEPS.map((step, index) => (
                        <View key={step} style={styles.step}>
                            <View style={styles.number}><Text style={styles.numberText}>{index + 1}</Text></View>
                            <Text style={[styles.text, styles.stepText]}>{step}</Text>
                        </View>
                    ))}
                </View>
                <Text style={styles.note}>The code works once and only for a few minutes. If it has expired, create a new one.</Text>
            </Section>

            <Section title="It does not connect?">
                <Text style={styles.text}>
                    The phone has to reach your herp server: use the company WLAN or VPN. If it still fails, ask your herp
                    administrator.
                </Text>
            </Section>
        </View>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">{title}</Text>
            {children}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: spacing.xl,
        paddingBottom: spacing.sm,
    },
    section: {
        gap: spacing.sm,
    },
    heading: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
    },
    text: {
        color: colors.textSecondary,
        fontSize: font.body,
        lineHeight: 22,
    },
    steps: {
        gap: spacing.sm,
    },
    step: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacing.md,
    },
    stepText: {
        flex: 1,
    },
    number: {
        width: 22,
        height: 22,
        borderRadius: radius.pill,
        backgroundColor: colors.surfaceRaised,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 1,
    },
    numberText: {
        color: colors.text,
        fontSize: font.caption,
        fontWeight: "600",
    },
    note: {
        color: colors.textTertiary,
        fontSize: font.footnote,
    },
});
