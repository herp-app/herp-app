import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IWorkflowTaskFileIntake } from "herp-types/mobile";
import { HttpError, OfflineError } from "../session/sessionClient";
import {
    cameraCanSubmit,
    cameraErrorText,
    cameraSubmitBody,
    fileSizeText,
    isCacheFile,
    isFileGone,
    isSandboxFile,
    pageCountText,
    photoFileName,
    photoUploadPart,
    photoResize,
    photosRemaining,
    scanFileName,
    scanUploadPart,
    taskFilePath,
    taskFilesOf,
    taskFilesPath,
    taskPath,
    taskSubmitPath,
} from "./cameraTask";

/**
 * @file Tests for cameraTask: the task's routes, the files of a loaded task, the scale-down of a
 * photo, the upload names and parts of a photo and a scan, which local files are the phone's cache
 * copies or inside the app's sandbox, the remaining count, when the standard submit may be
 * pressed, the submit body, a removal that found the file gone, the caption texts and the inline
 * error text.
 */

const INTAKE: IWorkflowTaskFileIntake = { minFiles: 2, maxFiles: 5, maxBytes: 10_000_000, contentTypes: ["image/jpeg"] };
const TASK = "Content__system__workflowTasks.aaaaaaaaaaaaaaaaaaaaaaaa";

describe("task routes", () => {
    it("builds the task, upload, file and submit paths with encoded ids", () => {
        assert.equal(taskPath(TASK), `/workflows/tasks/${TASK}`);
        assert.equal(taskFilesPath(TASK), `/workflows/tasks/${TASK}/files`);
        assert.equal(taskFilePath(TASK, "f 1/x"), `/workflows/tasks/${TASK}/files/f%201%2Fx`);
        assert.equal(taskSubmitPath(TASK), `/workflows/tasks/${TASK}/submit`);
    });
});

describe("taskFilesOf", () => {
    it("reads the uploaded files and drops junk", () => {
        const file = { file: "f1", filename: "a.jpg", contentType: "image/jpeg", size: 10, uploadedBy: "User.1", at: "2026-10-26T10:00:00.000Z" };
        assert.deepEqual(taskFilesOf({ files: [file, { file: "" }, null, "f2", { filename: "b.jpg" }] }), [file]);
        assert.deepEqual(taskFilesOf({}), []);
        assert.deepEqual(taskFilesOf(undefined), []);
        assert.deepEqual(taskFilesOf({ files: "f1" }), []);
    });
});

describe("photoResize", () => {
    it("sets the long side to the maximum and keeps photos that fit", () => {
        assert.deepEqual(photoResize(4032, 3024, 2560), { width: 2560 });
        assert.deepEqual(photoResize(3024, 4032, 2560), { height: 2560 });
        assert.deepEqual(photoResize(3000, 3000, 2560), { width: 2560 });
        assert.equal(photoResize(2560, 1440, 2560), undefined);
        assert.equal(photoResize(800, 600, 2560), undefined);
    });

    it("leaves a photo of unknown size alone", () => {
        assert.equal(photoResize(0, 3000, 2560), undefined);
        assert.equal(photoResize(Number.NaN, 3000, 2560), undefined);
    });
});

describe("photoUploadPart", () => {
    it("hands the bytes over under the upload name as JPEG, read only when sent", async () => {
        let reads = 0;
        const part = photoUploadPart({ bytes: async () => { reads += 1; return new Uint8Array([1, 2, 3]); } }, "IMG_1234.jpg");

        assert.equal(part.name, "IMG_1234.jpg");
        assert.equal(part.type, "image/jpeg");
        assert.equal(reads, 0);
        assert.deepEqual([...await part.bytes()], [1, 2, 3]);
        // A retry after a 401 sends the same form again: the bytes can be read twice.
        assert.deepEqual([...await part.bytes()], [1, 2, 3]);
        assert.equal(reads, 2);
    });
});

describe("scanUploadPart", () => {
    it("hands the PDF over from memory under the scan's name as application/pdf, as often as sent", async () => {
        const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
        const part = scanUploadPart(pdf, "scan-20261027-101500.pdf");

        assert.equal(part.name, "scan-20261027-101500.pdf");
        assert.equal(part.type, "application/pdf");
        assert.equal(await part.bytes(), pdf);
        assert.equal(await part.bytes(), pdf);
    });
});

describe("photoFileName", () => {
    const at = new Date(2026, 9, 26, 9, 5, 7);
    it("keeps the picked name with a .jpg extension", () => {
        assert.equal(photoFileName("IMG_1234.HEIC", at), "IMG_1234.jpg");
        assert.equal(photoFileName("scan.final.png", at), "scan.final.jpg");
        assert.equal(photoFileName("a/b\\c\u0007.jpg", at), "abc.jpg");
    });

    it("names an unnamed photo after the time it was taken", () => {
        assert.equal(photoFileName(undefined, at), "photo-20261026-090507.jpg");
        assert.equal(photoFileName(null, at), "photo-20261026-090507.jpg");
        assert.equal(photoFileName("  .jpg", at), "photo-20261026-090507.jpg");
    });
});

describe("scanFileName", () => {
    it("names a scan after the time it was scanned, in local time", () => {
        assert.equal(scanFileName(new Date(2026, 9, 27, 14, 3, 9)), "scan-20261027-140309.pdf");
        assert.equal(scanFileName(new Date(2026, 0, 1, 0, 0, 0)), "scan-20260101-000000.pdf");
    });
});

describe("isCacheFile", () => {
    const cache = "file:///var/mobile/Containers/Data/Application/X/Library/Caches/";
    it("accepts files below the cache directory, also under /private on iOS", () => {
        assert.equal(isCacheFile(`${cache}ImagePicker/1.jpg`, cache), true);
        assert.equal(isCacheFile("file:///private/var/mobile/Containers/Data/Application/X/Library/Caches/ImageManipulator/2.jpg", cache), true);
        assert.equal(isCacheFile("file:///data/user/0/app/cache/ImagePicker/3.jpg", "file:///data/user/0/app/cache"), true);
    });

    it("refuses anything else", () => {
        assert.equal(isCacheFile(undefined, cache), false);
        assert.equal(isCacheFile(cache, cache), false);
        assert.equal(isCacheFile("file:///var/mobile/Containers/Data/Application/X/Documents/1.jpg", cache), false);
        assert.equal(isCacheFile(`${cache}../Documents/1.jpg`, cache), false);
        assert.equal(isCacheFile("content://media/external/images/1", cache), false);
        assert.equal(isCacheFile(`${cache}1.jpg`, ""), false);
    });
});

describe("isSandboxFile", () => {
    const app = "file:///var/mobile/Containers/Data/Application/X";
    const sandbox = [`${app}/Library/Caches/`, `${app}/Documents/`];

    it("accepts the scanner's page images in Documents (iOS) and the cache (Android)", () => {
        assert.equal(isSandboxFile(`${app}/Documents/DOCUMENT_SCAN_0_20261027_101500.jpg`, sandbox), true);
        assert.equal(isSandboxFile(`file:///private/var/mobile/Containers/Data/Application/X/Documents/DOCUMENT_SCAN_1_20261027_101500.jpg`, sandbox), true);
        assert.equal(isSandboxFile(`${app}/Library/Caches/1.jpg`, sandbox), true);
        assert.equal(isSandboxFile("file:///data/user/0/app/cache/mlkit_docscan_ui_client/1.jpg", ["file:///data/user/0/app/cache/", "file:///data/user/0/app/files/"]), true);
    });

    it("refuses anything outside them", () => {
        assert.equal(isSandboxFile(undefined, sandbox), false);
        assert.equal(isSandboxFile(`${app}/Documents/`, sandbox), false);
        assert.equal(isSandboxFile(`${app}/Documents/../tmp/1.jpg`, sandbox), false);
        assert.equal(isSandboxFile(`${app}/tmp/1.jpg`, sandbox), false);
        assert.equal(isSandboxFile("file:///var/mobile/Containers/Data/Application/Y/Documents/1.jpg", sandbox), false);
        assert.equal(isSandboxFile("content://media/external/images/1", sandbox), false);
        assert.equal(isSandboxFile(`${app}/Documents/1.jpg`, []), false);
    });
});

describe("photosRemaining and cameraCanSubmit", () => {
    it("counts every photo in the strip against the maximum", () => {
        assert.equal(photosRemaining(INTAKE, 0), 5);
        assert.equal(photosRemaining(INTAKE, 4), 1);
        assert.equal(photosRemaining(INTAKE, 7), 0);
    });

    it("submits with enough uploaded photos and no upload under way", () => {
        assert.equal(cameraCanSubmit(INTAKE, 1, false), false);
        assert.equal(cameraCanSubmit(INTAKE, 2, false), true);
        assert.equal(cameraCanSubmit(INTAKE, 2, true), false);
        assert.equal(cameraCanSubmit({ ...INTAKE, minFiles: 0 }, 0, false), true);
    });

    it("posts no values and the pressed button", () => {
        assert.deepEqual(cameraSubmitBody("submit"), { values: {}, button: "submit" });
        assert.deepEqual(cameraSubmitBody("noPhoto"), { values: {}, button: "noPhoto" });
    });
});

describe("isFileGone", () => {
    it("is the server's 404 only", () => {
        assert.equal(isFileGone(new HttpError(404, "File f1 of workflow task x not found")), true);
        assert.equal(isFileGone(new HttpError(400, "The task is no longer open (status: done)")), false);
        assert.equal(isFileGone(new OfflineError()), false);
        assert.equal(isFileGone(new Error("404")), false);
    });
});

describe("pageCountText and fileSizeText", () => {
    it("counts pages", () => {
        assert.equal(pageCountText(1), "1 page");
        assert.equal(pageCountText(3), "3 pages");
    });

    it("shows bytes, KB and MB like the server counts them", () => {
        assert.equal(fileSizeText(0), "0 B");
        assert.equal(fileSizeText(1023), "1023 B");
        assert.equal(fileSizeText(1024), "1 KB");
        assert.equal(fileSizeText(850 * 1024 + 300), "850 KB");
        assert.equal(fileSizeText(1024 * 1024 - 1), "1023 KB");
        assert.equal(fileSizeText(1024 * 1024), "1.0 MB");
        assert.equal(fileSizeText(1.25 * 1024 * 1024), "1.3 MB");
        assert.equal(fileSizeText(12.4 * 1024 * 1024), "12 MB");
        assert.equal(fileSizeText(Number.NaN), "");
        assert.equal(fileSizeText(-1), "");
    });
});

describe("cameraErrorText", () => {
    it("shows the server's refusal, offline and the fallback", () => {
        assert.equal(cameraErrorText(new HttpError(409, "The task takes at most 5 files"), "x"), "The task takes at most 5 files");
        assert.equal(cameraErrorText(new OfflineError(), "x"), "Server not reachable");
        assert.equal(cameraErrorText(new Error("boom"), "The photo could not be uploaded"), "The photo could not be uploaded");
    });
});
