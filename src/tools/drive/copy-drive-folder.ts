import {z} from "zod";
import type {Auth, drive_v3} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {listAllFiles} from "../../utils/drive";
import {ICopyCount, IFolderTree} from "../../types/drive";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const folderMimeType: string = 'application/vnd.google-apps.folder';

const readFolder = async (drive: drive_v3.Drive, folderId: string): Promise<IFolderTree> => {
    const items = await listAllFiles(drive, `'${folderId}' in parents and trashed=false`, 'id, name, mimeType');
    const tree: IFolderTree = {files: [], folders: []};

    for (const item of items) {
        if (item.mimeType === folderMimeType) {
            tree.folders.push({name: item.name!, content: await readFolder(drive, item.id!)});
        } else {
            tree.files.push({id: item.id!, name: item.name!});
        }
    }

    return tree;
}

const createFolder = async (drive: drive_v3.Drive, name: string, parentFolderId?: string): Promise<drive_v3.Schema$File> => {
    const {data} = await drive.files.create({
        requestBody: {name, mimeType: folderMimeType, parents: parentFolderId ? [parentFolderId] : undefined},
        fields: 'id, name, webViewLink',
    });
    return data;
}

const copyIntoFolder = async (drive: drive_v3.Drive, tree: IFolderTree, targetFolderId: string, count: ICopyCount): Promise<void> => {
    for (const file of tree.files) {
        try {
            await drive.files.copy({
                fileId: file.id,
                requestBody: {
                    name: file.name,
                    parents: [targetFolderId],
                },
            });
            count.files++;
        } catch (error: any) {
            // some files can not be copied, for example when the owner does not allow it. the others still can
            count.failedFiles.push(`${file.name} (${error.message})`);
        }
    }

    for (const folder of tree.folders) {
        const newFolder = await createFolder(drive, folder.name, targetFolderId);
        count.folders++;
        await copyIntoFolder(drive, folder.content, newFolder.id!, count);
    }
}

const copyDriveFolder = async (folderId: string, newName: string, auth: Auth.OAuth2Client, parentFolderId?: string) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    // read everything before creating the copy. a copy that is placed inside the same folder would otherwise copy itself again and again
    const tree: IFolderTree = await readFolder(drive, folderId);
    const count: ICopyCount = {files: 0, folders: 0, failedFiles: []};

    const newFolder = await createFolder(drive, newName, parentFolderId);
    await copyIntoFolder(drive, tree, newFolder.id!, count);

    return {
        folderId: newFolder.id!,
        name: newFolder.name!,
        url: newFolder.webViewLink!,
        count,
    };
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.copyDriveFolder,
        {
            description: 'Copies a folder in Google Drive, with all files and folders inside it, to a new location with a new name',
            inputSchema: {
                folderId: z.string().describe('The ID of the folder to copy'),
                newName: z.string().describe('The name for the copied folder'),
                parentFolderId: z.string().optional().describe('Optional parent folder ID where the copied folder will be placed'),
            },
            annotations: {destructiveHint: false},
        },
        async ({folderId, newName, parentFolderId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {folderId: copiedFolderId, name, url, count} = await copyDriveFolder(folderId, newName, oauth2Client, parentFolderId);
                const status: string = count.failedFiles.length ? 'copied, but some files are missing ⚠️' : 'copied successfully! ✅';
                const failedText: string = count.failedFiles.length ? `\n\nCould not copy:\n${count.failedFiles.join('\n')}` : '';

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Folder *${name}* ${status}\n\n🔗 [Open Folder](${url})\n🆔 \`${copiedFolderId}\`\n📄 Files copied: ${count.files}\n📁 Folders inside: ${count.folders}${failedText}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to copy folder: ${error}`), tools.copyDriveFolder);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to copy folder ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
