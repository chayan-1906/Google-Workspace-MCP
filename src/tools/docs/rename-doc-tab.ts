import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const renameDocTab = async (documentId: string, tabId: string, newTitle: string, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: [
                {
                    updateDocumentTabProperties: {
                        tabProperties: {tabId, title: newTitle},
                        fields: 'title',
                    },
                },
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.renameDocTab,
        {
            description: 'Renames a tab of a Google Docs document',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                tabId: z.string().describe('The ID of the tab, from get-doc-content'),
                newTitle: z.string().min(1).describe('The new name of the tab'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, tabId, newTitle}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await renameDocTab(documentId, tabId, newTitle, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Tab renamed successfully! ✅\n\n📑 ${newTitle} → \`${tabId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to rename tab: ${error}`), tools.renameDocTab);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to rename tab ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
