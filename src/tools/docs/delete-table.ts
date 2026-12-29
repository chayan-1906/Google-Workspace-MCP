import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getWriteControl, SUGGEST_DESCRIPTION} from "../../utils/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteTable = async (documentId: string, tableStartIndex: number, tableEndIndex: number, tabId: string | undefined, suggest: boolean, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const range: any = {
        startIndex: tableStartIndex,
        endIndex: tableEndIndex,
    };

    if (tabId) {
        range.tabId = tabId;
    }

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: [
                {
                    deleteContentRange: {
                        range: range,
                    },
                },
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteTable,
        {
            description: 'Deletes a table from a Google Docs document by specifying its start and end index',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Doc'),
                tableStartIndex: z.number().describe('The start position of the table, from get-doc-content'),
                tableEndIndex: z.number().describe('The end position of the table, from get-doc-content'),
                tabId: z.string().optional().describe('Tab ID if document has multiple tabs'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, tableStartIndex, tableEndIndex, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await deleteTable(documentId, tableStartIndex, tableEndIndex, tabId, suggest, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Table deleted${suggest ? ' as a suggestion' : ' successfully'}! ✅\n\n📄 Document: \`${documentId}\`\n📍 Removed Range: ${tableStartIndex}-${tableEndIndex}${tabId ? `\n📑 Tab: ${tabId}` : ''}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete table: ${error}`), tools.deleteTable);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete table ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
