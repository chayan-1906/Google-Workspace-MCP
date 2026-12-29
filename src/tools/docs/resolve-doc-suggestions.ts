import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const resolveDocSuggestions = async (documentId: string, suggestionIds: string[], action: 'accept' | 'reject', auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: suggestionIds.map((suggestionId: string) => action === 'accept'
                ? {acceptSuggestion: {suggestionId}}
                : {rejectSuggestion: {suggestionId}}),
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.resolveDocSuggestions,
        {
            description: 'Accepts or rejects suggested changes in a Google Docs document. If one ID is wrong, none of them are accepted or rejected',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                suggestionIds: z.array(z.string()).min(1).describe(`The IDs of the suggestions, from ${tools.getDocContent}`),
                action: z.enum(['accept', 'reject']).describe('accept makes the change real, reject removes the suggestion and keeps the old text'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, suggestionIds, action}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await resolveDocSuggestions(documentId, suggestionIds, action, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `${suggestionIds.length} suggestion(s) ${action === 'accept' ? 'accepted' : 'rejected'} successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to ${action} suggestions: ${error}`), tools.resolveDocSuggestions);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to ${action} suggestions ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
