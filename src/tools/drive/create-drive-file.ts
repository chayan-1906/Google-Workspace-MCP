import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const createDriveFile = async (name: string, content: string, auth: Auth.OAuth2Client, parentFolderId?: string) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    const {data} = await drive.files.create({
        requestBody: {name, parents: parentFolderId ? [parentFolderId] : undefined},
        // with this general type Google finds the real type by the end of the name, such as .json
        media: {mimeType: 'application/octet-stream', body: content},
        fields: 'id, mimeType, webViewLink',
    });

    return {
        fileId: data.id!,
        mimeType: data.mimeType!,
        url: data.webViewLink!,
    };
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.createDriveFile,
        {
            description: `Creates a text file (TXT, JSON, CSV, Markdown, code, etc.) with content in Google Drive. For a Google Doc use ${tools.createDoc}`,
            inputSchema: {
                name: z.string().describe('The name of the file with its extension, for example notes.txt or data.json'),
                content: z.string().describe('The text to save in the file'),
                parentFolderId: z.string().optional().describe('Optional parent folder ID to create the file inside'),
            },
            annotations: {destructiveHint: false},
        },
        async ({name, content, parentFolderId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {fileId, mimeType, url} = await createDriveFile(name, content, oauth2Client, parentFolderId);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `File *${name}* (${mimeType}) created successfully! ✅\n\n🔗 [Open File](${url})\n🆔 \`${fileId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to create file: ${error}`), tools.createDriveFile);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to create file ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
