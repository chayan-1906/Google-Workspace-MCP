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

const insertPageBreak = async (documentId: string, index: number | undefined, tabId: string | undefined, suggest: boolean, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: [
                {
                    insertPageBreak: index === undefined ? {endOfSegmentLocation: {tabId}} : {location: {index, tabId}},
                },
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.insertPageBreak,
        {
            description: 'Inserts a page break in a Google Docs document, so the text after it starts on a new page',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                index: z.number().min(1).optional().describe(`The position of the text that has to start on the new page, from ${tools.findTextIndices} or ${tools.getParagraphRanges}. It can't be inside a table. Leave it out to add the page break at the end`),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: false},
        },
        async ({documentId, index, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await insertPageBreak(documentId, index, tabId, suggest, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Page break inserted ${index === undefined ? 'at the end' : `at position ${index}`}${suggest ? ' as a suggestion' : ' successfully'}! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to insert page break: ${error}`), tools.insertPageBreak);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to insert page break ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
