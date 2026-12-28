import {z} from "zod";
import type {Auth, sheets_v4} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ISheetTab} from "../../types/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getSheetTabs, parseRequest} from "../../utils/sheets";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const REPLY_KEYS = ['title', 'sheetId', 'chartId', 'protectedRangeId', 'namedRangeId', 'bandedRangeId', 'filterViewId', 'slicerId', 'tableId', 'occurrencesChanged', 'duplicatesRemovedCount'];

// Google sends back everything it knows about a new item, such as all settings of a chart, but only the IDs and counts are useful here
const getReplyText = (reply: Record<string, any>): string => {
    const details: Record<string, any> = Object.values(reply)[0] ?? {};
    const newItem: Record<string, any> | undefined = Object.values(details).find((value: any) => value && typeof value === 'object');
    const values: Record<string, any> = {...details, ...newItem};
    return REPLY_KEYS.filter((key: string) => values[key] !== undefined).map((key: string) => `${key} \`${values[key]}\``).join(', ');
}

const batchUpdateSheet = async (spreadsheetId: string, requests: Record<string, any>[], auth: Auth.OAuth2Client): Promise<string[]> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);
    const tabs: ISheetTab[] = await getSheetTabs(sheets, spreadsheetId);

    const {data} = await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {requests: requests.map((request: Record<string, any>) => parseRequest(request, tabs))},
    });

    return requests.map((request: Record<string, any>, i: number) => {
        const reply: sheets_v4.Schema$Response = data.replies?.[i] ?? {};
        const replyText: string = getReplyText(reply);
        return `${i + 1}. ${Object.keys(request)[0]}${replyText ? ` → ${replyText}` : ''}`;
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.batchUpdateSheet,
        {
            description: `Makes several changes in a Google Spreadsheet in one call, written as Google Sheets API batchUpdate requests. If one request is wrong, none of the changes are made. Use the other sheet tools when they can do the job, and this one for many changes at once, or for what they can't do: dropdown lists (setDataValidation), findReplace, clearBasicFilter, updateChartSpec, deleteEmbeddedObject, copyPaste, hiding rows or columns (updateDimensionProperties), autoResizeDimensions, insertDimension, etc.
Write every range as text: "Sheet1!A1:B5", whole columns "Sheet1!B:D", whole rows "Sheet1!4:10", one cell "Sheet1!B4". Write a sheetId as the name of the tab or as its number. A tab or cells that are only added in the same call have to be written with Google's numbers instead.`,
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                requests: z.array(z.record(z.string(), z.any())).min(1).describe('The batchUpdate requests, made in this order. Example: [{"insertDimension": {"range": "Sheet1!4:5", "inheritFromBefore": true}}, {"setDataValidation": {"range": "Sheet1!C2:C50", "rule": {"condition": {"type": "ONE_OF_LIST", "values": [{"userEnteredValue": "Yes"}, {"userEnteredValue": "No"}]}, "showCustomUi": true, "strict": true}}}, {"updateDimensionProperties": {"range": "Sheet1!H:H", "properties": {"hiddenByUser": true}, "fields": "hiddenByUser"}}]'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, requests}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await batchUpdateSheet(spreadsheetId, requests, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Made ${results.length} change(s) successfully! ✅\n\n${results.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to update sheet: ${error}`), tools.batchUpdateSheet);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to update sheet ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
