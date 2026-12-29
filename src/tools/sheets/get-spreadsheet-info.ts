import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ISheetChart, ISheetTab} from "../../types/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getColumnLetter, getSheetTabs} from "../../utils/sheets";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const getSpreadsheetInfo = async (spreadsheetId: string, auth: Auth.OAuth2Client): Promise<string[]> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);
    const tabs: ISheetTab[] = await getSheetTabs(sheets, spreadsheetId);

    return tabs.map(({title, sheetId, rowCount, columnCount, isHidden, charts}: ISheetTab, i: number) => {
        // a tab that holds only a chart has no cells
        const size: string = columnCount > 0 ? `${rowCount} rows, ${columnCount} columns (A to ${getColumnLetter(columnCount - 1)})` : 'no cells';
        const chartLines: string = charts.map((chart: ISheetChart) => `\n📊 ${chart.title || '(no title)'}${chart.cell ? ` at ${chart.cell}` : ''} → \`${chart.chartId}\``).join('');
        return `${i + 1}. 📄 ${title} → \`${sheetId}\`\n${size}${isHidden ? ', hidden' : ''}${chartLines}`;
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getSpreadsheetInfo,
        {
            description: 'Lists the tabs of a Google Spreadsheet with the name, ID, size and charts of each, without reading any cells. The size also counts empty rows and columns. Use this first to find the right tab of a big spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({spreadsheetId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const tabs: string[] = await getSpreadsheetInfo(spreadsheetId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Found ${tabs.length} tab(s) ✅\n\n${tabs.join('\n\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get spreadsheet info: ${error}`), tools.getSpreadsheetInfo);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get spreadsheet info ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
