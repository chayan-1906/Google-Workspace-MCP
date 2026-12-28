import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteDoc = async (documentId: string, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    await drive.files.delete({
        fileId: documentId,
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteDoc,
        {
            description: 'Permanently deletes a Google Docs document. It does not go to the trash and can not be restored',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Doc to be deleted from Google Drive'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await deleteDoc(documentId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${documentId}* deleted successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete doc: ${error}`), tools.deleteDoc);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete doc ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
