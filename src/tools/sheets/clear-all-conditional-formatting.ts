import {z} from "zod";
import type {Auth, sheets_v4} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const clearAllConditionalFormatting = async (spreadsheetId: string, sheetId: number, auth: Auth.OAuth2Client): Promise<number> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const {data} = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets(properties.sheetId,conditionalFormats)',
    });
    const tab = data.sheets?.find((sheet: sheets_v4.Schema$Sheet) => sheet.properties?.sheetId === sheetId);
    if (!tab) {
        throw new Error(`Sheet tab ${sheetId} not found`);
    }

    const rules: sheets_v4.Schema$ConditionalFormatRule[] = tab.conditionalFormats ?? [];
    if (rules.length > 0) {
        await sheets.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
                // after each delete the next rule moves to index 0
                requests: rules.map(() => ({deleteConditionalFormatRule: {index: 0, sheetId}})),
            },
        });
    }

    return rules.length;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.clearAllConditionalFormatting,
        {
            description: 'Clears all conditional formatting rules in a sheet tab in Google Spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                sheetId: z.number().describe('Numeric ID of the sheet tab'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, sheetId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const ruleCount: number = await clearAllConditionalFormatting(spreadsheetId, sheetId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet *${spreadsheetId}* conditional formatting cleared successfully! ✅\n\nRules removed: ${ruleCount}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to clear conditional formatting: ${error}`), tools.clearAllConditionalFormatting);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to clear conditional formatting ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
