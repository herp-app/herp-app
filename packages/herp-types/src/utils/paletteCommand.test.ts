import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PALETTE_COMMAND_PATTERN, isValidPaletteCommand } from "./paletteCommand.js";

/**
 * @file Specs of the command rule of palette entries: a short lowercase word that the palette lists
 * after a `/`, starting with a letter, with digits and dashes after it, at most 24 characters.
 */

describe("isValidPaletteCommand", () => {
    it("takes short lowercase words", () => {
        for (const command of ["ask", "a", "note2", "find-order", "x".repeat(24)]) {
            assert.equal(isValidPaletteCommand(command), true, command);
        }
    });

    it("refuses what is no such word", () => {
        for (const command of ["", "Ask", "2ask", "-ask", "ask me", "/ask", "ask_me", "äsk", "x".repeat(25)]) {
            assert.equal(isValidPaletteCommand(command), false, command);
        }
    });

    it("names its rule", () => {
        assert.equal(PALETTE_COMMAND_PATTERN.source, "^[a-z][a-z0-9-]{0,23}$");
    });
});
