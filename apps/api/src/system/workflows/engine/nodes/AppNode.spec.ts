import { appErrorReason } from "./AppNode.js";

/** The app's reason is what an author can act on — it has to survive into the job error. */
describe("appErrorReason", () => {

    it("reads fastify's error body", () => {
        expect(appErrorReason({ statusCode: 500, error: "Internal Server Error", message: "Gotenberg at http://gotenberg:3000 is not reachable" }))
            .toBe("Gotenberg at http://gotenberg:3000 is not reachable");
    });

    it("falls back to an { error } body and to plain text", () => {
        expect(appErrorReason({ error: "Unknown file" })).toBe("Unknown file");
        expect(appErrorReason("template has no blocks\n")).toBe("template has no blocks");
    });

    it("says nothing for an unreadable body", () => {
        expect(appErrorReason(undefined)).toBeUndefined();
        expect(appErrorReason({ message: 42 })).toBeUndefined();
        expect(appErrorReason("   ")).toBeUndefined();
    });

    it("keeps a job error to one readable line", () => {
        const reason = appErrorReason({ message: "x".repeat(500) });

        expect(reason).toHaveLength(301);
        expect(reason?.endsWith("…")).toBe(true);
    });
});
