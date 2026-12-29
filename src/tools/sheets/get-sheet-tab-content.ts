import {z} from "zod";
import {Auth, sheets_v4} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getColumnLetter} from "../../utils/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const getSheetTabContent = async (spreadsheetId: string, showFormulas: boolean, auth: Auth.OAuth2Client, ranges?: string[]) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);
    const cellFields: string = showFormulas ? 'values(formattedValue,userEnteredValue.formulaValue)' : 'values.formattedValue';

    const response = await sheets.spreadsheets.get({
        spreadsheetId,
        includeGridData: false,
        ranges,
        fields: `sheets(properties(title,sheetId),data(startRow,startColumn,rowData.${cellFields}))`,
    });

    return response.data.sheets || [];
}

// a cell with a formula looks like 151 (=B2+C2). the formula is only there when showFormulas is on
const formatCell = (cell: sheets_v4.Schema$CellData): string => {
    const formula: string | null | undefined = cell.userEnteredValue?.formulaValue;
    return [cell.formattedValue, formula && `(${formula})`].filter(Boolean).join(' ');
}

// one block for each range, with the row numbers of the sheet. Google leaves out startRow and startColumn when they are 0
const formatBlock = (block: sheets_v4.Schema$GridData): string => {
    const lines: string[] = (block.rowData ?? []).map((row: sheets_v4.Schema$RowData, i: number) => {
        const cells: string = (row.values || []).map(formatCell).join(' | ');
        return `${(block.startRow ?? 0) + i + 1}. ${cells}`;
    });
    if (lines.length > 0 && block.startColumn) {
        lines.unshift(`(first column shown: ${getColumnLetter(block.startColumn)})`);
    }
    return lines.join('\n');
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getSheetTabContent,
        {
            description: 'Fetches values from a specific sheet range in given Google Spreadsheet',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                ranges: z.array(z.string()).optional().describe('Optional list of A1-style ranges like ["Sheet1!A1:B2", "Sheet2!A5:C9"]'),
                showFormulas: z.boolean().optional().default(false).describe('Also show the formula behind each result, like 151 (=B2+C2)'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({spreadsheetId, ranges, showFormulas}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const sheets = await getSheetTabContent(spreadsheetId, showFormulas, oauth2Client, ranges);

                if (sheets.length === 0) {
                    return {
                        content: [{
                            type: 'text',
                            text: 'No sheets found 😕',
                        }],
                    };
                }

                const tabs = sheets?.map((sheet: sheets_v4.Schema$Sheet, i: number) => {
                    const title = sheet.properties?.title || 'Untitled';
                    const id = sheet.properties?.sheetId || 0;
                    return `${i + 1}. 📄 ${title} → \`${id}\``;
                }) || [];

                const contentBlocks = sheets.map((sheet: sheets_v4.Schema$Sheet, sheetIndex: number) => {
                    const title = sheet.properties?.title || `Sheet${sheetIndex + 1}`;
                    const text: string = (sheet.data ?? []).map(formatBlock).filter(Boolean).join('\n\n');

                    return {
                        type: 'text' as const,
                        text: text
                            ? `📊 Contents from sheet ${title}, with the row numbers of the sheet:\n\n${text}`
                            : `No content found in ${title}.`,
                    };
                });

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet *${spreadsheetId}* content retrieved successfully! ✅\nTabs:\n${tabs.join('\n')}`,
                        },
                        ...contentBlocks,
                    ],
                };
            } catch (error: unknown) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                sendError(transport, new Error(`Failed to fetch sheet tab content: ${error}`), tools.getSheetTabContent);
                return {
                    content: [{
                        type: 'text',
                        text: `Failed to fetch content ❌: ${errorMessage}`,
                    }],
                };
            }
        },
    );
}
