import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const createDoc = async (docName: string, auth: Auth.OAuth2Client, parentFolderId?: string, content?: string) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    const fileMetadata: any = {
        name: docName,
        mimeType: 'application/vnd.google-apps.document',
    }

    if (parentFolderId) {
        fileMetadata.parents = [parentFolderId];
    }

    const createdDoc = await drive.files.create({
        requestBody: fileMetadata,
        // Google changes the Markdown into a Doc with real headings, lists and tables
        media: content ? {mimeType: 'text/markdown', body: content} : undefined,
        fields: 'id, webViewLink',
    });

    return {
        docId: createdDoc.data.id!,
        url: createdDoc.data.webViewLink!,
    }
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.createDoc,
        {
            description: 'Creates a new Google Doc in the specified Drive folder, empty or with content',
            inputSchema: {
                docName: z.string().describe('The title of the new Google Doc'),
                parentFolderId: z.string().optional().describe('Optional parent folder ID to place the doc inside'),
                content: z.string().optional().describe('Optional content of the Doc, written in Markdown: headings, bold, italic, links, lists, tables and code. Leave an empty line between paragraphs, because a single line break joins the lines'),
            },
            annotations: {destructiveHint: false},
        },
        async ({docName, parentFolderId, content}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {docId, url} = await createDoc(docName, oauth2Client, parentFolderId, content);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${docName}* created successfully! ✅\n\n🔗 [Open Doc](${url})\n🆔 \`${docId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to create doc: ${error}`), tools.createDoc);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to create doc ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
