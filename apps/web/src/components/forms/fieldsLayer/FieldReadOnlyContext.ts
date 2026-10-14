import { createContext } from "react";

/**
 * Whether the fields rendered here sit inside a read-only container field — a document, a block or
 * a multiple whose own field is read-only (see isFieldInputDisabled). The container's lock reaches
 * every field inside it, whatever their own settings say: Field provides it for the subtree of each
 * field it renders.
 */
export const FieldReadOnlyContext = createContext(false);
