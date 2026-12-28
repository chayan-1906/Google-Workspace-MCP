import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteDriveFile = async (fileId: string, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    await drive.files.update({
        fileId: fileId,
        requestBody: {trashed: true},
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteDriveFile,
        {
            description: 'Moves a file to the trash of Google Drive. It can be restored from the trash for 30 days',
            inputSchema: {
                fileId: z.string().describe('The ID of the file to delete'),
            },
            annotations: {destructiveHint: true},
        },
        async ({fileId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await deleteDriveFile(fileId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `File \`${fileId}\` moved to the trash ✅\n\nIt can be restored for 30 days`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete file: ${error}`), tools.deleteDriveFile);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete file ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
