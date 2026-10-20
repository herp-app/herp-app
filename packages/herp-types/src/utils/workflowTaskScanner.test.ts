import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    WORKFLOW_CODE_FORMATS,
    WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH,
    WORKFLOW_SCAN_PATTERN_MAX_LENGTH,
    isWorkflowCodeFormat,
    workflowScanPatternMatches,
    workflowScanPatternProblem,
    workflowTaskScannerPresentation,
} from "./workflowTaskScanner.js";

/**
 * @file Unit tests of the scanner presentation: the code formats, the safe-pattern rule (length,
 * compile, backreferences, lookarounds, nested quantifiers, alternation under a repeat,
 * overlapping back-to-back quantifiers), full-match pattern hints with the code length cap and the
 * tolerant scanner presentation reader.
 */

describe("WORKFLOW_CODE_FORMATS", () => {
    it("uses the expo-camera barcode type names", () => {
        assert.deepEqual([...WORKFLOW_CODE_FORMATS], [
            "qr", "code128", "code39", "code93", "ean13", "ean8", "upc_a", "upc_e",
            "itf14", "codabar", "datamatrix", "pdf417", "aztec",
        ]);
        assert.equal(isWorkflowCodeFormat("ean13"), true);
        assert.equal(isWorkflowCodeFormat("EAN13"), false);
        assert.equal(isWorkflowCodeFormat("manual"), false);
    });
});

describe("workflowScanPatternProblem", () => {
    it("accepts typical code patterns", () => {
        for (const pattern of [
            "\\d{13}",
            "[A-Z]{2}-\\d+",
            "ORD-(\\d{3}-){2}\\d{4}",
            "(-\\d+)?",
            "(?:LOT|SN)\\d{4,8}",
            "(?<prefix>[A-Z]+)\\d*",
            "[(+*)]\\d+",
            "a+?b*",
            "\\(\\d+\\)+",
            "[A-Z]+\\d+",
            "[A-Z]{2}-\\d+-\\d+",
            "LOT.*",
            "(?:LOT|SN)-\\d+",
            "(?:A|B)-\\d+",
        ]) {
            assert.equal(workflowScanPatternProblem(pattern), undefined, pattern);
        }
    });

    it("rejects patterns that do not compile or are too long", () => {
        assert.match(workflowScanPatternProblem("(ab") ?? "", /does not compile/);
        assert.match(workflowScanPatternProblem("x".repeat(WORKFLOW_SCAN_PATTERN_MAX_LENGTH + 1)) ?? "", /longer than 200/);
        assert.equal(workflowScanPatternProblem("x".repeat(WORKFLOW_SCAN_PATTERN_MAX_LENGTH)), undefined);
    });

    it("rejects backreferences and lookarounds", () => {
        assert.match(workflowScanPatternProblem("(a)\\1") ?? "", /backreference/);
        assert.match(workflowScanPatternProblem("(?<x>a)\\k<x>") ?? "", /backreference/);
        for (const pattern of ["a(?=b)", "a(?!b)", "(?<=a)b", "(?<!a)b"]) {
            assert.match(workflowScanPatternProblem(pattern) ?? "", /lookahead or lookbehind/, pattern);
        }
    });

    it("rejects nested quantifiers", () => {
        for (const pattern of ["(a+)+", "(a*)*", "(ab?)+", "(\\d+){2}", "((a+)b)*", "(?:[A-Z]+\\d)*", "(a|b+){2,}"]) {
            assert.match(workflowScanPatternProblem(pattern) ?? "", /nested quantifiers/, pattern);
        }
    });

    it("rejects a repeated group that contains an alternation", () => {
        for (const pattern of ["(\\d|\\d{2})+X", "(a|aa)*b", "(?:A|B){2}", "((a|b)c)+"]) {
            assert.match(workflowScanPatternProblem(pattern) ?? "", /contains an alternation/, pattern);
        }
    });

    it("rejects the same atom (or .) variable-quantified back to back", () => {
        for (const pattern of ["\\d+\\d+\\d+X", ".*.*.*X", "\\d*.+", "a+a*", "[0-9]+[0-9]?"]) {
            assert.match(workflowScanPatternProblem(pattern) ?? "", /overlapping atoms/, pattern);
        }
        // A fixed count in between breaks the run; a lazy marker is no atom.
        assert.equal(workflowScanPatternProblem("\\d+-\\d+"), undefined);
        assert.equal(workflowScanPatternProblem("\\d+\\d{3}"), undefined);
        assert.equal(workflowScanPatternProblem("a+?b+"), undefined);
    });
});

describe("workflowScanPatternMatches", () => {
    it("matches in full", () => {
        assert.equal(workflowScanPatternMatches("\\d{3}", "123"), true);
        assert.equal(workflowScanPatternMatches("\\d{3}", "1234"), false);
        assert.equal(workflowScanPatternMatches("A|B", "AB"), false);
    });

    it("lets everything through without a usable pattern", () => {
        assert.equal(workflowScanPatternMatches(undefined, "anything"), true);
        assert.equal(workflowScanPatternMatches("(a+)+", "b"), true);
    });

    it("never matches a code longer than the cap against a usable pattern", () => {
        assert.equal(workflowScanPatternMatches(".*", "x".repeat(WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH)), true);
        assert.equal(workflowScanPatternMatches(".*", "x".repeat(WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH + 1)), false);
        assert.equal(workflowScanPatternMatches(undefined, "x".repeat(WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH + 1)), true);
    });
});

describe("workflowTaskScannerPresentation", () => {
    it("reads a scanner presentation", () => {
        assert.deepEqual(workflowTaskScannerPresentation({
            renderer: "scanner", field: "code",
            options: { formatField: "format", formats: ["qr", "ean13"], pattern: "\\d+" },
        }), {
            renderer: "scanner", field: "code",
            options: { formatField: "format", formats: ["qr", "ean13"], pattern: "\\d+" },
        });
    });

    it("is undefined for other renderers, missing fields and garbage", () => {
        assert.equal(workflowTaskScannerPresentation({ renderer: "camera", field: "code" }), undefined);
        assert.equal(workflowTaskScannerPresentation({ renderer: "scanner" }), undefined);
        assert.equal(workflowTaskScannerPresentation(undefined), undefined);
        assert.equal(workflowTaskScannerPresentation("scanner"), undefined);
    });

    it("drops unusable options", () => {
        assert.deepEqual(workflowTaskScannerPresentation({
            renderer: "scanner", field: "code",
            options: { formatField: "", formats: ["qr", "telepathy", "qr"], pattern: "(a+)+" },
        }), { renderer: "scanner", field: "code", options: { formats: ["qr"] } });
        assert.deepEqual(workflowTaskScannerPresentation({
            renderer: "scanner", field: "code", options: { formats: ["unknown"], pattern: 5 },
        }), { renderer: "scanner", field: "code", options: {} });
        assert.deepEqual(workflowTaskScannerPresentation({ renderer: "scanner", field: "code", options: [] }),
            { renderer: "scanner", field: "code", options: {} });
    });
});
