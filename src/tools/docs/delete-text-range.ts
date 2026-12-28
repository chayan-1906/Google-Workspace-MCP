import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteTextRange = async (documentId: string, ranges: { startIndex: number; endIndex: number; }[], tabId: string | undefined, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    // Sort ranges in reverse order by startIndex to maintain index validity
    const sortedRanges = ranges.slice().sort((a, b) => b.startIndex - a.startIndex);

    const requests = sortedRanges.map(({startIndex, endIndex}) => ({
        deleteContentRange: {
            range: {
                startIndex,
                endIndex,
                tabId,
            },
        },
    }));

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests,
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteTextRange,
        {
            description: 'Deletes specific content ranges in a Google Docs document using precomputed start and end indices',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                ranges: z
                    .array(
                        z.object({
                            startIndex: z.number().describe('Inclusive index where deletion starts'),
                            endIndex: z.number().describe('Exclusive index where deletion ends'),
                        })
                    )
                    .min(1)
                    .describe('One or more index ranges where content should be deleted'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, ranges, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await deleteTextRange(documentId, ranges, tabId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${documentId}* text ranges deleted successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete text range: ${error}`), tools.deleteTextRange);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete text range ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
