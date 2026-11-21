import DataError from "./DataError.js";

/**
 * @file The typed error of a conditional write that lost a race: the record still exists, but
 * another write changed one of the values the writer expected to be unchanged (see the `expect`
 * option of ContentService.update). It is a conflict, not a server fault, so it extends DataError
 * and the REST error handler answers 409; writers that can recompute their change re-read the
 * record and try again.
 */

type WriteConflictErrorOptions = {
    /** Collection the write went to. */
    collection: string;
    /** Id of the record whose expected values changed. */
    id: string;
    source?: string;
};

export default class WriteConflictError extends DataError {
    constructor(options: WriteConflictErrorOptions) {
        super({
            message: `The record ${options.id} of "${options.collection}" was changed by another write in the meantime.`,
            source: options.source,
        });
        this.name = "WriteConflictError";
    }
}
