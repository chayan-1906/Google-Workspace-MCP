import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import type {Auth, drive_v3, sheets_v4, slides_v1} from 'googleapis';
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {formatRange} from "../../utils/sheets";
import {getSlides} from "../../utils/slidesText";
import {flattenElements} from "../../utils/slidesAnimations";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

// Drive gives the slide and objects of a comment as JSON, like {"page":"slide_1","targets":["image_1"]}. the Slides API gives them too, but it fails
// when the presentation has comments from a PowerPoint file. a slide or object that was deleted is left out. gives the place for each comment ID
const getCommentSlides = async (presentationId: string, comments: drive_v3.Schema$Comment[], auth: Auth.OAuth2Client): Promise<Map<string, string>> => {
    const slides: slides_v1.Schema$Page[] = await getSlides(GoogleApiClientFactory.createSlidesClient(auth), presentationId);

    return new Map(comments.filter(({anchor}: drive_v3.Schema$Comment) => anchor?.startsWith('{')).map(({id, anchor}: drive_v3.Schema$Comment) => {
        const {page, pages, targets}: { page?: string; pages?: string[]; targets?: string[]; } = JSON.parse(anchor!);
        const slideIndex: number = slides.findIndex(({objectId}: slides_v1.Schema$Page) => objectId === (page ?? pages?.[0]));
        if (slideIndex === -1) return [id ?? '', ''] as const;

        const objectIds: string[] = flattenElements(slides[slideIndex].pageElements ?? []).map(({objectId}: slides_v1.Schema$PageElement) => objectId ?? '');
        return [id ?? '', [`slide ${slideIndex + 1}`, ...(targets ?? []).filter((target: string) => objectIds.includes(target)).map((target: string) => `\`${target}\``)].join(', ')] as const;
    }));
}

// Drive does not say on which cell a comment is, only the Sheets API does. gives the cell for each comment ID
const getCommentCells = async (spreadsheetId: string, auth: Auth.OAuth2Client): Promise<Map<string, string>> => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const {data} = await sheets.spreadsheets.get({
        spreadsheetId,
        commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
        fields: 'comments(commentId,anchorId),sheets(properties.title,commentAnchors)',
    });

    const cells: Map<string, string> = new Map((data.sheets ?? []).flatMap((sheet: sheets_v4.Schema$Sheet) => (sheet.commentAnchors ?? [])
        .map(({anchorId, range}: sheets_v4.Schema$CommentAnchor) => [anchorId ?? '', formatRange(range ?? {}, sheet.properties?.title ?? '').replace(/!(\w+):\1$/, '!$1')] as const)));

    return new Map((data.comments ?? []).map(({commentId, anchorId}: sheets_v4.Schema$CommentThread) => [commentId ?? '', cells.get(anchorId ?? '') ?? ''] as const));
}

// Google gives the quoted text as HTML
const decodeHtml = (html: string): string => html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '\'')
    .replace(/&amp;/g, '&');

const listComments = async (fileId: string, includeResolved: boolean, auth: Auth.OAuth2Client): Promise<string[]> => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const comments: drive_v3.Schema$Comment[] = [];
    let pageToken: string | undefined;

    do {
        const {data}: { data: drive_v3.Schema$CommentList } = await drive.comments.list({
            fileId,
            fields: 'nextPageToken, comments(id, anchor, content, createdTime, resolved, author(displayName), quotedFileContent(value), replies(content, action, deleted, author(displayName)))',
            pageSize: 100,
            pageToken,
        });
        comments.push(...(data.comments ?? []));
        pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    const {data: file} = await drive.files.get({fileId, fields: 'mimeType'});
    const cells: Map<string, string> = comments.length > 0 && file.mimeType === 'application/vnd.google-apps.spreadsheet' ? await getCommentCells(fileId, auth) : new Map();
    const slidePlaces: Map<string, string> = comments.length > 0 && file.mimeType === 'application/vnd.google-apps.presentation' ? await getCommentSlides(fileId, comments, auth) : new Map();

    return comments
        .filter(({resolved}: drive_v3.Schema$Comment) => includeResolved || !resolved)
        .map(({id, content, createdTime, resolved, author, quotedFileContent, replies}: drive_v3.Schema$Comment) => {
            const cell: string | undefined = cells.get(id ?? '');
            const place: string = [cell && `cell ${cell}`, slidePlaces.get(id ?? ''), quotedFileContent?.value && `"${decodeHtml(quotedFileContent.value)}"`].filter(Boolean).join(', ');
            const replyLines: string[] = (replies ?? [])
                .filter(({deleted}: drive_v3.Schema$Reply) => !deleted)
                .map((reply: drive_v3.Schema$Reply) => {
                    const action: string = reply.action === 'resolve' ? '[resolved it] ' : reply.action === 'reopen' ? '[reopened it] ' : '';
                    return `   ↳ ${reply.author?.displayName ?? 'Unknown'}: ${action}${reply.content ?? ''}`.trimEnd();
                });

            return [
                `💬 ${author?.displayName ?? 'Unknown'}, ${createdTime}${resolved ? ', resolved' : ''} → \`${id}\``,
                ...(place ? [`   About: ${place}`] : []),
                `   ${content}`,
                ...replyLines,
            ].join('\n');
        });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.listComments,
        {
            description: 'Lists the comments on a Google Doc, Sheet, Slides or other Drive file, with the author, the text, cell, slide or object each comment is about, and the replies',
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
                includeResolved: z.boolean().optional().default(false).describe('Also list the comments that are already resolved'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({fileId, includeResolved}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const comments: string[] = await listComments(fileId, includeResolved, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Found ${comments.length} ${includeResolved ? '' : 'unresolved '}comment(s) ✅\n\n${comments.join('\n\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to list comments: ${error}`), tools.listComments);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to list comments ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
