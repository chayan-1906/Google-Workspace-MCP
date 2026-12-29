import {z} from "zod";
import type {Auth, drive_v3} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {IDriveFileUpdate} from "../../types/drive";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const updateDriveFile = async (fileId: string, {name, starred, locked, lockReason}: IDriveFileUpdate, auth: Auth.OAuth2Client): Promise<string[]> => {
    if (name === undefined && starred === undefined && locked === undefined) throw new Error('Give a name, starred or locked');

    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const update = async (requestBody: drive_v3.Schema$File) => {
        await drive.files.update({fileId, requestBody, fields: 'id'});
    };

    // a locked file can't be renamed, so unlocking comes first and locking comes last
    const results: string[] = [];
    if (locked === false) {
        await update({contentRestrictions: [{readOnly: false}]});
        results.push('🔓 Unlocked');
    }
    if (name !== undefined || starred !== undefined) {
        await update({name, starred});
        if (name !== undefined) results.push(`✏️ Renamed to *${name}*`);
        if (starred !== undefined) results.push(starred ? '⭐ Starred' : '☆ Star removed');
    }
    if (locked) {
        await update({contentRestrictions: [{readOnly: true, reason: lockReason}]});
        results.push('🔒 Locked, nobody can edit it until it is unlocked');
    }

    return results;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.updateDriveFile,
        {
            description: 'Renames, stars or locks any file in Google Drive, or several of these in one call. A locked file can\'t be edited, commented on or renamed by anyone until it is unlocked',
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
                name: z.string().min(1).optional().describe('The new name, with its extension if the file has one'),
                starred: z.boolean().optional().describe('true adds a star, false removes it'),
                locked: z.boolean().optional().describe('true locks the file, false unlocks it'),
                lockReason: z.string().optional().describe('Why the file is locked. People who open the file can see it'),
            },
            annotations: {destructiveHint: true},
        },
        async ({fileId, name, starred, locked, lockReason}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await updateDriveFile(fileId, {name, starred, locked, lockReason}, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `File \`${fileId}\` updated successfully! ✅\n\n${results.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to update file: ${error}`), tools.updateDriveFile);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to update file ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
