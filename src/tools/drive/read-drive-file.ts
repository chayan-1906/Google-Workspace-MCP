import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {IDriveFileContent} from "../../types/drive";
import {decodeText, splitIntoParts} from "../../utils/drive";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getOfficeText, OFFICE_FILE_TYPES} from "../../utils/office";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;   // 10 MB
// a PDF, Word, Excel or PowerPoint file is often big only because of its pictures
const MAX_OFFICE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
// AI apps refuse very big answers, so a bigger image is replaced by Google's smaller copy of it
const MAX_IMAGE_BYTES = 700 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

// the Docs and Sheets APIs only read the current version, but Drive can give an old one as another file type.
// not for Slides: Google always gives the current version there, whatever version is asked for
const OLD_VERSION_TYPES: Record<string, string> = {
    'application/vnd.google-apps.document': 'text/markdown',
    'application/vnd.google-apps.spreadsheet': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const readOldGoogleVersion = async (url: string, exportType: string, auth: Auth.OAuth2Client): Promise<string> => {
    const {data} = await auth.request<ArrayBuffer>({url, responseType: 'arraybuffer'});
    const bytes: Buffer = Buffer.from(data);
    const officeType = OFFICE_FILE_TYPES[exportType];
    if (officeType) return getOfficeText(bytes, officeType);

    // Google puts whole images as text at the end of the Markdown, which would only take up context
    return (decodeText(bytes) ?? '').replace(/^\[image\d+]: <data:[^>]*>\s*$/gm, '').trim();
}

const readDriveFile = async (fileId: string, versionId: string | undefined, auth: Auth.OAuth2Client): Promise<IDriveFileContent> => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    const {data: file} = await drive.files.get({fileId, fields: 'name, mimeType, size, thumbnailLink'});
    const {data: version} = versionId ? await drive.revisions.get({fileId, revisionId: versionId, fields: 'mimeType, size, exportLinks'}) : {data: undefined};
    const name: string = file.name!;
    const mimeType: string = version?.mimeType ?? file.mimeType!;
    const size: number = Number((version ?? file).size ?? 0);

    const exportType: string | undefined = OLD_VERSION_TYPES[mimeType];
    const exportLink: string | undefined = version?.exportLinks?.[exportType];
    if (exportLink) return {name, mimeType, text: await readOldGoogleVersion(exportLink, exportType, auth)};

    if (mimeType === 'application/vnd.google-apps.document') throw new Error(`"${name}" is a Google Doc, use ${tools.getDocContent} instead`);
    if (mimeType === 'application/vnd.google-apps.spreadsheet') throw new Error(`"${name}" is a Google Sheet, use ${tools.getSheetTabContent} instead`);
    if (mimeType === 'application/vnd.google-apps.presentation') throw new Error(`"${name}" is a Google Slides presentation, use ${tools.getPresentationContent} instead${versionId ? '. Google gives no old versions of Slides, only the current one' : ''}`);
    if (mimeType.startsWith('application/vnd.google-apps.')) throw new Error(`"${name}" has no content that can be read (${mimeType})`);

    const download = async (): Promise<Buffer> => {
        const {data} = versionId
            ? await drive.revisions.get({fileId, revisionId: versionId, alt: 'media'}, {responseType: 'arraybuffer'})
            : await drive.files.get({fileId, alt: 'media'}, {responseType: 'arraybuffer'});
        return Buffer.from(data);
    };

    // an SVG image is text
    if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml') {
        if (IMAGE_TYPES.includes(mimeType) && size <= MAX_IMAGE_BYTES) {
            return {name, mimeType, image: {data: (await download()).toString('base64'), mimeType, isSmallerCopy: false}};
        }
        // the smaller copy is always of the current version
        if (versionId) throw new Error(`This old version of "${name}" can't be shown (${mimeType}, ${size} bytes), only PNG, JPEG, GIF and WebP images up to ${MAX_IMAGE_BYTES} bytes`);
        if (!file.thumbnailLink) throw new Error(`"${name}" can't be shown (${mimeType}, ${size} bytes), and Google has no smaller copy of it. For a new file, try again in a minute`);

        const {data, headers} = await auth.request<ArrayBuffer>({
            url: file.thumbnailLink.replace(/=s\d+$/, '=s1600'),
            responseType: 'arraybuffer',
        });
        return {
            name,
            mimeType,
            image: {data: Buffer.from(data).toString('base64'), mimeType: headers.get('content-type') ?? 'image/jpeg', isSmallerCopy: true},
        };
    }

    const officeType = OFFICE_FILE_TYPES[mimeType];
    const maxBytes: number = officeType ? MAX_OFFICE_FILE_BYTES : MAX_TEXT_FILE_BYTES;
    if (size > maxBytes) throw new Error(`"${name}" is too big to read (${size} bytes, the limit is ${maxBytes})`);

    const text: string | null = officeType ? await getOfficeText(await download(), officeType) : decodeText(await download());
    if (text === null) throw new Error(`"${name}" is a type of file that can't be read (${mimeType})`);

    return {name, mimeType, text};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.readDriveFile,
        {
            description: `Reads a text file (TXT, JSON, CSV, Markdown, code, etc.), the text of a PDF, Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) file, or an image from Google Drive. A long text comes in parts. For Google Docs use ${tools.getDocContent}, for Google Sheets use ${tools.getSheetTabContent}, for Google Slides use ${tools.getPresentationContent}. With a versionId it reads an old version, also of a Google Doc or Sheet, but not of Google Slides`,
            inputSchema: {
                fileId: z.string().describe('The ID of the file to read'),
                versionId: z.string().optional().describe(`The ID of an old version, from ${tools.listFileVersions}. Leave it out to read the current version`),
                part: z.number().int().min(1).optional().default(1).describe('Which part of a long text to read, starting from 1. The answer tells how many parts there are'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({fileId, versionId, part}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {name, mimeType, text, image} = await readDriveFile(fileId, versionId, oauth2Client);

                if (image) {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: `**${name}** (${mimeType}) ✅${image.isSmallerCopy ? '\n\nThis is a smaller copy of the image' : ''}`,
                            },
                            {
                                type: 'image',
                                data: image.data,
                                mimeType: image.mimeType,
                            },
                        ],
                    };
                }

                const parts: string[] = splitIntoParts(text ?? '');
                if (part > parts.length) throw new Error(`"${name}" has only ${parts.length} part(s)`);

                const partInfo: string = parts.length > 1 ? `, part ${part} of ${parts.length}` : '';
                const nextPart: string = part < parts.length ? `\n\nThe text goes on. Read the next part with part: ${part + 1}` : '';

                return {
                    content: [
                        {
                            type: 'text',
                            text: `**${name}** (${mimeType}${partInfo}) ✅${nextPart}`,
                        },
                        {
                            type: 'text',
                            text: parts[part - 1] || '(empty file)',
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to read file: ${error}`), tools.readDriveFile);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to read file ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
