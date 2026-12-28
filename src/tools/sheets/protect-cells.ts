import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {IProtection, ISheetTab} from "../../types/sheets";
import {getSheetTabs, parseRange} from "../../utils/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const protectCells = async (spreadsheetId: string, protections: IProtection[], auth: Auth.OAuth2Client): Promise<number[]> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const tabs: ISheetTab[] = await getSheetTabs(sheets, spreadsheetId);
    const {data} = await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: protections.map(({range, editorsEmails, name, warningOnly}: IProtection) => ({
                addProtectedRange: {
                    protectedRange: {
                        range: parseRange(range, tabs),
                        description: name,
                        warningOnly,
                        // with only a warning everybody can still edit, so Google does not take editors
                        editors: warningOnly ? undefined : {users: editorsEmails},
                    },
                },
            })),
        },
    });

    return (data.replies ?? []).map((reply: any) => reply.addProtectedRange.protectedRange.protectedRangeId);
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.protectCells,
        {
            description: 'Protects one or more ranges in a Google Spreadsheet, so only the owner and the given editors can change them. Each range has its own editors, and the ranges can be in different tabs. Cells that are not protected can still be changed by everyone with edit access',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                protections: z.array(
                    z.object({
                        range: z.string().describe('The range with the tab name: Sheet1!H:H for a column, Sheet1!H4:H48 for cells, Sheet1!4:10 for rows, or Sheet1 for the whole tab'),
                        editorsEmails: z.array(z.string().email()).default([]).describe('Emails of the people who can edit this range. Leave it empty for only the owner. They need edit access to the spreadsheet too'),
                        name: z.string().optional().describe('A name for this protection'),
                        warningOnly: z.boolean().default(false).describe('Set to true to only show a warning. Everyone can still edit then'),
                    })
                ).min(1).describe('The ranges to protect'),
            },
            annotations: {destructiveHint: false},
        },
        async ({spreadsheetId, protections}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const ids: number[] = await protectCells(spreadsheetId, protections, oauth2Client);
                const list: string = protections.map(({range, name}: IProtection, index: number) => `🔒 ${range}${name ? ` (${name})` : ''} → \`${ids[index]}\``).join('\n');

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Protected ${protections.length} range(s) successfully! ✅\n\n${list}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to protect ranges: ${error}`), tools.protectCells);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to protect ranges ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
