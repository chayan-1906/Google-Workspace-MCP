import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteSpreadsheet = async (spreadsheetId: string, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    await drive.files.update({
        fileId: spreadsheetId,
        requestBody: {trashed: true},
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteSpreadsheet,
        {
            description: 'Moves a Google Spreadsheet to the trash of Google Drive. It can be restored from the trash for 30 days',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the spreadsheet to delete'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await deleteSpreadsheet(spreadsheetId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Spreadsheet *${spreadsheetId}* moved to the trash ✅\n\nIt can be restored for 30 days`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete spreadsheet: ${error}`), tools.deleteSpreadsheet);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete spreadsheet ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
