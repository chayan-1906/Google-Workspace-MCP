import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {IDocTab} from "../../types/docs";
import {getDocTabs} from "../../utils/docs";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteDocTab = async (documentId: string, tabId: string, auth: Auth.OAuth2Client): Promise<IDocTab[]> => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const tabsBefore: IDocTab[] = await getDocTabs(docs, documentId);
    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: [
                {
                    deleteTab: {tabId},
                },
            ],
        },
    });
    const tabsAfter: IDocTab[] = await getDocTabs(docs, documentId);

    // the tabs inside the deleted tab are gone too, so compare instead of trusting only the given tabId
    return tabsBefore.filter((before: IDocTab) => !tabsAfter.some((after: IDocTab) => after.tabId === before.tabId));
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteDocTab,
        {
            description: 'Deletes a tab of a Google Docs document with all its content. The tabs inside it are deleted too',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                tabId: z.string().describe('The ID of the tab to delete, from get-doc-content'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const deletedTabs: IDocTab[] = await deleteDocTab(documentId, tabId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Deleted ${deletedTabs.length} tab(s) successfully! ✅\n\n${deletedTabs.map((tab: IDocTab) => `🗑️ ${tab.title} → \`${tab.tabId}\``).join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete tab: ${error}`), tools.deleteDocTab);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete tab ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
