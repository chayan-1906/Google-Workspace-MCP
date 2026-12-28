import {z} from "zod";
import type {Auth, sheets_v4} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {formatRange} from "../../utils/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const getProtectedRanges = async (spreadsheetId: string, auth: Auth.OAuth2Client): Promise<string[]> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const {data} = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets(properties.title,protectedRanges(protectedRangeId,range,description,warningOnly,editors))',
    });

    return (data.sheets ?? []).flatMap((sheet: sheets_v4.Schema$Sheet) => (sheet.protectedRanges ?? []).map((protection: sheets_v4.Schema$ProtectedRange) => {
        const editors: string[] = [...(protection.editors?.users ?? []), ...(protection.editors?.groups ?? [])];
        const access: string = protection.warningOnly ? '⚠️ Only a warning' : `✏️ Can edit: ${editors.join(', ') || 'not visible for this account'}`;
        return `🔒 ${formatRange(protection.range ?? {}, sheet.properties?.title ?? '')}${protection.description ? ` (${protection.description})` : ''} → \`${protection.protectedRangeId}\`\n${access}`;
    }));
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getProtectedRanges,
        {
            description: 'Lists the protected ranges of all tabs in a Google Spreadsheet, with the name, the ID and the people who can edit each range',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({spreadsheetId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const protectedRanges: string[] = await getProtectedRanges(spreadsheetId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Found ${protectedRanges.length} protected range(s) ✅\n\n${protectedRanges.join('\n\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get protected ranges: ${error}`), tools.getProtectedRanges);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get protected ranges ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
