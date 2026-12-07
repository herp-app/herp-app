import type { IListResponse } from "./IFilter.js";

/**
 * @file The marketplace: the apps herp.app offers for installation. For now herp.app serves a
 * static catalog (`apps.json`); the core reads it, checks it and adds whether an app is already
 * there. Titles and descriptions come in several languages, English is always there.
 */

/** A text in several languages, by language code (`en`, `de`, …). English is required. */
export type ILocalizedText = { en: string } & Record<string, string>;

/** One app of the catalog. */
export interface IMarketplaceApp {
    /** A stable id, e.g. `email`. */
    id: string;
    /** The name the app registers under (its manifest `name`, e.g. `email.herp.app`). */
    name?: string;
    title: ILocalizedText;
    description: ILocalizedText;
    /** Absolute https URL of the icon (svg or png). */
    icon: string;
    /** The image reference the core adds the app from, e.g. `herpapp/email:latest`. */
    image: string;
}

/** The catalog as herp.app serves it. */
export interface IMarketplaceCatalog {
    apps: Array<IMarketplaceApp>;
}

/**
 * One app of the catalog as the core lists it: with the app record it matches, if any. An app
 * record matches by its name, or else by an image from the same repository.
 */
export interface IMarketplaceEntry extends IMarketplaceApp {
    /** The id of the app record from the same image repository, once the app was added. */
    appId?: string;
    /** Whether that app is installed. */
    installed?: boolean;
}

/**
 * The marketplace as the core answers it: the apps, and whether this herp can install them, which
 * needs a container runtime that runs the apps.
 */
export interface IMarketplaceList extends IListResponse<IMarketplaceEntry> {
    canInstall: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The string members of a language map, or undefined when English is missing. */
function readLocalizedText(value: unknown): ILocalizedText | undefined {
    if (!isRecord(value)) {
        return undefined;
    }
    const text: Record<string, string> = {};
    for (const [language, content] of Object.entries(value)) {
        if (typeof content === "string" && content.trim()) {
            text[language] = content;
        }
    }
    return typeof text.en === "string" ? (text as ILocalizedText) : undefined;
}

/** The icon as an absolute https URL, a relative one resolved against the catalog. */
function readIconUrl(value: unknown, baseUrl: string): string | undefined {
    if (typeof value !== "string" || !value.trim()) {
        return undefined;
    }
    try {
        const url = new URL(value, baseUrl);
        // http only for a local catalog while developing; never another scheme.
        return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Read a catalog. An entry that misses something is left out and named in `skipped`, so one
 * broken entry does not hide the others.
 *
 * @throws Error when the value has no `apps` list.
 */
export function readMarketplaceCatalog(value: unknown, baseUrl: string): { apps: Array<IMarketplaceApp>; skipped: Array<string> } {
    if (!isRecord(value) || !Array.isArray(value.apps)) {
        throw new Error("The marketplace catalog has no apps list");
    }
    const apps: Array<IMarketplaceApp> = [];
    const skipped: Array<string> = [];
    const seen = new Set<string>();
    value.apps.forEach((raw, index) => {
        const id = isRecord(raw) && typeof raw.id === "string" ? raw.id.trim() : "";
        const label = id || `#${index}`;
        if (!isRecord(raw) || !id) {
            skipped.push(`${label}: no id`);
            return;
        }
        if (seen.has(id)) {
            skipped.push(`${label}: the id is used twice`);
            return;
        }
        const title = readLocalizedText(raw.title);
        const description = readLocalizedText(raw.description);
        const icon = readIconUrl(raw.icon, baseUrl);
        const image = typeof raw.image === "string" ? raw.image.trim() : "";
        if (!title || !description) {
            skipped.push(`${label}: title and description need an English text`);
            return;
        }
        if (!icon || !image) {
            skipped.push(`${label}: no icon or no image`);
            return;
        }
        seen.add(id);
        const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : undefined;
        apps.push({ id, ...(name ? { name } : {}), title, description, icon, image });
    });
    return { apps, skipped };
}

/** The text in the user's language, then in its base language (`de` for `de-AT`), else English. */
export function localizedText(text: ILocalizedText, language: string | undefined): string {
    if (language) {
        const exact = text[language];
        if (exact) {
            return exact;
        }
        const base = text[language.split(/[-_]/)[0]];
        if (base) {
            return base;
        }
    }
    return text.en;
}
