import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ISheetMetadata} from "../../types/drive";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {escapeQueryText, listAllFiles} from "../../utils/drive";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const getSheetIdsByName = async (sheetName: string, auth: Auth.OAuth2Client): Promise<ISheetMetadata[]> => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    const files = await listAllFiles(drive, `mimeType='application/vnd.google-apps.spreadsheet' and name contains '${escapeQueryText(sheetName)}' and trashed=false`, 'id, name');

    return files.map((sheet) => ({sheetId: sheet.id!, sheetName: sheet.name!}));
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getSheetIdsByName,
        {
            description: 'Finds the Google Spreadsheet IDs by spreadsheet name',
            inputSchema: {
                sheetName: z.string().describe('The name of the spreadsheet to find'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({sheetName}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const sheetsMetadata = await getSheetIdsByName(sheetName, oauth2Client);

                if (!sheetsMetadata.length) {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: `Sheets search for *${sheetName}* completed successfully! ✅\n\nFound 0 matches.`,
                            },
                        ],
                    };
                }

                const formattedSheets = sheetsMetadata
                    .map(({sheetId, sheetName}, index) => `${index + 1}. 📁 ${sheetName} → \`${sheetId}\``)
                    .join('\n');

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Sheets search for *${sheetName}* completed successfully! ✅\n\nFound ${sheetsMetadata.length} match${sheetsMetadata.length !== 1 ? 'es' : ''}:\n${formattedSheets}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get sheet IDs by name: ${error}`), tools.getSheetIdsByName);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get sheet IDs by name ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
