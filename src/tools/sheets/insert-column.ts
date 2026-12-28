import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const insertColumn = async (spreadsheetId: string, sheetId: number, columnIndex: number, auth: Auth.OAuth2Client) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: [
                {
                    insertDimension: {
                        range: {
                            sheetId,
                            dimension: 'COLUMNS',
                            startIndex: columnIndex,
                            endIndex: columnIndex + 1,
                        },
                        // the new column looks like the column before it. the first column has none before it
                        inheritFromBefore: columnIndex > 0,
                    },
                },
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.insertColumn,
        {
            description: 'Inserts a new column in a sheet at a specific position in Google Spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                sheetId: z.number().describe('The numeric ID of the sheet tab'),
                columnIndex: z.number().describe('Zero-based column index to insert at'),
            },
            annotations: {destructiveHint: false},
        },
        async ({spreadsheetId, sheetId, columnIndex}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await insertColumn(spreadsheetId, sheetId, columnIndex, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet *${spreadsheetId}* column inserted successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to insert column: ${error}`), tools.insertColumn);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to insert column ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
