import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE,
    WORKFLOW_TASK_FILE_MAX_BYTES,
    WORKFLOW_TASK_FILE_MAX_COUNT,
    workflowTaskCameraPresentation,
    workflowTaskDocumentScannerPresentation,
    workflowTaskFileIntake,
    workflowTaskFileIntakeAccepts,
} from "./workflowTaskCapture.js";

/**
 * @file Unit tests of a task's file intake (no intake without `maxFiles`, clamping to the ceilings,
 * content type cleanup and matching with family wildcards) and of the tolerant camera and document
 * scanner presentation readers.
 */

describe("workflowTaskFileIntake", () => {
    it("is no intake without a usable maxFiles", () => {
        assert.equal(workflowTaskFileIntake(undefined), undefined);
        assert.equal(workflowTaskFileIntake({}), undefined);
        assert.equal(workflowTaskFileIntake({ maxFiles: 0 }), undefined);
        assert.equal(workflowTaskFileIntake({ maxFiles: 1.5 }), undefined);
        assert.equal(workflowTaskFileIntake({ maxFiles: "3" }), undefined);
        assert.equal(workflowTaskFileIntake([{ maxFiles: 3 }]), undefined);
    });

    it("fills defaults and keeps usable values", () => {
        assert.deepEqual(workflowTaskFileIntake({ maxFiles: 3 }), {
            minFiles: 0, maxFiles: 3, maxBytes: WORKFLOW_TASK_FILE_MAX_BYTES, contentTypes: [],
        });
        assert.deepEqual(workflowTaskFileIntake({ minFiles: 1, maxFiles: 10, maxBytes: 1024, contentTypes: ["image/jpeg"] }), {
            minFiles: 1, maxFiles: 10, maxBytes: 1024, contentTypes: ["image/jpeg"],
        });
    });

    it("clamps to the ceilings and minFiles to maxFiles", () => {
        const intake = workflowTaskFileIntake({ minFiles: 500, maxFiles: 500, maxBytes: WORKFLOW_TASK_FILE_MAX_BYTES * 2 });
        assert.equal(intake?.maxFiles, WORKFLOW_TASK_FILE_MAX_COUNT);
        assert.equal(intake?.minFiles, WORKFLOW_TASK_FILE_MAX_COUNT);
        assert.equal(intake?.maxBytes, WORKFLOW_TASK_FILE_MAX_BYTES);
        assert.equal(workflowTaskFileIntake({ minFiles: -2, maxFiles: 2 })?.minFiles, 0);
        assert.equal(workflowTaskFileIntake({ maxFiles: 2, maxBytes: 0 })?.maxBytes, 1);
    });

    it("cleans the content types", () => {
        const intake = workflowTaskFileIntake({ maxFiles: 1, contentTypes: ["Image/JPEG; q=1", "image/jpeg", "image/*", "nonsense", 4, "application/pdf"] });
        assert.deepEqual(intake?.contentTypes, ["image/jpeg", "image/*", "application/pdf"]);
    });
});

describe("workflowTaskFileIntakeAccepts", () => {
    const intake = (contentTypes: string[]) => ({ minFiles: 0, maxFiles: 1, maxBytes: 1, contentTypes });

    it("accepts any type when none is listed", () => {
        assert.equal(workflowTaskFileIntakeAccepts(intake([]), "application/zip"), true);
        assert.equal(workflowTaskFileIntakeAccepts(intake([]), undefined), true);
    });

    it("matches exactly or by family, ignoring case and parameters", () => {
        assert.equal(workflowTaskFileIntakeAccepts(intake(["image/jpeg"]), "IMAGE/JPEG; charset=binary"), true);
        assert.equal(workflowTaskFileIntakeAccepts(intake(["image/jpeg"]), "image/png"), false);
        assert.equal(workflowTaskFileIntakeAccepts(intake(["image/*"]), "image/heic"), true);
        assert.equal(workflowTaskFileIntakeAccepts(intake(["image/*"]), "imagex/png"), false);
        assert.equal(workflowTaskFileIntakeAccepts(intake(["image/*"]), undefined), false);
    });
});

describe("workflowTaskCameraPresentation", () => {
    it("reads only the camera renderer", () => {
        assert.equal(workflowTaskCameraPresentation(undefined), undefined);
        assert.equal(workflowTaskCameraPresentation({ renderer: "scanner", field: "code" }), undefined);
    });

    it("defaults the options", () => {
        assert.deepEqual(workflowTaskCameraPresentation({ renderer: "camera" }), {
            renderer: "camera",
            options: { allowGallery: false, maxLongEdge: WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE },
        });
    });

    it("keeps usable options within range", () => {
        assert.deepEqual(workflowTaskCameraPresentation({ renderer: "camera", options: { allowGallery: true, maxLongEdge: 1600 } })?.options, {
            allowGallery: true, maxLongEdge: 1600,
        });
        assert.equal(workflowTaskCameraPresentation({ renderer: "camera", options: { maxLongEdge: 10 } })?.options.maxLongEdge, WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE);
        assert.equal(workflowTaskCameraPresentation({ renderer: "camera", options: { maxLongEdge: 99999 } })?.options.maxLongEdge, WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE);
        assert.equal(workflowTaskCameraPresentation({ renderer: "camera", options: { allowGallery: "yes" } })?.options.allowGallery, false);
    });
});

describe("workflowTaskDocumentScannerPresentation", () => {
    it("reads only the document scanner renderer and drops its options", () => {
        assert.deepEqual(workflowTaskDocumentScannerPresentation({ renderer: "documentScanner", options: { maxPages: 3 } }), { renderer: "documentScanner" });
        assert.equal(workflowTaskDocumentScannerPresentation({ renderer: "camera" }), undefined);
        assert.equal(workflowTaskDocumentScannerPresentation(undefined), undefined);
    });
});
