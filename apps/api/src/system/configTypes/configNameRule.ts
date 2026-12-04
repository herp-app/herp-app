/**
 * @file The rule a config name keeps, as a check of one value. A config name becomes part of the
 * path of a config file or folder, so it holds letters, digits, `_` and `-` only. No separator, no
 * `..` and no leading dot can then steer a write into another bundle or out of the configuration
 * tree. The file has no imports, so every writer and helper can ask it. Which params of a migration
 * operation must keep the rule is answered in configNames.ts. The file also says how a writer
 * shows a value of a yml or a param in a message (shown).
 */

const CONFIG_NAME = /^[a-zA-Z0-9_-]+$/;

/**
 * Whether the value can name a config file or folder. A number is taken as it reads, since a yml
 * holds a name of digits as one. An absent value is no name.
 */
export function isConfigName(value: unknown): boolean {
    return (typeof value === 'string' || typeof value === 'number') && CONFIG_NAME.test(String(value));
}

/** A value of a yml or a param in a message: a text, number or flag JSON-quoted, anything else by its type. */
export function shown(value: unknown): string {
    const readable = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
    return readable ? JSON.stringify(value) : `of type ${typeof value}`;
}
