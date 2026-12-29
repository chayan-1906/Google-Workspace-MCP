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

const insertTextAtPosition = async (documentId: string, insertIndex: number, textToInsert: string, tabId: string | undefined, suggest: boolean, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: [
                {
                    insertText: {
                        location: {index: insertIndex, tabId},
                        text: textToInsert,
                    },
                },
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.insertTextAtPosition,
        {
            description: 'Inserts text at a specific character position in a Google Docs document. The text is inserted exactly as given, without extra spaces',
            inputSchema: {
                documentId: z.string().describe('The ID for the Google Docs document to modify'),
                insertIndex: z.number().min(1).describe('The index where the text will be inserted. The first position in a tab is 1'),
                textToInsert: z.string().describe('The text content to insert at the specified position'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: false},
        },
        async ({documentId, insertIndex, textToInsert, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await insertTextAtPosition(documentId, insertIndex, textToInsert, tabId, suggest, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${documentId}* text ${suggest ? 'suggested' : 'inserted'} successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to insert text: ${error}`), tools.insertTextAtPosition);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to insert text ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
