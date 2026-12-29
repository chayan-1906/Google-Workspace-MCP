import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {END_DATE_DESCRIPTION, getExpirationTime} from "../../utils/drive";

const shareSpreadsheet = async (spreadsheetId: string, emailAddresses: string[], role: 'reader' | 'commenter' | 'writer', endDate: string | undefined, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const expirationTime: string | undefined = getExpirationTime(endDate);

    const sharedWith: string[] = [];
    const failed: string[] = [];

    for (const email of emailAddresses) {
        try {
            await drive.permissions.create({
                fileId: spreadsheetId,
                requestBody: {
                    type: 'user',
                    role,
                    emailAddress: email,
                    expirationTime,
                },
                fields: 'id',
            });
            sharedWith.push(email);
        } catch (error: any) {
            failed.push(`${email} (${error.message})`);
        }
    }

    if (!sharedWith.length) {
        throw new Error(failed.join(', '));
    }

    return {sharedWith, failed};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.shareSpreadsheet,
        {
            description: 'Shares the Google Spreadsheet with one or more users',
            inputSchema: {
                spreadsheetId: z.string().describe('The ID of the spreadsheet to share'),
                emailAddresses: z
                    .array(z.string().email())
                    .nonempty()
                    .describe('List of email addresses to share the spreadsheet with'),
                role: z
                    .enum(['reader', 'commenter', 'writer'])
                    .describe('Permission level: reader (view only), commenter (view and comment) or writer (edit access)'),
                endDate: z.string().optional().describe(END_DATE_DESCRIPTION),
            },
            annotations: {destructiveHint: true},
        },
        async ({spreadsheetId, emailAddresses, role, endDate}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {sharedWith, failed} = await shareSpreadsheet(spreadsheetId, emailAddresses, role, endDate, oauth2Client);
                const status: string = failed.length ? 'shared, but not with everyone ⚠️' : 'shared successfully! ✅';
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Spreadsheet *${spreadsheetId}* ${status}\n\nShared with: ${sharedWith.join(', ')}${endDate ? `\nAccess ends after: ${endDate}` : ''}${failed.length ? `\nFailed for: ${failed.join(', ')}` : ''}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to share spreadsheet: ${error}`), tools.shareSpreadsheet);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to share spreadsheet ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
