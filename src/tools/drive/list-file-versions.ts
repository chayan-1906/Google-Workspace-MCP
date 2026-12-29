import {z} from "zod";
import type {Auth, drive_v3} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const MAX_VERSIONS = 50;

const listFileVersions = async (fileId: string, auth: Auth.OAuth2Client): Promise<drive_v3.Schema$Revision[]> => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const versions: drive_v3.Schema$Revision[] = [];
    let pageToken: string | undefined;

    do {
        const {data}: { data: drive_v3.Schema$RevisionList } = await drive.revisions.list({
            fileId,
            fields: 'nextPageToken, revisions(id, modifiedTime, size, lastModifyingUser(displayName))',
            pageSize: 1000,
            pageToken,
        });
        versions.push(...(data.revisions ?? []));
        pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    // Google gives the oldest version first
    return versions.reverse();
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.listFileVersions,
        {
            description: `Lists the saved versions of a file in Google Drive, the newest first, with the time and the person of each. Read an old version with ${tools.readDriveFile}. Google keeps old versions of normal files for 30 days, and joins small edits of Google Docs and Sheets into one version`,
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({fileId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const versions: drive_v3.Schema$Revision[] = await listFileVersions(fileId, oauth2Client);
                const lines: string[] = versions.slice(0, MAX_VERSIONS).map(({id, modifiedTime, size, lastModifyingUser}: drive_v3.Schema$Revision, i: number) =>
                    `${i + 1}. ${modifiedTime} – ${lastModifyingUser?.displayName ?? 'Unknown'}${size ? `, ${size} bytes` : ''}${i === 0 ? ' (current)' : ''} → \`${id}\``);
                const moreText: string = versions.length > MAX_VERSIONS ? `, here are the newest ${MAX_VERSIONS}` : '';

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Found ${versions.length} version(s)${moreText} ✅\n\n${lines.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to list file versions: ${error}`), tools.listFileVersions);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to list file versions ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
