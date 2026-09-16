import type { HerpWidgetRuntime } from "herp-widget/contract";
import * as runtime from "./herp-widget";

/**
 * Compile-time only: the host runtime must implement the SDK contract exactly. A hook renamed or
 * a signature changed on either side fails `type-check` here before it fails a widget at runtime.
 */
export const herpWidgetRuntimeCheck = runtime satisfies HerpWidgetRuntime;
