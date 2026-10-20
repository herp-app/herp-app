import type { IMobileConnectionTarget } from "herp-types/mobile";
import { useCallback, useState } from "react";
import { StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { ALLOW_HTTP } from "../app/appVariant";
import { parsePastedConnection } from "../session/sessionClient";
import { colors, font, radius, spacing } from "../theme/theme";
import { Button } from "./Button";

/**
 * @file Paste a connection string instead of scanning it (follow-ups plan §6; allowed in release
 * builds): a text field and a Connect button. The text is parsed with the same rules as a scanned
 * code (`parsePastedConnection`); a valid one goes to `onTarget`, anything else shows a hint.
 */

export interface IPasteConnectionProps {
    onTarget: (target: IMobileConnectionTarget) => void;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
}

export function PasteConnection({ onTarget, disabled = false, style }: IPasteConnectionProps) {
    const [text, setText] = useState("");
    const [invalid, setInvalid] = useState(false);

    const onChange = useCallback((value: string) => {
        setText(value);
        setInvalid(false);
    }, []);

    const submit = useCallback(() => {
        const target = parsePastedConnection(text, { allowHttp: ALLOW_HTTP });
        if (!target) {
            setInvalid(true);
            return;
        }
        setText("");
        onTarget(target);
    }, [onTarget, text]);

    return (
        <View style={[styles.root, style]}>
            <Text style={styles.label}>Or paste the connection code</Text>
            <TextInput
                value={text}
                onChangeText={onChange}
                placeholder="Connection code from “Connect phone”"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                multiline
                editable={!disabled}
                style={styles.input}
                accessibilityLabel="Connection code"
            />
            {invalid && <Text style={styles.error}>Not a herp connection code</Text>}
            <Button label="Connect" variant="secondary" onPress={submit} disabled={disabled || text.trim().length === 0} />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: spacing.sm,
    },
    label: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    input: {
        minHeight: 72,
        maxHeight: 140,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        color: colors.text,
        padding: spacing.md,
        fontSize: font.footnote,
        textAlignVertical: "top",
    },
    error: {
        color: colors.error,
        fontSize: font.footnote,
    },
});
