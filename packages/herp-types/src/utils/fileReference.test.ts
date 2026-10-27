import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FILE_REFERENCE_KINDS } from "../IFileReference.js";
import { isAppFileReference, isFileReference, isInlineFileReference, isTaskFileReference } from "./fileReference.js";

/**
 * @file Unit tests of the file-reference guards: each shape is recognised by its own guard only,
 * required fields must be non-empty strings, and the union guard accepts all three shapes.
 */

const appFile = { kind: FILE_REFERENCE_KINDS.app, app: "pdf", path: "/files/1", token: "t", filename: "a.pdf" };
const inlineFile = { kind: FILE_REFERENCE_KINDS.inline, filename: "a.csv", data: "YQ==" };
const taskFile = { kind: FILE_REFERENCE_KINDS.task, task: "Content__system__workflowTasks.abc", file: "f1", filename: "photo.jpg" };

describe("isTaskFileReference", () => {
    it("accepts a task file with task, file and filename", () => {
        assert.equal(isTaskFileReference(taskFile), true);
        assert.equal(isTaskFileReference({ ...taskFile, contentType: "image/jpeg", size: 12 }), true);
    });

    it("refuses missing or empty required fields", () => {
        assert.equal(isTaskFileReference({ ...taskFile, task: "" }), false);
        assert.equal(isTaskFileReference({ ...taskFile, file: undefined }), false);
        assert.equal(isTaskFileReference({ ...taskFile, filename: 3 }), false);
    });

    it("refuses the other shapes and non-objects", () => {
        assert.equal(isTaskFileReference(appFile), false);
        assert.equal(isTaskFileReference(inlineFile), false);
        assert.equal(isTaskFileReference([taskFile]), false);
        assert.equal(isTaskFileReference(null), false);
    });
});

describe("isFileReference", () => {
    it("accepts every shape", () => {
        assert.equal(isFileReference(appFile), true);
        assert.equal(isFileReference(inlineFile), true);
        assert.equal(isFileReference(taskFile), true);
    });

    it("keeps the single-shape guards apart", () => {
        assert.equal(isAppFileReference(taskFile), false);
        assert.equal(isInlineFileReference(taskFile), false);
        assert.equal(isFileReference({ kind: "other", filename: "x" }), false);
    });
});
