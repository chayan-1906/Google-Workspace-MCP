import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getSheetTabs, parseRange} from "../../utils/sheets";
import {IProtectionUpdate, ISheetTab} from "../../types/sheets";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const updateProtectedRanges = async (spreadsheetId: string, updates: IProtectionUpdate[], auth: Auth.OAuth2Client) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const tabs: ISheetTab[] = await getSheetTabs(sheets, spreadsheetId);
    const requests = updates.map(({protectedRangeId, range, editorsEmails, name, warningOnly}: IProtectionUpdate) => {
        // Google changes only the fields that are listed here
        const fields: string[] = [
            ...(range !== undefined ? ['range'] : []),
            ...(editorsEmails !== undefined ? ['editors'] : []),
            ...(name !== undefined ? ['description'] : []),
            ...(warningOnly !== undefined ? ['warningOnly'] : []),
        ];
        if (fields.length === 0) {
            throw new Error(`Nothing to change for the protected range ${protectedRangeId}`);
        }

        return {
            updateProtectedRange: {
                protectedRange: {
                    protectedRangeId,
                    range: range !== undefined ? parseRange(range, tabs) : undefined,
                    editors: editorsEmails !== undefined ? {users: editorsEmails} : undefined,
                    description: name,
                    warningOnly,
                },
                fields: fields.join(','),
            },
        };
    });

    await sheets.spreadsheets.batchUpdate({spreadsheetId, requestBody: {requests}});
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.updateProtectedRanges,
        {
            description: 'Changes the editors, the name, the range or the warning of one or more protected ranges in a Google Spreadsheet. Only the given fields change',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the Google Spreadsheet'),
                updates: z.array(
                    z.object({
                        protectedRangeId: z.number().describe('The ID of the protected range, from get-protected-ranges'),
                        range: z.string().optional().describe('The new range with the tab name, like Sheet1!H:H or Sheet1!H4:H48'),
                        editorsEmails: z.array(z.string().email()).optional().describe('The full new list of people who can edit. It replaces the old list'),
                        name: z.string().optional().describe('The new name'),
                        warningOnly: z.boolean().optional().describe('true to only show a warning, false to block everyone else'),
                    })
                ).min(1).describe('The changes, one for each protected range'),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, updates}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await updateProtectedRanges(spreadsheetId, updates, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Changed ${updates.length} protected range(s) successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to change protected ranges: ${error}`), tools.updateProtectedRanges);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to change protected ranges ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
