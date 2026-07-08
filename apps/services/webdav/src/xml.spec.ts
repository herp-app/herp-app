import {
    encodeHref,
    extractLockOwner,
    extractPropertyNames,
    lockResponseXml,
    multistatusXml,
    proppatchForbiddenXml,
    responseXml,
    xmlEscape,
} from "./xml.js";
import type { IWebdavEntry } from "./types.js";

describe("xmlEscape", () => {
    it("escapes the xml special characters", () => {
        expect(xmlEscape('a&b<c>d"e')).toBe("a&amp;b&lt;c&gt;d&quot;e");
    });
});

describe("encodeHref", () => {
    it("encodes segments but keeps slashes", () => {
        expect(encodeHref("Production/Order #9001 [a3f9c2]/Druckdateien")).toBe(
            "Production/Order%20%239001%20%5Ba3f9c2%5D/Druckdateien",
        );
    });
});

describe("responseXml", () => {
    const file: IWebdavEntry = {
        name: "angebot.pdf",
        collection: false,
        size: 1234,
        mimeType: "application/pdf",
        etag: "abc123",
        mtime: "2026-07-07T10:00:00.000Z",
        ctime: "2026-07-01T09:00:00.000Z",
    };

    it("renders a complete file propstat", () => {
        const xml = responseXml("/dav/a/angebot.pdf", file);
        expect(xml).toContain("<D:href>/dav/a/angebot.pdf</D:href>");
        expect(xml).toContain("<D:displayname>angebot.pdf</D:displayname>");
        expect(xml).toContain("<D:resourcetype/>");
        expect(xml).toContain("<D:getcontentlength>1234</D:getcontentlength>");
        expect(xml).toContain("<D:getcontenttype>application/pdf</D:getcontenttype>");
        expect(xml).toContain('<D:getetag>"abc123"</D:getetag>');
        expect(xml).toContain("<D:getlastmodified>Tue, 07 Jul 2026 10:00:00 GMT</D:getlastmodified>");
        expect(xml).toContain("<D:status>HTTP/1.1 200 OK</D:status>");
    });

    it("renders collections with the collection resourcetype", () => {
        const xml = responseXml("/dav/a/", { name: "a", collection: true });
        expect(xml).toContain("<D:resourcetype><D:collection/></D:resourcetype>");
        expect(xml).not.toContain("getcontentlength");
    });

    it("wraps into a namespaced multistatus", () => {
        const xml = multistatusXml([responseXml("/dav/", { name: "", collection: true })]);
        expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">')).toBe(true);
        expect(xml.endsWith("</D:multistatus>")).toBe(true);
    });
});

describe("proppatchForbiddenXml", () => {
    it("refuses every requested property", () => {
        const xml = proppatchForbiddenXml("/dav/a.pdf", ["Z:Author", "D:getlastmodified"]);
        expect(xml).toContain("<Z:Author/>");
        expect(xml).toContain("<D:getlastmodified/>");
        expect(xml).toContain("<D:status>HTTP/1.1 403 Forbidden</D:status>");
    });
});

describe("lock xml", () => {
    it("renders the lockdiscovery with token and timeout", () => {
        const xml = lockResponseXml("opaquelocktoken:x-1", "<D:href>me</D:href>", 600, "/dav/a.pdf");
        expect(xml).toContain("<D:locktoken><D:href>opaquelocktoken:x-1</D:href></D:locktoken>");
        expect(xml).toContain("<D:timeout>Second-600</D:timeout>");
        expect(xml).toContain("<D:lockscope><D:exclusive/></D:lockscope>");
    });
});

describe("body parsing helpers", () => {
    it("extracts requested property names of a proppatch body", () => {
        const body =
            '<?xml version="1.0"?><D:propertyupdate xmlns:D="DAV:" xmlns:Z="urn:x"><D:set><D:prop><Z:Author>Me</Z:Author><Z:Flag/></D:prop></D:set></D:propertyupdate>';
        expect(extractPropertyNames(body)).toEqual(expect.arrayContaining(["Z:Author", "Z:Flag"]));
    });

    it("extracts the lock owner", () => {
        const body =
            '<?xml version="1.0"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype><D:owner><D:href>mailto:me@example.com</D:href></D:owner></D:lockinfo>';
        expect(extractLockOwner(body)).toBe("<D:href>mailto:me@example.com</D:href>");
    });

    it("tolerates missing owner", () => {
        expect(extractLockOwner("<D:lockinfo/>")).toBeUndefined();
    });
});
