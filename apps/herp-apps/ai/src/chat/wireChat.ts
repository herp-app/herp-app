import type { FastifyInstance } from "fastify";
import type { IMcpApi } from "../mcp/mcpClient.js";
import { connectMcpTools, MCP_APP_NAME } from "../mcp/mcpClient.js";
import type { IAssistantProviderSource } from "../providers/assistantProvider.js";
import { loadAssistantProvider } from "../providers/assistantProvider.js";
import { languageModel } from "../providers/languageModel.js";
import { registerChatRoutes } from "./chatRoutes.js";
import type { ITaskHidSource } from "./chatTools.js";
import { connectChatTools, newestTokenApi } from "./chatTools.js";
import type { ITurnServices } from "./runTurn.js";
import { runTurn, streamChat } from "./runTurn.js";
import type { ITurn, ITurnStore } from "./turnStore.js";

/**
 * @file Connects the turn engine to the app, apart from the app's start so a spec can hold it to its
 * rules. The turn routes go on the core-facing listener, behind the core's proxy. A turn reads no
 * record: it lists its tools, calls them and reads the user's label as the user, each time with the
 * newest token the turn holds. Only the assistant's provider with its access key is read with the
 * app's own connector. The turn's signal reaches every call of its setup (the provider and its key,
 * the tool listing, the MCP connection and the label), so a stopped turn ends what is still in
 * flight.
 */

/** What a connector acting as the user gives the chat. */
export interface IUserConnector {
    content: ITaskHidSource & { getLabel(hid: string, options?: { signal?: AbortSignal }): Promise<string> };
    appApi(appName: string): IMcpApi;
}

/** The slices of the app the chat needs (mockable in specs). */
export interface IChatApp {
    connector: {
        /** The app's own content api. */
        content: IAssistantProviderSource;
        asUser(userToken: string): IUserConnector;
    };
    routes(register: (instance: FastifyInstance) => void): void;
}

/** What one turn works with. */
export function turnServices(app: IChatApp, turn: ITurn): ITurnServices {
    const asUser = (): IUserConnector => {
        const token = turn.tokens.newest();
        if (!token) throw new Error("The user token ran out.");
        return app.connector.asUser(token);
    };
    return {
        provider: (signal) => loadAssistantProvider(app.connector.content, signal),
        languageModel,
        connectTools: (signal) => connectChatTools(
            { listRaw: (bundle, entity, params, options) => asUser().content.listRaw(bundle, entity, params, options) },
            newestTokenApi(turn.tokens, (token) => app.connector.asUser(token).appApi(MCP_APP_NAME)),
            connectMcpTools,
            signal,
        ),
        stream: streamChat,
        userLabel: async (signal) => {
            try {
                const label = await asUser().content.getLabel(turn.caller, { signal });
                // Without a label herp gives the hid back, which tells a model nothing.
                return label && label !== turn.caller ? label : undefined;
            } catch {
                return undefined;
            }
        },
        now: () => new Date(),
    };
}

/** Registers the turn routes; called before the app starts. */
export function wireChat(app: IChatApp, store: ITurnStore): void {
    app.routes((instance) => {
        registerChatRoutes(instance, {
            store,
            run: (turn) => runTurn(turn, store, turnServices(app, turn)),
            now: Date.now,
        });
    });
}
