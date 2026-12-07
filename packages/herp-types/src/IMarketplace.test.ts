import { describe, it } from "node:test";
import assert from "node:assert/strict";
// api and web import these names from the package root, so the test does too.
import { localizedText, readMarketplaceCatalog } from "./types.js";
import type { ILocalizedText } from "./types.js";

/**
 * @file Tests of the marketplace catalog: reading the JSON herp.app serves (invalid entries are left
 * out, a relative icon is resolved against the catalog's address, the app name is optional) and
 * choosing a text in the user's language with English as the fallback.
 */

const BASE = "https://herp.app/marketplace/apps.json";

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: "email",
        name: "email.herp.app",
        title: { en: "E-Mail", de: "E-Mail" },
        description: { en: "Mailboxes in herp.", de: "Postfächer in herp." },
        icon: "icons/email.svg",
        image: "herpapp/email:latest",
        ...overrides,
    };
}

describe("readMarketplaceCatalog", () => {
    it("reads the apps and resolves a relative icon against the catalog address", () => {
        const { apps, skipped } = readMarketplaceCatalog({ apps: [entry()] }, BASE);
        assert.deepEqual(skipped, []);
        assert.equal(apps.length, 1);
        assert.equal(apps[0].icon, "https://herp.app/marketplace/icons/email.svg");
        assert.equal(apps[0].image, "herpapp/email:latest");
        assert.deepEqual(apps[0].title, { en: "E-Mail", de: "E-Mail" });
        assert.equal(apps[0].name, "email.herp.app");
    });

    it("keeps an entry without the app name, which then matches by its image only", () => {
        const { apps } = readMarketplaceCatalog({ apps: [entry({ name: undefined }), entry({ id: "b", name: 7 })] }, BASE);
        assert.deepEqual(apps.map((app) => app.name), [undefined, undefined]);
    });

    it("keeps an absolute https icon", () => {
        const { apps } = readMarketplaceCatalog({ apps: [entry({ icon: "https://cdn.example.com/a.svg" })] }, BASE);
        assert.equal(apps[0].icon, "https://cdn.example.com/a.svg");
    });

    it("leaves out entries without an id, an English title and description, an image or an icon", () => {
        const { apps, skipped } = readMarketplaceCatalog({
            apps: [
                entry({ id: "" }),
                entry({ id: "a", title: { de: "Nur deutsch" } }),
                entry({ id: "b", description: "not a map" }),
                entry({ id: "c", image: "" }),
                entry({ id: "d", icon: "javascript:alert(1)" }),
                entry({ id: "ok" }),
                "not an object",
            ],
        }, BASE);
        assert.deepEqual(apps.map((app) => app.id), ["ok"]);
        assert.equal(skipped.length, 6);
    });

    it("leaves out a second entry with the same id", () => {
        const { apps, skipped } = readMarketplaceCatalog({ apps: [entry(), entry({ image: "herpapp/other" })] }, BASE);
        assert.equal(apps.length, 1);
        assert.equal(skipped.length, 1);
    });

    it("drops texts that are no strings", () => {
        const { apps } = readMarketplaceCatalog({ apps: [entry({ title: { en: "Mail", de: 7 } })] }, BASE);
        assert.deepEqual(apps[0].title, { en: "Mail" });
    });

    it("refuses a catalog without an apps list", () => {
        assert.throws(() => readMarketplaceCatalog({ items: [] }, BASE), /apps/);
        assert.throws(() => readMarketplaceCatalog(null, BASE), /apps/);
    });
});

describe("localizedText", () => {
    const text: ILocalizedText = { en: "Install", de: "Installieren" };

    it("takes the user's language", () => {
        assert.equal(localizedText(text, "de"), "Installieren");
    });

    it("takes the base language of a regional code", () => {
        assert.equal(localizedText(text, "de-AT"), "Installieren");
    });

    it("falls back to English", () => {
        assert.equal(localizedText(text, "fr"), "Install");
        assert.equal(localizedText(text, undefined), "Install");
    });
});
