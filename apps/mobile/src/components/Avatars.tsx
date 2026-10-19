import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { imageTenantAttempts, type IImageRefresh } from "../media/assetImage";
import type { ISessionClient } from "../session/sessionClient";
import { colors, radius } from "../theme/theme";
import { AuthenticatedImage } from "./AuthenticatedImage";

/**
 * @file User avatar (circle, initials fallback) and tenant logo (business icon fallback), both
 * `AuthenticatedImage` with their tenant scope order; shown in the bottom bar and the sheets.
 */

export interface IUserAvatarProps {
    client: ISessionClient;
    /** Asset hid of the profile picture. */
    avatar: string | undefined;
    initials: string;
    /** The session's tenant, tried after the default scope. */
    tenant: string | undefined;
    /**
     * The other tenants the user can see, tried last: users are not tenant-scoped, but the avatar
     * asset belongs to the tenant it was uploaded in.
     */
    otherTenants: readonly string[];
    refresh: IImageRefresh;
    size: number;
}

/** The profile picture as a circle, the initials without one (or while it loads or fails). */
export function UserAvatar({ client, avatar, initials, tenant, otherTenants, refresh, size }: IUserAvatarProps) {
    const othersKey = otherTenants.join(",");
    // Keyed by content: a reloaded list with the same tenants keeps the loader.
    const tenants = useMemo(() => imageTenantAttempts(tenant, ...(othersKey ? othersKey.split(",") : [])), [tenant, othersKey]);
    const shape = { width: size, height: size, borderRadius: radius.pill };
    return (
        <AuthenticatedImage
            client={client}
            assetHid={avatar}
            tenants={tenants}
            version={refresh.version}
            retrySignal={refresh.retrySignal}
            style={shape}
            accessibilityLabel="Profile picture"
            fallback={(
                <View style={[styles.initialsBox, shape]}>
                    <Text style={[styles.initials, { fontSize: Math.round(size * 0.4) }]}>{initials}</Text>
                </View>
            )}
        />
    );
}

export interface ITenantLogoProps {
    client: ISessionClient;
    /** Asset hid of the logo. */
    logo: string | undefined;
    /** The tenant the logo belongs to, and the session's tenant: tried after the default scope. */
    owner: string | undefined;
    sessionTenant: string | undefined;
    refresh: IImageRefresh;
    size: number;
}

/** A tenant logo (contained, square), the business icon without one. */
export function TenantLogo({ client, logo, owner, sessionTenant, refresh, size }: ITenantLogoProps) {
    const tenants = useMemo(() => imageTenantAttempts(owner, sessionTenant), [owner, sessionTenant]);
    return (
        <AuthenticatedImage
            client={client}
            assetHid={logo}
            tenants={tenants}
            version={refresh.version}
            retrySignal={refresh.retrySignal}
            style={{ width: size, height: size, borderRadius: radius.sm / 2 }}
            resizeMode="contain"
            accessibilityLabel="Tenant logo"
            fallback={<MaterialIcons name="business" size={Math.round(size * 0.85)} color={colors.textSecondary} />}
        />
    );
}

const styles = StyleSheet.create({
    initialsBox: {
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
    },
    initials: {
        color: colors.onPrimary,
        fontWeight: "700",
    },
});
