import { useCallback, useState, type ReactNode } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { displayName, formatDay, hostOf } from "../home/homeModel";
import type { IMobileUserInfo } from "../session/sessionClient";
import type { IStoredSession } from "../session/sessionStore";
import { spacing } from "../theme/theme";
import { Button } from "./Button";
import { Sheet, SheetGroup, SheetRow } from "./Sheet";

/**
 * @file Profile sheet: avatar, user details, server, device name and session expiry, plus a
 * confirmed logout. Built on `Sheet`.
 */

export interface IProfileSheetProps {
    visible: boolean;
    onClose: () => void;
    user: IMobileUserInfo | undefined;
    /** The profile picture, large (`UserAvatar`). */
    avatar: ReactNode;
    session: IStoredSession;
    origin: string;
    onLogout: () => Promise<void>;
}

/**
 * Profile (plan §4): the profile picture, who is signed in, where, and as which device — "This
 * device" names the row an admin revokes under Devices. Logout asks first.
 */
export function ProfileSheet({ visible, onClose, user, avatar, session, origin, onLogout }: IProfileSheetProps) {
    const [busy, setBusy] = useState(false);

    const confirmLogout = useCallback(() => {
        Alert.alert("Log out?", `This phone disconnects from ${session.name}. Scan a new code to connect again.`, [
            { text: "Cancel", style: "cancel" },
            {
                text: "Log out",
                style: "destructive",
                onPress: () => {
                    setBusy(true);
                    onLogout().catch(() => setBusy(false));
                },
            },
        ]);
    }, [onLogout, session.name]);

    return (
        <Sheet visible={visible} title={displayName(user)} onClose={onClose}>
            <View style={styles.avatar}>{avatar}</View>
            <SheetGroup>
                <SheetRow label="Name" value={user?.realName} />
                <SheetRow label="Username" value={user?.username} />
                <SheetRow label="Email" value={user?.email} />
            </SheetGroup>
            <SheetGroup>
                <SheetRow label="Server" value={`${session.name} · ${hostOf(origin)}`} />
                <SheetRow label="This device" value={session.deviceName} />
                <SheetRow label="Session until" value={formatDay(session.refreshExpiresAt)} />
            </SheetGroup>
            <View style={styles.actions}>
                <Button label="Log out" variant="destructive" onPress={confirmLogout} busy={busy} />
            </View>
        </Sheet>
    );
}

const styles = StyleSheet.create({
    avatar: {
        alignItems: "center",
    },
    actions: {
        paddingBottom: spacing.sm,
    },
});
