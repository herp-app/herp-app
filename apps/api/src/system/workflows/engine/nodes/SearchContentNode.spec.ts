import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import { jest } from "@jest/globals";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { SearchContentNode } from "./SearchContentNode.js";

describe("SearchContentNode", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function executeArgs(overrides: {
        config?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
    } = {}): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "search1", nodeType: "workflow/data/search" };
        return {
            workflow: { name: "searchspec" } as unknown as Workflow,
            node,
            config: overrides.config ?? {},
            inputs: overrides.inputs ?? {},
            context: {} as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    it("routes through ContentResolver.search and publishes hits, hids and total", async () => {
        const searchSpy = jest.spyOn(ContentResolver.getInstance(), "search").mockResolvedValue({
            hits: [
                { _hid: "Content__masterdata__customers.1", _type: "Content__masterdata__customers" },
                { _hid: "Content__masterdata__customers.2", _type: "Content__masterdata__customers" },
            ],
            total: 7,
            page: 1,
        });

        const outcome = await new SearchContentNode().execute(executeArgs({
            config: {
                types: [
                    { bundle: "masterdata", entity: "customers" },
                    { bundle: "", entity: "broken" },     // incomplete row drops
                    { bundle: "{{expr}}", entity: "x" },  // expression row drops
                ],
                limit: 2,
            },
            inputs: { query: "ACME" },
        }));

        expect(searchSpy).toHaveBeenCalledWith({
            user: expect.anything(),
            q: "ACME",
            types: ["masterdata/customers"],
            limit: 2,
            page: 1,
        });
        expect(outcome.outputs).toEqual({
            hits: [
                { _hid: "Content__masterdata__customers.1", _type: "Content__masterdata__customers" },
                { _hid: "Content__masterdata__customers.2", _type: "Content__masterdata__customers" },
            ],
            hids: ["Content__masterdata__customers.1", "Content__masterdata__customers.2"],
            total: 7,
        });
    });

    it("defaults: all search-enabled types, limit 5, capped at 50", async () => {
        const searchSpy = jest.spyOn(ContentResolver.getInstance(), "search").mockResolvedValue({
            hits: [], total: 0, page: 1,
        });

        await new SearchContentNode().execute(executeArgs({ inputs: { query: "x" } }));
        expect(searchSpy).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 5 }));
        expect(searchSpy).toHaveBeenLastCalledWith(expect.not.objectContaining({ types: expect.anything() }));

        await new SearchContentNode().execute(executeArgs({ config: { limit: 500 }, inputs: { query: "x" } }));
        expect(searchSpy).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 50 }));
    });

    it("rejects a missing query", async () => {
        const searchSpy = jest.spyOn(ContentResolver.getInstance(), "search").mockResolvedValue({
            hits: [], total: 0, page: 1,
        });
        await expect(new SearchContentNode().execute(executeArgs({})))
            .rejects.toThrow(/requires a string `query`/);
        expect(searchSpy).not.toHaveBeenCalled();
    });
});
