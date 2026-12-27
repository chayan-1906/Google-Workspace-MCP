import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {PORT} from "../../config/config";
import {tools} from "../../utils/constants";
import {ISavedLogin} from "../../types/auth";
import {getSavedLogin} from "../../services/OAuth";

export const registerTool = (server: McpServer) => {
    server.registerTool(
        tools.myGoogleAccount,
        {
            description: 'Fetches the authenticated user\'s email address',
            inputSchema: {},
            annotations: {readOnlyHint: true},
        },
        async ({}) => {
            const savedLogin: ISavedLogin | null = await getSavedLogin();
            if (!savedLogin) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Please authenticate first in this link "http://localhost:${PORT}/auth". 🔑`,
                        },
                    ],
                };
            }

            try {
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Google account retrieved successfully! ✅\n\n📧 ${savedLogin.email}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to fetch my google account details: ${error}`), tools.myGoogleAccount);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to fetch myDetails ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
