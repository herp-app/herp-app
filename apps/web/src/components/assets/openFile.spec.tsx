import { Provider, createStore } from "jotai";
import { act, fireEvent, render, screen, waitFor } from "../../../test/util/test-utils";
import ModalRoot from "../../app/modal/ModalRoot";
import { FileViewerHost, drawableKind, resolveType, useOpenFile } from "./openFile";
import { decodeText } from "./assetUtils";

/**
 * @file Unit tests of the widget file viewer: which type a file is shown as (an octet-stream PDF by
 * its extension), which types this browser draws, how text bytes are decoded, and the whole path —
 * an html file opens as its source in plain text, an svg is drawn from a data: URL, a PDF opens in
 * the PDF element, the bytes behind every blob: URL that could be opened are typed as a plain file,
 * and a type the browser cannot draw is downloaded without a modal.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

/** The blobs handed to `URL.createObjectURL`, by the URL it returned. */
let created: Map<string, Blob>;

beforeEach(() => {
    created = new Map();
    URL.createObjectURL = vi.fn((blob: Blob) => {
        const url = `blob:test/${created.size + 1}`;
        created.set(url, blob);
        return url;
    });
    URL.revokeObjectURL = vi.fn();
    // The viewer reads a text through fetch; here it reads the blob behind the URL.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const blob = created.get(String(input));
        return blob ? new Response(await blob.text()) : new Response("", { status: 404 });
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** A button that hands one file to the viewer. */
function Opener({ blob, filename, contentType }: { blob: Blob; filename: string; contentType?: string }) {
    const openFile = useOpenFile();
    return <button onClick={() => openFile({ blob, filename, contentType })}>open</button>;
}

/** Renders the viewer host with its own store: files left open by another test stay there. */
function renderOpener(blob: Blob, filename: string, contentType?: string) {
    return render(<Provider store={createStore()}>
        <ModalRoot />
        <FileViewerHost />
        <Opener blob={blob} filename={filename} contentType={contentType} />
    </Provider>);
}

/** The types of every blob a URL was made for. */
const createdTypes = () => [...created.values()].map((blob) => blob.type);

describe("resolveType", () => {
    it("keeps a declared type with its parameters", () => {
        expect(resolveType({ blob: new Blob([]), filename: "a.txt", contentType: "text/plain; charset=iso-8859-1" }))
            .toBe("text/plain; charset=iso-8859-1");
    });

    it("takes the blob's type when none is declared", () => {
        expect(resolveType({ blob: new Blob([], { type: "image/png" }), filename: "a" })).toBe("image/png");
    });

    it("reads an octet-stream PDF by its extension", () => {
        expect(resolveType({ blob: new Blob([]), filename: "Druckdaten.PDF", contentType: "application/octet-stream" }))
            .toBe("application/pdf");
    });

    it("leaves an unknown extension a generic file", () => {
        expect(resolveType({ blob: new Blob([]), filename: "offer.docx" })).toBe("application/octet-stream");
    });
});

describe("drawableKind", () => {
    it.each([
        ["image/png", "image"],
        ["image/jpg", "image"],
        ["image/pjpeg", "image"],
        ["image/svg+xml", "image"],
        ["application/pdf", "pdf"],
        ["text/html", "text"],
        ["text/csv; charset=utf-8", "text"],
        ["application/json", "text"],
    ])("draws %s as %s", (type, kind) => {
        expect(drawableKind(type)).toBe(kind);
    });

    it.each(["image/tiff", "image/heic", "application/zip", "application/octet-stream"])("leaves %s to the download", (type) => {
        expect(drawableKind(type)).toBeUndefined();
    });

    it("asks the browser whether it plays a video", () => {
        vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockImplementation((type) => (type === "video/mp4" ? "maybe" : ""));
        expect(drawableKind("video/mp4")).toBe("video");
        expect(drawableKind("video/x-msvideo")).toBeUndefined();
    });
});

describe("decodeText", () => {
    const umlauts = new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65]); // "Grüße" in Windows-1252

    it("decodes UTF-8 bytes as UTF-8", () => {
        expect(decodeText(new TextEncoder().encode("Grüße"), "text/plain")).toBe("Grüße");
    });

    it("falls back to Windows-1252 for bytes that are not UTF-8", () => {
        expect(decodeText(umlauts, "text/plain")).toBe("Grüße");
    });

    it("follows a declared charset, and guesses past an unknown one", () => {
        expect(decodeText(umlauts, "text/plain; charset=\"iso-8859-1\"")).toBe("Grüße");
        expect(decodeText(new TextEncoder().encode("Grüße"), "text/plain; charset=x-unknown")).toBe("Grüße");
    });

    it("keeps UTF-8 for the beginning of a file cut inside a character", () => {
        const cut = new TextEncoder().encode("Grüße").subarray(0, 3); // "Gr" and half of "ü"
        expect(decodeText(cut, "text/plain", true)).toBe("Gr");
    });
});

describe("useOpenFile", () => {
    it("shows an html file as its source in plain text, and no blob of it can render", async () => {
        const original = new Blob(["<script>alert(1)</script>"], { type: "text/html" });
        renderOpener(original, "invoice.html");

        fireEvent.click(screen.getByText("open"));

        const shown = await screen.findByText("<script>alert(1)</script>");
        expect(shown.tagName).toBe("PRE");
        expect(document.querySelector("iframe")).toBeNull();
        expect(createdTypes()).toEqual(["application/octet-stream"]);
    });

    it("draws an svg from a data: URL, never from a blob: URL of herp's origin", async () => {
        renderOpener(new Blob(["<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"], { type: "image/svg+xml" }), "logo.svg");

        fireEvent.click(screen.getByText("open"));

        const picture = await screen.findByAltText("logo.svg");
        expect(picture.getAttribute("src")).toMatch(/^data:image\/svg\+xml;base64,/);
        expect(createdTypes()).toEqual(["application/octet-stream"]);
    });

    it("opens an octet-stream PDF in the PDF element", async () => {
        renderOpener(new Blob(["%PDF-1.7"], { type: "application/octet-stream" }), "Druckdaten.pdf");

        fireEvent.click(screen.getByText("open"));

        await waitFor(() => expect(document.querySelector("object[type='application/pdf']")).not.toBeNull());
        const shown = created.get(document.querySelector("object")?.getAttribute("data") ?? "");
        expect(shown?.type).toBe("application/pdf");
    });

    it("downloads a type the browser cannot draw, without a modal", async () => {
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
        renderOpener(new Blob(["PK"], { type: "application/zip" }), "files.zip");

        fireEvent.click(screen.getByText("open"));
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

        expect(click).toHaveBeenCalledTimes(1);
        expect(createdTypes()).toEqual(["application/octet-stream"]);
        expect(screen.queryByText("files.zip")).toBeNull();
    });
});
