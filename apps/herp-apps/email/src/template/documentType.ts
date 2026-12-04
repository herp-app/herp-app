import { blockTypes, defineDocumentType } from "herp-blocks";

/**
 * @file The document type of a mail template: the blocks the mail renderer
 * draws and what it can do. The renderer map in render.tsx is compiled against
 * it, so a block listed here fails the build until it is drawn there. The
 * validation of a template and of the frame reads it too.
 */

const { text, address, table, totals, image, spacer, columns, button, markdown } = blockTypes;

export const mailTemplate = defineDocumentType()({
    _hid: "BlockDocumentType.6b10473e0117a9df4b1986be",
    // The app's name from manifest.yml is the namespace.
    name: "email.herp.app/template",
    label: "E-mail template",
    // An e-mail cannot rely on a stylesheet, so it reads no class names. It draws round images.
    capabilities: ["roundImage"],
    blocks: { text, address, table, totals, image, spacer, columns, button, markdown },
});
