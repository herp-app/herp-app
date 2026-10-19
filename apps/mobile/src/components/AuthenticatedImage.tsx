import { TENANT_HEADER } from "herp-types/mobile";
import { useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { Image, StyleSheet, View, type ImageResizeMode, type StyleProp, type ViewStyle } from "react-native";
import { useLatest } from "../app/useLatest";
import {
    assetPreviewPath,
    imageAttemptsKey,
    imageLoadReducer,
    initialImageLoad,
    probeResultOf,
    type ImageTenant,
} from "../media/assetImage";
import { isTransientError, type ISessionClient } from "../session/sessionClient";

/**
 * @file Asset preview image loaded with a Bearer header; drives the `media/assetImage` state machine
 * (token, load, probe, next tenant scope) and shows a fallback until it loads. Used by `Avatars`.
 */

export interface IAuthenticatedImageProps {
    client: ISessionClient;
    /** Asset hid; without one the fallback shows. */
    assetHid: string | undefined;
    /** Tenant scopes to try, in order (`imageTenantAttempts`). */
    tenants: readonly ImageTenant[];
    /** Size and shape of the box; the image fills it. */
    style: StyleProp<ViewStyle>;
    /** Shown until the image loaded, and instead of it on any failure. */
    fallback: ReactNode;
    /** Cache version in the URL (`assetPreviewPath`), so a replaced file loads again. */
    version?: string;
    /** A new value (e.g. after a home refresh) retries an image that got no answer. */
    retrySignal?: number;
    resizeMode?: ImageResizeMode;
    accessibilityLabel?: string;
}

/**
 * An asset preview from `<apiBase>/assets/<hid>/preview`, authenticated with an
 * `Authorization: Bearer` header (never a URL parameter). It takes a token from the session
 * client before loading; when the image fails, one authenticated GET (which refreshes once on a
 * 401) decides between loading again with the fresh token and the next tenant scope. Without an
 * answer (offline) the fallback stays until `retrySignal` changes.
 */
export function AuthenticatedImage(props: IAuthenticatedImageProps) {
    const { assetHid, tenants, style, fallback } = props;
    if (!assetHid || tenants.length === 0) return <View style={[styles.box, style]}>{fallback}</View>;
    // A new asset or scope list starts over with a fresh state machine.
    return <ImageLoader key={`${assetHid}|${imageAttemptsKey(tenants)}`} {...props} assetHid={assetHid} />;
}

function ImageLoader({ client, assetHid, tenants, style, fallback, version, retrySignal, resizeMode, accessibilityLabel }: IAuthenticatedImageProps & { assetHid: string }) {
    const [state, dispatch] = useReducer(imageLoadReducer, tenants.length, initialImageLoad);
    const tenantsRef = useLatest(tenants);
    const path = assetPreviewPath(assetHid, version);
    const apiBase = client.getEndpoints()?.apiBase;

    const lastSignal = useRef(retrySignal);
    useEffect(() => {
        if (lastSignal.current === retrySignal) return;
        lastSignal.current = retrySignal;
        dispatch({ type: "retry" });
    }, [retrySignal]);

    useEffect(() => {
        if (state.phase !== "token") return undefined;
        let cancelled = false;
        client.getAccessToken().then((grant) => {
            if (!cancelled) dispatch({ type: "token", token: grant.token });
        }, (error: unknown) => {
            if (!cancelled) dispatch({ type: "tokenFailed", transient: isTransientError(error) });
        });
        return () => {
            cancelled = true;
        };
    }, [client, state]);

    useEffect(() => {
        if (state.phase !== "probing") return undefined;
        let cancelled = false;
        const tenant = tenantsRef.current[state.attempt] ?? null;
        client.apiFetch(path, { tenant, headers: { Accept: "image/*" } }).then((response) => {
            if (!cancelled) dispatch({ type: "probe", result: probeResultOf(response.status) });
        }, (error: unknown) => {
            // Offline, a timeout or a transient refresh failure: retried later. A dead session is final.
            if (!cancelled) dispatch({ type: "probe", result: isTransientError(error) ? "offline" : "denied" });
        });
        return () => {
            cancelled = true;
        };
    }, [client, path, state, tenantsRef]);

    const showing = state.phase === "loading" || state.phase === "loaded" ? state : undefined;
    const token = showing?.token;
    const attempt = state.phase === "failed" || state.phase === "stalled" ? -1 : state.attempt;
    const tenant = attempt >= 0 ? tenants[attempt] ?? null : null;
    const source = useMemo(() => {
        if (!token || !apiBase) return undefined;
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (tenant) headers[TENANT_HEADER] = tenant;
        return { uri: `${apiBase}${path}`, headers };
    }, [apiBase, path, tenant, token]);

    const onLoad = useCallback(() => dispatch({ type: "loaded" }), []);
    const onError = useCallback(() => dispatch({ type: "error" }), []);

    return (
        <View style={[styles.box, style]}>
            {state.phase !== "loaded" && fallback}
            {source && (
                <Image
                    // A new scope or a reload after the probe mounts a new image, so a late event of
                    // the last one is lost. The token itself never goes into a key or a log.
                    key={`${attempt}|${showing?.probed ? 1 : 0}`}
                    source={source}
                    style={StyleSheet.absoluteFill}
                    resizeMode={resizeMode ?? "cover"}
                    onLoad={onLoad}
                    onError={onError}
                    accessibilityLabel={accessibilityLabel}
                    accessibilityIgnoresInvertColors
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    box: {
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
    },
});
