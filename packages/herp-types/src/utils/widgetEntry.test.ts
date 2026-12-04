import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isValidWidgetEntry } from "./widgetEntry.js";

/**
 * @file Specs of the bundle path rule of app widgets and palette panels: plain relative segments
 * only, nothing that leaves the UI root once a browser resolves it, and nothing that ends the path.
 */

describe("isValidWidgetEntry", () => {
    it("takes plain relative paths", () => {
        for (const entry of ["widgets.js", "widgets/palette.js", "build/ui/my_widget-1.0.js"]) {
            assert.equal(isValidWidgetEntry(entry), true, entry);
        }
    });

    it("refuses what leaves the UI root, restarts the path or ends it", () => {
        for (const entry of [
            "", "/widgets/x.js", "../x.js", "widgets/../../x.js", "./x.js", "widgets//x.js", "widgets/",
            "https://example.com/x.js", "widgets\\x.js", "%2e%2e/%2e%2e/other/ui/x.js",
            "widgets/x.js?v=1", "widgets/x.js#top", "my widget.js",
        ]) {
            assert.equal(isValidWidgetEntry(entry), false, entry);
        }
    });
});
