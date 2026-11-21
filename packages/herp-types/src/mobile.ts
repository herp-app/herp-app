/**
 * @file Narrow entry for the native phone shell (`herp-types/mobile`): the bridge parsers and the
 * task button shaper, the QR connection parser, the herp scan code (build, parse, classify), the
 * tenant header and the workflow task readers (open-on, kind, presentation, scanner presentation, display target,
 * file intake, camera and document scanner presentations) and the hid shape check (`isHid`),
 * without the `./utils` barrel, which pulls in herp-expressions and date-fns. Besides its own
 * modules, the runtime import graph of this entry is the dependency-free hid module (`hid/`) only;
 * `mobile.test.ts` guards that.
 */
export { isHid } from "./hid/index.js";
export {
    MOBILE_BRIDGE_MAX_MESSAGE_BYTES,
    MOBILE_BRIDGE_VERSION,
    MOBILE_OPEN_EXTERNAL_PROTOCOLS,
    MOBILE_SCREEN_KINDS,
    MOBILE_TASK_BUTTON_COLORS,
    MOBILE_TASK_BUTTON_MAX_KEY_LENGTH,
    MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH,
    MOBILE_TASK_BUTTONS_MAX,
    MOBILE_VIEWPORT_MAX_BOTTOM_INSET,
    parseMobilePageMessage,
    parseMobileShellMessage,
    toMobileTaskButton,
} from "./utils/mobileBridge.js";
export {
    MOBILE_API_PATH,
    MOBILE_CONNECTION_MAX_BYTES,
    MOBILE_CONNECTION_MAX_NAME_LENGTH,
    MOBILE_CONNECTION_MAX_SSID_BYTES,
    MOBILE_CONNECTION_VERSION,
    MOBILE_PAGE_PATH,
    parseMobileConnection,
} from "./utils/mobileConnection.js";
export {
    SCAN_CODE_KEY_MAX_LENGTH,
    SCAN_CODE_KEY_PATTERN,
    SCAN_CODE_MARKER,
    SCAN_CODE_MAX_BYTES,
    SCAN_CODE_VERSION,
    SCAN_CODE_WORKFLOW_PATTERN,
    buildScanTriggerCode,
    classifyScannedCode,
    isScanTriggerKey,
    parseScanCode,
} from "./utils/scanCode.js";
export { TENANT_HEADER } from "./utils/appCaller.js";
export {
    WORKFLOW_TASK_DELIVERY_MODES,
    WORKFLOW_TASK_KINDS,
    WORKFLOW_TASK_OPEN_ON,
    WORKFLOW_TASK_PRESENTATION_MAX_NAME_LENGTH,
    taskAutoOpens,
    workflowTaskDisplayTarget,
    workflowTaskKind,
    workflowTaskOpenOn,
    workflowTaskPresentation,
} from "./utils/workflowTask.js";
export {
    WORKFLOW_CODE_FORMATS,
    WORKFLOW_SCAN_PATTERN_MAX_LENGTH,
    WORKFLOW_TASK_SCANNER_RENDERER,
    isWorkflowCodeFormat,
    workflowScanPatternMatches,
    workflowScanPatternProblem,
    workflowTaskScannerPresentation,
} from "./utils/workflowTaskScanner.js";
export {
    WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_RENDERER,
    WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER,
    WORKFLOW_TASK_FILE_MAX_BYTES,
    WORKFLOW_TASK_FILE_MAX_COUNT,
    workflowTaskCameraPresentation,
    workflowTaskDocumentScannerPresentation,
    workflowTaskFileIntake,
    workflowTaskFileIntakeAccepts,
} from "./utils/workflowTaskCapture.js";

export type * from "./IMobile.js";
export type * from "./IMobileBridge.js";
export type * from "./utils/mobileBridge.js";
export type * from "./utils/scanCode.js";
export type * from "./utils/workflowTask.js";
export type * from "./utils/workflowTaskScanner.js";
export type * from "./utils/workflowTaskCapture.js";
