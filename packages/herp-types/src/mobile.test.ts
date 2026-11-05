import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as mobile from "./mobile.js";

/**
 * @file Guards the `herp-types/mobile` entry: its runtime module graph stays within its own
 * dependency-free modules plus the hid module (`hid/`), and its export list is exactly the shell's
 * runtime API.
 */

/** Relative specifiers of the value (non-type-only) imports and re-exports of a module's source. */
function runtimeImports(source: string): string[] {
    const statements = source.match(/^(?:import|export)\b[^;]*?\bfrom\s*["'][^"']+["'];?/gms) ?? [];
    const bare = source.match(/^import\s*["'][^"']+["'];?/gm) ?? [];
    return [...statements, ...bare]
        .filter(statement => !/^(?:import|export)\s+type\b/.test(statement))
        .map(statement => /["']([^"']+)["'];?$/.exec(statement)?.[1] ?? "");
}

/** Every module the entry loads at runtime, as paths relative to `src`. */
function runtimeGraph(entry: string): Set<string> {
    const root = new URL("./", import.meta.url);
    const seen = new Set<string>();
    const visit = (file: string): void => {
        if (seen.has(file)) return;
        seen.add(file);
        const url = new URL(file.replace(/\.js$/, ".ts"), root);
        for (const specifier of runtimeImports(readFileSync(url, "utf8"))) {
            assert.ok(specifier.startsWith("."), `${file} imports the package "${specifier}"`);
            visit(new URL(specifier, url).pathname.slice(root.pathname.length));
        }
    };
    visit(entry);
    return seen;
}

describe("herp-types/mobile", () => {
    it("loads only the hid module besides its own modules", () => {
        assert.deepEqual([...runtimeGraph("mobile.js")].sort(), ["hid/contentType.js", "hid/getHid.js", "hid/hid.js", "hid/index.js", "mobile.js", "utils/appCaller.js", "utils/mobileBridge.js", "utils/mobileConnection.js", "utils/scanCode.js", "utils/workflowTask.js", "utils/workflowTaskCapture.js", "utils/workflowTaskScanner.js"]);
    });

    it("exports the shell's runtime API", () => {
        assert.deepEqual(Object.keys(mobile).sort(), [
            "MOBILE_API_PATH",
            "MOBILE_BRIDGE_MAX_MESSAGE_BYTES",
            "MOBILE_BRIDGE_VERSION",
            "MOBILE_CONNECTION_MAX_BYTES",
            "MOBILE_CONNECTION_MAX_NAME_LENGTH",
            "MOBILE_CONNECTION_MAX_SSID_BYTES",
            "MOBILE_CONNECTION_VERSION",
            "MOBILE_OPEN_EXTERNAL_PROTOCOLS",
            "MOBILE_PAGE_PATH",
            "MOBILE_SCREEN_KINDS",
            "MOBILE_TASK_BUTTONS_MAX",
            "MOBILE_TASK_BUTTON_COLORS",
            "MOBILE_TASK_BUTTON_MAX_KEY_LENGTH",
            "MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH",
            "MOBILE_VIEWPORT_MAX_BOTTOM_INSET",
            "SCAN_CODE_KEY_MAX_LENGTH",
            "SCAN_CODE_KEY_PATTERN",
            "SCAN_CODE_MARKER",
            "SCAN_CODE_MAX_BYTES",
            "SCAN_CODE_VERSION",
            "SCAN_CODE_WORKFLOW_PATTERN",
            "TENANT_HEADER",
            "WORKFLOW_CODE_FORMATS",
            "WORKFLOW_SCAN_PATTERN_MAX_LENGTH",
            "WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE",
            "WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE",
            "WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE",
            "WORKFLOW_TASK_CAMERA_RENDERER",
            "WORKFLOW_TASK_DELIVERY_MODES",
            "WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER",
            "WORKFLOW_TASK_FILE_MAX_BYTES",
            "WORKFLOW_TASK_FILE_MAX_COUNT",
            "WORKFLOW_TASK_KINDS",
            "WORKFLOW_TASK_OPEN_ON",
            "WORKFLOW_TASK_PRESENTATION_MAX_NAME_LENGTH",
            "WORKFLOW_TASK_SCANNER_RENDERER",
            "buildScanTriggerCode",
            "classifyScannedCode",
            "isHid",
            "isScanTriggerKey",
            "isWorkflowCodeFormat",
            "parseMobileConnection",
            "parseMobilePageMessage",
            "parseMobileShellMessage",
            "parseScanCode",
            "taskAutoOpens",
            "toMobileTaskButton",
            "workflowScanPatternMatches",
            "workflowScanPatternProblem",
            "workflowTaskCameraPresentation",
            "workflowTaskDisplayTarget",
            "workflowTaskDocumentScannerPresentation",
            "workflowTaskFileIntake",
            "workflowTaskFileIntakeAccepts",
            "workflowTaskKind",
            "workflowTaskOpenOn",
            "workflowTaskPresentation",
            "workflowTaskScannerPresentation",
        ]);
        assert.equal(mobile.TENANT_HEADER, "x-tenant");
    });
});
