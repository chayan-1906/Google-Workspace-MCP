import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {ITextMatch} from "../../types/docs";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {findTextInContent, getDocTab} from "../../utils/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const findTextIndices = async (documentId: string, searchText: string, caseSensitive: boolean, tabId: string | undefined, auth: Auth.OAuth2Client): Promise<ITextMatch[]> => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const {content} = await getDocTab(docs, documentId, tabId);

    return findTextInContent(content, searchText, caseSensitive);
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.findTextIndices,
        {
            description: 'Finds all indices of a character or word in a Google Docs document, similar to Google Docs Find tool',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                searchText: z.string().describe('Text to search for'),
                caseSensitive: z.boolean().optional().default(false).describe('Whether search should be case sensitive'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({documentId, searchText, caseSensitive = false, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const matches = await findTextIndices(documentId, searchText, caseSensitive, tabId, oauth2Client);

                if (matches.length === 0) {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: `Search completed ✅\n\nFound 0 matches for "${searchText}"`,
                            },
                        ],
                    };
                }

                const matchList = matches
                    .map((match, i) => `${i + 1}. Index ${match.startIndex}-${match.endIndex}: "${match.text}"`)
                    .join('\n');

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Search completed ✅\n\nFound ${matches.length} match${matches.length !== 1 ? 'es' : ''} for "${searchText}":\n\n${matchList}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to find text indices: ${error}`), tools.findTextIndices);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to find text indices ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
