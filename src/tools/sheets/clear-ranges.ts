import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const clearRanges = async (spreadsheetId: string, ranges: string[], auth: Auth.OAuth2Client) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    await sheets.spreadsheets.values.batchClear({
        spreadsheetId,
        requestBody: {
            ranges,
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.clearRanges,
        {
            description: 'Clears certain ranges from a Google Spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                ranges: z.array(z.string()).describe('List of ranges to clear, e.g., Sheet1!A1:B2'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, ranges}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await clearRanges(spreadsheetId, ranges, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet *${spreadsheetId}* ranges cleared successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to clear ranges: ${error}`), tools.clearRanges);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to clear ranges ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
