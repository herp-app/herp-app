import HerpApp from "herp-app";
import { connectMcpTools, MCP_APP_NAME } from "./mcp/mcpClient.js";
import { NODE_BUDGET_MS, registerAiPromptNode } from "./nodes/aiPromptNode.js";
import { languageModel } from "./providers/languageModel.js";
import { loadProvider } from "./providers/providerProfile.js";
import { generateStructured } from "./structured/generateStructured.js";

/**
 * @file Entry of the AI app: wires the AI Prompt node to the provider records in herp (with the
 * app's own key), to the model calls and to the MCP Server app's tools (as the job's user), and
 * starts the app.
 */

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp();

// Nodes must exist before the first request: fastify freezes routing once it serves.
registerAiPromptNode(app, {
    loadProvider: (hid) => loadProvider(app.connector.content, hid),
    languageModel,
    generate: generateStructured,
    connectTools: (userToken, taskHids) => connectMcpTools(app.connector.asUser(userToken).appApi(MCP_APP_NAME), taskHids),
    budgetSignal: () => AbortSignal.timeout(NODE_BUDGET_MS),
});

try {
    await app.app.start();
} catch (error) {
    console.error("ai app failed to start", error instanceof Error ? error.message : String(error));
    process.exit(1);
}
