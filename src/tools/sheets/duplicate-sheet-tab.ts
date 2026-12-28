import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const duplicateSheetTab = async (spreadsheetId: string, sourceSheetId: number, newSheetName: string, auth: Auth.OAuth2Client): Promise<number> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const {data} = await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: [
                {
                    duplicateSheet: {
                        sourceSheetId,
                        newSheetName,
                    },
                },
            ],
        },
    });

    return data.replies![0].duplicateSheet!.properties!.sheetId!;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.duplicateSheetTab,
        {
            description: 'Duplicates a sheet and assigns a new name in given Google Spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                sourceSheetId: z.number().describe('ID of the sheet to duplicate'),
                newSheetName: z.string().describe('Name for the new duplicated sheet'),
            },
            annotations: {destructiveHint: false},
        },
        async ({spreadsheetId, sourceSheetId, newSheetName}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const sheetId: number = await duplicateSheetTab(spreadsheetId, sourceSheetId, newSheetName, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet tab duplicated successfully! ✅\n\n📄 ${newSheetName} → \`${sheetId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to duplicate sheet: ${error}`), tools.duplicateSheetTab);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to duplicate sheet tab ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
