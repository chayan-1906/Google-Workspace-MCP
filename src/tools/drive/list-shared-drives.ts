import type {Auth, drive_v3} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const listSharedDrives = async (auth: Auth.OAuth2Client): Promise<drive_v3.Schema$Drive[]> => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const sharedDrives: drive_v3.Schema$Drive[] = [];
    let pageToken: string | undefined;

    do {
        const {data}: { data: drive_v3.Schema$DriveList } = await drive.drives.list({
            fields: 'nextPageToken, drives(id, name)',
            pageSize: 100,
            pageToken,
        });
        sharedDrives.push(...(data.drives ?? []));
        pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    return sharedDrives;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.listSharedDrives,
        {
            description: `Lists the shared drives (team drives) of the user, with their IDs. The ID also works as a folder ID, for example in ${tools.getDriveFolderContentById}`,
            inputSchema: {},
            annotations: {readOnlyHint: true},
        },
        async () => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const sharedDrives: drive_v3.Schema$Drive[] = await listSharedDrives(oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Found ${sharedDrives.length} shared drive(s) ✅\n\n${sharedDrives.map(({id, name}: drive_v3.Schema$Drive) => `📁 ${name} → \`${id}\``).join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to list shared drives: ${error}`), tools.listSharedDrives);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to list shared drives ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
