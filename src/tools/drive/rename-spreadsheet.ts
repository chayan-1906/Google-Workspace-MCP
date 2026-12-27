import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const renameSpreadsheet = async (spreadsheetId: string, sheetName: string, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    const renamedSpreadsheet = await drive.files.update({
        fileId: spreadsheetId,
        requestBody: {
            name: sheetName,
        },
        fields: 'id, name',
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.renameSpreadsheet,
        {
            description: 'Renames an existing Google Spreadsheet by the spreadsheet ID',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the spreadsheet file to rename'),
                sheetName: z.string().describe('The title of the new spreadsheet'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, sheetName}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await renameSpreadsheet(spreadsheetId, sheetName, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Spreadsheet *${spreadsheetId}* renamed to *${sheetName}* successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to rename spreadsheet: ${error}`), tools.renameSpreadsheet);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to rename spreadsheet ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
