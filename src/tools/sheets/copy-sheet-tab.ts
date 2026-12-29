import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ISheetTab} from "../../types/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {copyTabProtection, getSheetTabs} from "../../utils/sheets";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const copySheetTab = async (spreadsheetId: string, sourceSheetId: number, destinationSpreadsheetId: string, newSheetName: string | undefined, copyProtection: boolean, auth: Auth.OAuth2Client) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    // Google only checks the name after the copy is made, so without this a copy with the wrong name would stay behind
    if (newSheetName) {
        const tabs: ISheetTab[] = await getSheetTabs(sheets, destinationSpreadsheetId);
        if (tabs.some((tab: ISheetTab) => tab.title.toLowerCase() === newSheetName.toLowerCase())) {
            throw new Error(`The other spreadsheet already has a tab with the name "${newSheetName}"`);
        }
    }

    const {data} = await sheets.spreadsheets.sheets.copyTo({
        spreadsheetId,
        sheetId: sourceSheetId,
        requestBody: {destinationSpreadsheetId},
    });

    // Google names the copy itself, like "Copy of Marks"
    if (newSheetName) {
        await sheets.spreadsheets.batchUpdate({
            spreadsheetId: destinationSpreadsheetId,
            requestBody: {
                requests: [
                    {
                        updateSheetProperties: {
                            properties: {sheetId: data.sheetId, title: newSheetName},
                            fields: 'title',
                        },
                    },
                ],
            },
        });
    }

    const sheetId: number = data.sheetId!;
    const protectionText: string = copyProtection
        ? await copyTabProtection(sheets, {spreadsheetId, sheetId: sourceSheetId}, {spreadsheetId: destinationSpreadsheetId, sheetId})
        : '';

    return {
        sheetId,
        title: newSheetName || data.title!,
        protectionText,
    };
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.copySheetTab,
        {
            description: `Copies a sheet tab to another Google Spreadsheet. Formulas that read another tab show #REF! in the copy when the other spreadsheet has no tab with that name. To copy a tab inside the same spreadsheet use ${tools.duplicateSheetTab}`,
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet that has the tab'),
                sourceSheetId: z.number().describe('ID of the sheet tab to copy'),
                destinationSpreadsheetId: z.string().describe('The ID of the Google Spreadsheet that gets the copy'),
                newSheetName: z.string().optional().describe('Name for the copy. Without it Google uses a name like "Copy of Marks"'),
                copyProtection: z.boolean().optional().default(true).describe('Also give the copy the same protected ranges, with the same editors. The editors need access to the other spreadsheet too'),
            },
            annotations: {destructiveHint: false},
        },
        async ({spreadsheetId, sourceSheetId, destinationSpreadsheetId, newSheetName, copyProtection}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {sheetId, title, protectionText} = await copySheetTab(spreadsheetId, sourceSheetId, destinationSpreadsheetId, newSheetName, copyProtection, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheet tab copied successfully! ✅\n\n📄 ${title} → \`${sheetId}\`${protectionText}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to copy sheet tab: ${error}`), tools.copySheetTab);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to copy sheet tab ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
