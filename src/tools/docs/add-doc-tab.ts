import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const addDocTab = async (documentId: string, title: string, parentTabId: string | undefined, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const {data} = await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: [
                {
                    addDocumentTab: {
                        tabProperties: {title, parentTabId},
                    },
                },
            ],
        },
    });

    return data.replies?.[0]?.addDocumentTab?.tabProperties?.tabId;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.addDocTab,
        {
            description: 'Creates a new, empty tab in a Google Docs document, and returns the ID of the tab',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                title: z.string().min(1).describe('The name of the new tab'),
                parentTabId: z.string().optional().describe('The ID of an existing tab, from get-doc-content, to create the new tab inside it. Leave it out for a normal tab'),
            },
            annotations: {destructiveHint: false},
        },
        async ({documentId, title, parentTabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const tabId = await addDocTab(documentId, title, parentTabId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Tab created successfully! ✅\n\n📑 ${title} → \`${tabId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to create tab: ${error}`), tools.addDocTab);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to create tab ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
