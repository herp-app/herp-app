import * as SecureStore from "expo-secure-store";
import type { ISecureKeyValue } from "./sessionStore";

/**
 * @file Device-only backend of the session store on expo-secure-store; split from sessionStore.ts
 * so the pure store runs in node tests.
 */

/**
 * expo-secure-store as the session store's backend: Keychain on iOS, Keystore-encrypted
 * preferences on Android. `WHEN_UNLOCKED_THIS_DEVICE_ONLY` keeps the entry out of backups and
 * device transfers. Kept apart from `sessionStore.ts` so the pure part runs in node tests.
 */
export function createSecureStoreBackend(): ISecureKeyValue {
    const options: SecureStore.SecureStoreOptions = {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    };
    return {
        getItemAsync: (key) => SecureStore.getItemAsync(key, options),
        setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, options),
        deleteItemAsync: (key) => SecureStore.deleteItemAsync(key, options),
    };
}
