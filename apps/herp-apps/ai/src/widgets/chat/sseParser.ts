/**
 * @file A parser for a server-sent event stream read with fetch. It takes the stream's bytes chunk
 * by chunk and gives the complete frames of each chunk; what is not complete yet waits for the next
 * chunk. A chunk may end anywhere: in a line, between CR and LF, or inside a character. Comments
 * (the keepalive) give no frame. It knows nothing of the chat.
 */

/** One frame of the stream. `event` is "message" when the frame names none. */
export interface ISseFrame {
    event: string;
    id?: string;
    data: string;
}

export interface ISseParser {
    /** Takes the next bytes of the stream and gives the frames they complete. */
    push(chunk: Uint8Array): ISseFrame[];
}

export function createSseParser(): ISseParser {
    // The decoder keeps the first bytes of a character that a chunk cut in two.
    const decoder = new TextDecoder("utf-8");
    let line = "";
    /** The last character was a CR: a LF that follows belongs to the same line end. */
    let afterCarriageReturn = false;
    let event: string | undefined;
    let id: string | undefined;
    let data: string[] = [];

    const endOfLine = (frames: ISseFrame[]) => {
        if (line === "") {
            // An empty line ends the frame; one without data (comments only) is none.
            if (data.length > 0) frames.push({ event: event ?? "message", ...(id !== undefined ? { id } : {}), data: data.join("\n") });
            event = undefined;
            id = undefined;
            data = [];
            return;
        }
        const colon = line.indexOf(":");
        // A line that starts with a colon is a comment.
        if (colon !== 0) {
            const field = colon < 0 ? line : line.slice(0, colon);
            const rest = colon < 0 ? "" : line.slice(colon + 1);
            const value = rest.startsWith(" ") ? rest.slice(1) : rest;
            if (field === "data") data.push(value);
            else if (field === "event") event = value;
            else if (field === "id") id = value;
        }
        line = "";
    };

    return {
        push(chunk) {
            const frames: ISseFrame[] = [];
            for (const character of decoder.decode(chunk, { stream: true })) {
                if (character === "\n") {
                    if (!afterCarriageReturn) endOfLine(frames);
                    afterCarriageReturn = false;
                } else if (character === "\r") {
                    endOfLine(frames);
                    afterCarriageReturn = true;
                } else {
                    line += character;
                    afterCarriageReturn = false;
                }
            }
            return frames;
        },
    };
}
