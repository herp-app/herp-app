import HerpApp from "herp-app";
import { createTurnStore } from "./chat/turnStore.js";
import { wireChat } from "./chat/wireChat.js";
import { connectMcpTools, MCP_APP_NAME } from "./mcp/mcpClient.js";
import { NODE_BUDGET_MS, registerAiPromptNode } from "./nodes/aiPromptNode.js";
import { registerAssistantPalette } from "./palette/assistantPalette.js";
import { languageModel } from "./providers/languageModel.js";
import { loadProvider } from "./providers/providerProfile.js";
import { generateStructured } from "./structured/generateStructured.js";

/**
 * @file Entry of the AI app: wires the AI Prompt node to the provider records in herp (with the
 * app's own key), to the model calls and to the MCP Server app's tools (as the job's user), puts the
 * assistant's turn routes on the core-facing listener with one store for the running turns, adds
 * the assistant's entry to the search palette and serves its panel bundle, and starts the app.
 */

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp();

// Nodes must exist before the first request: fastify freezes routing once it serves.
registerAiPromptNode(app, {
    loadProvider: (hid) => loadProvider(app.connector.content, hid),
    languageModel,
    generate: generateStructured,
    connectTools: (userToken, taskHids, signal) => connectMcpTools(app.connector.asUser(userToken).appApi(MCP_APP_NAME), taskHids, { signal }),
    budgetSignal: () => AbortSignal.timeout(NODE_BUDGET_MS),
});

// The assistant's turns: their routes are reached through the core's proxy, and the running turns
// live in this one store for as long as the process does. Nothing of a turn is stored.
wireChat(app, createTurnStore());

// "Ask the assistant" in the search palette: the entry goes with the registration, and the panel
// bundle it opens is served from build/ui/widgets.
await registerAssistantPalette(app);

try {
    await app.app.start();
} catch (error) {
    console.error("ai app failed to start", error instanceof Error ? error.message : String(error));
    process.exit(1);
}
