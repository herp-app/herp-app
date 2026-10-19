/**
 * @file Window globals of the mobile entry (`/mobile.html`).
 *
 * - `ReactNativeWebView` is injected by react-native-webview (the phone shell); the page posts
 *   its bridge messages through it. Absent in a plain browser.
 * - `herpMobileBridge` is the page's receive endpoint, installed once and frozen by
 *   `createPageBridge`; the shell answers by calling `herpMobileBridge.receive(<json>)`.
 * - `herpDevShell` exists only in dev without a shell (`bridge/devShell.ts`).
 */
declare global {
    interface Window {
        ReactNativeWebView?: {
            postMessage(message: string): void;
        };
        readonly herpMobileBridge?: Readonly<{
            receive(raw: unknown): void;
        }>;
        herpDevShell?: {
            resume(): void;
            back(): void;
        };
    }
}

export {};
