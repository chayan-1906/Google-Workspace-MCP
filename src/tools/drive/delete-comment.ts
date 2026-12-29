import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteComment = async (fileId: string, commentId: string, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    await drive.comments.delete({fileId, commentId});
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteComment,
        {
            description: `Deletes a comment and its replies from a Google Doc, Sheet or other Drive file for good. To only mark it as done, use ${tools.replyToComment} with the action resolve`,
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
                commentId: z.string().describe(`The ID of the comment, from ${tools.listComments}`),
            },
            annotations: {destructiveHint: true},
        },
        async ({fileId, commentId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await deleteComment(fileId, commentId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Comment \`${commentId}\` deleted successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete comment: ${error}`), tools.deleteComment);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete comment ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
