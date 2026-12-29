import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const replyToComment = async (fileId: string, commentId: string, content: string | undefined, action: 'resolve' | 'reopen' | undefined, auth: Auth.OAuth2Client) => {
    if (!content && !action) throw new Error('Give a content, an action or both');

    const drive = GoogleApiClientFactory.createDriveClient(auth);

    await drive.replies.create({
        fileId,
        commentId,
        requestBody: {content, action},
        fields: 'id',
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.replyToComment,
        {
            description: 'Replies to a comment on a Google Doc, Sheet or other Drive file, and can also resolve or reopen it',
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
                commentId: z.string().describe(`The ID of the comment, from ${tools.listComments}`),
                content: z.string().min(1).max(2048).optional().describe('The text of the reply. Can be left out when there is an action'),
                action: z.enum(['resolve', 'reopen']).optional().describe('resolve marks the comment as done, reopen brings it back'),
            },
            annotations: {destructiveHint: false},
        },
        async ({fileId, commentId, content, action}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await replyToComment(fileId, commentId, content, action, oauth2Client);

                const results: string[] = [...(content ? ['reply added'] : []), ...(action ? [action === 'resolve' ? 'comment resolved' : 'comment reopened'] : [])];
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Done: ${results.join(' and ')} ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to reply to comment: ${error}`), tools.replyToComment);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to reply to comment ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
