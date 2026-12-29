import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {copyTabProtection} from "../../utils/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const duplicateSheetTab = async (spreadsheetId: string, sourceSheetId: number, newSheetName: string, copyProtection: boolean, auth: Auth.OAuth2Client) => {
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

    const sheetId: number = data.replies![0].duplicateSheet!.properties!.sheetId!;
    const protectionText: string = copyProtection ? await copyTabProtection(sheets, {spreadsheetId, sheetId: sourceSheetId}, {spreadsheetId, sheetId}) : '';
    return {sheetId, protectionText};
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
                copyProtection: z.boolean().optional().default(true).describe('Also give the new sheet the same protected ranges, with the same editors'),
            },
            annotations: {destructiveHint: false},
        },
        async ({spreadsheetId, sourceSheetId, newSheetName, copyProtection}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {sheetId, protectionText} = await duplicateSheetTab(spreadsheetId, sourceSheetId, newSheetName, copyProtection, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet tab duplicated successfully! ✅\n\n📄 ${newSheetName} → \`${sheetId}\`${protectionText}`,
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
