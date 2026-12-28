import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const addSheetTab = async (spreadsheetId: string, sheetName: string, auth: Auth.OAuth2Client): Promise<number> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const {data} = await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: [
                {
                    addSheet: {
                        properties: {
                            title: sheetName,
                        },
                    },
                },
            ],
        },
    });

    return data.replies![0].addSheet!.properties!.sheetId!;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.addSheetTab,
        {
            description: 'Creates a new sheet tab in Google Spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                sheetName: z.string().describe('The name of the sheet to be created'),
            },
            annotations: {destructiveHint: false},
        },
        async ({spreadsheetId, sheetName}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const sheetId: number = await addSheetTab(spreadsheetId, sheetName, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet *${spreadsheetId}* tab added successfully! ✅\n\n📄 ${sheetName} → \`${sheetId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to add sheet tab: ${error}`), tools.addSheetTab);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to add sheet ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
