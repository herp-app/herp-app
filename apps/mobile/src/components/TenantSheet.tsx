import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { activeTenant, type ITenantOption, type TenantLookup } from "../home/homeModel";
import { tenantSwitchHint, type TenantSwitchBlock, type TenantSwitchState } from "../home/tenantSwitch";
import type { IImageRefresh } from "../media/assetImage";
import type { ISessionClient } from "../session/sessionClient";
import { colors, font, spacing } from "../theme/theme";
import { TenantLogo } from "./Avatars";
import { Button } from "./Button";
import { Sheet, SheetGroup, SheetRow } from "./Sheet";

/**
 * @file Tenant sheet: lists the visible tenants with logo and label, marks the active one and
 * switches on tap; falls back to the active tenant (with retry) when the list is unavailable.
 */

const LOGO_SIZE = 28;

export interface ITenantSheetProps {
    visible: boolean;
    onClose: () => void;
    client: ISessionClient;
    /** The session's tenant; sent as `x-tenant`. */
    tenant: string | undefined;
    tenants: TenantLookup;
    imageRefresh: IImageRefresh;
    /** Loads the list again after it failed. */
    onRetry: () => void;
    switchState: TenantSwitchState;
    /** Why switching is not possible right now. */
    block: TenantSwitchBlock | undefined;
    onSelect: (tenant: string) => void;
}

/**
 * The tenants the user can see, each with logo and label; the active one is checked and a tap
 * switches (see `home/tenantSwitch.ts`). Without the list (403, or it failed to load) only the
 * active tenant shows, after a failure with a retry.
 */
export function TenantSheet({ visible, onClose, client, tenant, tenants, imageRefresh, onRetry, switchState, block, onSelect }: ITenantSheetProps) {
    const switching = switchState.kind === "switching" ? switchState.target : undefined;
    return (
        <Sheet visible={visible} title="Tenant" onClose={onClose}>
            {tenants.kind === "unknown" && <ActivityIndicator color={colors.text} />}

            {(tenants.kind === "forbidden" || tenants.kind === "failed") && (
                <SheetGroup>
                    <SheetRow label="Active tenant" value={activeTenant(tenant, tenants).label} />
                </SheetGroup>
            )}

            {tenants.kind === "failed" && (
                <>
                    <Text style={styles.hint}>Could not load the tenants.</Text>
                    <Button label="Retry" variant="secondary" onPress={onRetry} />
                </>
            )}

            {tenants.kind === "loaded" && (
                <>
                    {block && <Text style={styles.hint}>{tenantSwitchHint(block)}</Text>}
                    {switchState.kind === "failed" && <Text style={styles.error}>{switchState.message}</Text>}
                    {tenants.tenants.length === 0
                        ? (
                            <SheetGroup>
                                <SheetRow label="Active tenant" value={activeTenant(tenant, tenants).label} />
                            </SheetGroup>
                        )
                        : (
                            <SheetGroup>
                                {tenants.tenants.map((option) => (
                                    <TenantRow
                                        key={option.hid}
                                        option={option}
                                        client={client}
                                        sessionTenant={tenant}
                                        imageRefresh={imageRefresh}
                                        active={option.hid === tenant}
                                        switching={switching === option.hid}
                                        disabled={block !== undefined || switching !== undefined}
                                        onSelect={onSelect}
                                    />
                                ))}
                            </SheetGroup>
                        )}
                </>
            )}
        </Sheet>
    );
}

interface ITenantRowProps {
    option: ITenantOption;
    client: ISessionClient;
    sessionTenant: string | undefined;
    imageRefresh: IImageRefresh;
    active: boolean;
    switching: boolean;
    disabled: boolean;
    onSelect: (tenant: string) => void;
}

function TenantRow({ option, client, sessionTenant, imageRefresh, active, switching, disabled, onSelect }: ITenantRowProps) {
    const inactive = disabled && !active;
    return (
        <Pressable
            onPress={() => onSelect(option.hid)}
            disabled={disabled || active}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active, disabled: disabled || active, busy: switching }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
            <View style={inactive && styles.dimmed}>
                <TenantLogo client={client} logo={option.logo} owner={option.hid} sessionTenant={sessionTenant} refresh={imageRefresh} size={LOGO_SIZE} />
            </View>
            <Text style={[styles.label, inactive && styles.dimmed]} numberOfLines={1}>{option.label}</Text>
            <View style={styles.trailing}>
                {switching
                    ? <ActivityIndicator color={colors.text} />
                    : active && <MaterialIcons name="check" size={22} color={colors.primary} />}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        minHeight: 52,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.separator,
    },
    pressed: {
        backgroundColor: colors.separator,
    },
    label: {
        flex: 1,
        color: colors.text,
        fontSize: font.body,
    },
    trailing: {
        width: 24,
        alignItems: "center",
    },
    dimmed: {
        opacity: 0.5,
    },
    hint: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    error: {
        color: colors.error,
        fontSize: font.footnote,
    },
});
