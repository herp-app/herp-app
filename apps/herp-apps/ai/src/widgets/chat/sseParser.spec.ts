import { describe, expect, it } from "@jest/globals";
import type { ISseFrame } from "./sseParser.js";
import { createSseParser } from "./sseParser.js";

/**
 * @file Specs of the server-sent event parser: it turns the bytes of a stream into frames, however
 * the network cuts them into chunks, also in the middle of a line, a line end or a character.
 */

const bytes = (text: string) => new TextEncoder().encode(text);

/** Every frame the parser gives for the chunks, in order. */
function parse(chunks: Uint8Array[]): ISseFrame[] {
    const parser = createSseParser();
    return chunks.flatMap((chunk) => parser.push(chunk));
}

describe("createSseParser", () => {

    it("reads a frame with id and data", () => {
        expect(parse([bytes('id: 3\ndata: {"seq":3}\n\n')])).toEqual([{ event: "message", id: "3", data: '{"seq":3}' }]);
    });

    it("reads the event name, and says message without one", () => {
        expect(parse([bytes('event: reconnect\ndata: {"next":4}\n\ndata: x\n\n')])).toEqual([
            { event: "reconnect", data: '{"next":4}' },
            { event: "message", data: "x" },
        ]);
    });

    it("reads several frames of one chunk", () => {
        expect(parse([bytes("id: 0\ndata: a\n\nid: 1\ndata: b\n\n")]).map((frame) => frame.data)).toEqual(["a", "b"]);
    });

    it("gives the same frames wherever the stream is cut in two", () => {
        const stream = bytes(': open\n\nid: 0\ndata: {"text":"Grüße"}\n\n: keepalive\n\nevent: end\ndata: {"next":1}\n\n');
        const whole = parse([stream]);

        expect(whole).toEqual([
            { event: "message", id: "0", data: '{"text":"Grüße"}' },
            { event: "end", data: '{"next":1}' },
        ]);
        for (let cut = 0; cut <= stream.length; cut += 1) {
            expect(parse([stream.slice(0, cut), stream.slice(cut)])).toEqual(whole);
        }
    });

    it("gives the same frames when every byte comes alone", () => {
        const stream = bytes("id: 0\r\ndata: ä\r\n\r\nid: 1\ndata: b\n\n");

        expect(parse([...stream].map((byte) => Uint8Array.of(byte)))).toEqual([
            { event: "message", id: "0", data: "ä" },
            { event: "message", id: "1", data: "b" },
        ]);
    });

    it("keeps a frame back until its empty line came", () => {
        const parser = createSseParser();

        expect(parser.push(bytes("id: 0\ndata: a\n"))).toEqual([]);
        expect(parser.push(bytes("\n"))).toEqual([{ event: "message", id: "0", data: "a" }]);
    });

    it("skips comments, and gives no frame for comments alone", () => {
        expect(parse([bytes(": open\n\n: keepalive\n\n:\n\ndata: a\n: between\n\n")])).toEqual([{ event: "message", data: "a" }]);
    });

    it("joins several data lines with a line break", () => {
        expect(parse([bytes("data: one\ndata: two\n\n")])).toEqual([{ event: "message", data: "one\ntwo" }]);
    });

    it("takes a field without a space after the colon and removes only one space", () => {
        expect(parse([bytes("data:a\n\ndata:  b\n\n")]).map((frame) => frame.data)).toEqual(["a", " b"]);
    });

    it("reads line ends of every kind: LF, CRLF and CR", () => {
        expect(parse([bytes("data: a\r\n\r\ndata: b\r\rdata: c\n\n")]).map((frame) => frame.data)).toEqual(["a", "b", "c"]);
    });

    it("ignores fields it does not know and a frame without data", () => {
        expect(parse([bytes("retry: 100\nfoo: bar\n\nevent: only\n\ndata: a\n\n")])).toEqual([{ event: "message", data: "a" }]);
    });
});
