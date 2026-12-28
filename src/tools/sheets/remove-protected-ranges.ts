import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const removeProtectedRanges = async (spreadsheetId: string, protectedRangeIds: number[], auth: Auth.OAuth2Client) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: protectedRangeIds.map((protectedRangeId: number) => ({deleteProtectedRange: {protectedRangeId}})),
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.removeProtectedRanges,
        {
            description: 'Removes the protection from one or more ranges in a Google Spreadsheet. The cells and their content stay, but everyone with edit access can change them again',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                protectedRangeIds: z.array(z.number()).min(1).describe('The IDs of the protected ranges, from get-protected-ranges'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, protectedRangeIds}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await removeProtectedRanges(spreadsheetId, protectedRangeIds, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Removed the protection from ${protectedRangeIds.length} range(s) successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to remove protection: ${error}`), tools.removeProtectedRanges);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to remove protection ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
