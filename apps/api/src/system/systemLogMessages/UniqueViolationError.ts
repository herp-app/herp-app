import DataError from "./DataError.js";

/**
 * @file The typed error of a write refused by a unique index: another record of the collection
 * already holds the value. It is a conflict of the client's data, not a server fault, so it
 * extends DataError and the REST error handler answers 409. The storage adapter raises it in
 * place of the database's own duplicate-key error (Mongo's E11000).
 */

type UniqueViolationErrorOptions = {
    /** Collection the write went to. */
    collection: string;
    /** Paths of the unique index that refused the write; empty when the database named none. */
    fields: Array<string>;
    source?: string;
};

export default class UniqueViolationError extends DataError {
    public readonly fields: Array<string>;

    constructor(options: UniqueViolationErrorOptions) {
        const { collection, fields } = options;
        // Only the field names: the value may be a credential digest (a unique `sensitive` field).
        const named = fields.map((field) => `"${field}"`).join(", ");
        super({
            message: fields.length > 0
                ? `Another record of "${collection}" already has this value for ${named}, which must be unique.`
                : `Another record of "${collection}" already has a value that must be unique.`,
            source: options.source,
        });
        this.name = "UniqueViolationError";
        this.fields = fields;
    }
}
