/**
 * @file The names and hids of the block system, in one place: a document type
 * is named `<app name>/<name>`, an own block of an app the same way, and both
 * carry a hid of their own type. The app's name is the namespace because it is
 * unique in a herp system. A bundle is not, several apps can share one.
 */

export const DOCUMENT_TYPE_HID = /^BlockDocumentType\.[a-f0-9]{24}$/;
export const BLOCK_TYPE_HID = /^BlockDesignerType\.[a-f0-9]{24}$/;

/** An app's name: `pdf.herp.app`, `webdav`. */
const APP_NAME = /^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)*$/;
const NAME = /^[a-zA-Z0-9_-]+$/;

/** The app a document type name belongs to. Undefined when it has not the form `<app name>/<name>`. */
export function appOfDocumentType(name: unknown): string | undefined {
    if (typeof name !== "string") return undefined;
    const [app, own, ...rest] = name.split("/");
    return rest.length === 0 && APP_NAME.test(app ?? "") && NAME.test(own ?? "") ? app : undefined;
}

/** Whether `type` names an own block of `app`: `<app name>/<name>`. */
export function isOwnBlockOf(type: string, app: string): boolean {
    const [prefix, own, ...rest] = type.split("/");
    return rest.length === 0 && prefix === app && NAME.test(own ?? "");
}
