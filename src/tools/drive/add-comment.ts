import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ICommentPlace} from "../../types/drive";
import {getSheetTabs, parseCell} from "../../utils/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {ISlideText, ISlideTextMatch} from "../../types/slides";
import {IDocTab, ITabTextMatch, ITextMatch} from "../../types/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {findTextInContent, getDocTab, getDocTabs} from "../../utils/docs";
import {findInSlideText, getSlides, getSlideTexts} from "../../utils/slidesText";

const addDocComment = async (documentId: string, content: string, searchText: string, occurrence: number, tabId: string | undefined, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const tabs: IDocTab[] = tabId ? [await getDocTab(docs, documentId, tabId)] : await getDocTabs(docs, documentId);
    const matches: ITabTextMatch[] = tabs.flatMap((tab: IDocTab) => findTextInContent(tab.content, searchText, false).map((match: ITextMatch) => ({...match, tabId: tab.tabId})));
    const match: ITabTextMatch | undefined = matches[occurrence - 1];
    if (!match) throw new Error(`"${searchText}": found ${matches.length} match(es), so there is no number ${occurrence}`);

    const {data} = await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: [
                {
                    insertComment: {
                        range: {startIndex: match.startIndex, endIndex: match.endIndex, tabId: match.tabId},
                        content,
                    },
                },
            ],
        },
    });

    return {
        commentId: data.replies![0].insertComment!.commentThread!.commentId!,
        place: `"${match.text}" (match ${occurrence} of ${matches.length})`,
    };
}

const addCellComment = async (spreadsheetId: string, content: string, cell: string, auth: Auth.OAuth2Client) => {
    const sheets = GoogleApiClientFactory.createSheetsClient(auth);

    const {data} = await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
            requests: [{insertComment: {coordinate: parseCell(cell, await getSheetTabs(sheets, spreadsheetId)), content}}],
        },
    });

    return {
        commentId: data.replies![0].insertComment!.commentThread!.commentId!,
        place: `cell ${cell}`,
    };
}

// the words are searched on all slides, or only on the slide or in the object with the given ID
const findSlideWords = async (slides: slides_v1.Slides, presentationId: string, searchText: string, occurrence: number, objectId: string | undefined) => {
    const texts: ISlideText[] = (await getSlides(slides, presentationId)).flatMap((page: slides_v1.Schema$Page) => getSlideTexts(page.pageElements ?? [])
        .filter((slideText: ISlideText) => !objectId || [page.objectId, slideText.objectId].includes(objectId)));
    const matches: ISlideTextMatch[] = texts.flatMap((slideText: ISlideText) => findInSlideText(slideText, searchText, false));
    const found: ISlideTextMatch | undefined = matches[occurrence - 1];
    if (!found) throw new Error(`"${searchText}": found ${matches.length} match(es), so there is no number ${occurrence}`);

    const textRange: slides_v1.Schema$Range = {type: 'FIXED_RANGE', startIndex: found.startIndex, endIndex: found.endIndex};
    return {
        anchor: found.cellLocation
            ? {tableCellTextAnchor: {objectId: found.objectId, cellLocation: found.cellLocation, textRange}}
            : {shapeTextAnchor: {objectId: found.objectId, textRange}},
        place: `"${found.match}" (match ${occurrence} of ${matches.length})`,
    };
}

const addSlideComment = async (presentationId: string, content: string, {searchText, occurrence, objectId}: ICommentPlace, auth: Auth.OAuth2Client) => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {anchor, place} = searchText
        ? await findSlideWords(slides, presentationId, searchText, occurrence, objectId)
        : {anchor: {objectId}, place: `\`${objectId}\``};
    const {data} = await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: [{insertComment: {...anchor, content}}],
        },
    });

    return {
        commentId: data.replies![0].insertComment!.commentThread!.commentId!,
        place,
    };
}

const addComment = async (fileId: string, content: string, commentPlace: ICommentPlace, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const {searchText, occurrence, tabId, cell, objectId} = commentPlace;

    if (searchText || cell || objectId) {
        const {data: file} = await drive.files.get({fileId, fields: 'mimeType'});
        const isPresentation: boolean = file.mimeType === 'application/vnd.google-apps.presentation';
        if (searchText && !isPresentation && file.mimeType !== 'application/vnd.google-apps.document') throw new Error('searchText only works in a Google Doc or Google Slides');
        if (cell && file.mimeType !== 'application/vnd.google-apps.spreadsheet') throw new Error('cell only works in a Google Sheet');
        if (objectId && !isPresentation) throw new Error('objectId only works in Google Slides');
        if (isPresentation) return addSlideComment(fileId, content, commentPlace, auth);
        if (searchText) return addDocComment(fileId, content, searchText, occurrence, tabId, auth);
        if (cell) return addCellComment(fileId, content, cell, auth);
    }

    const {data} = await drive.comments.create({fileId, requestBody: {content}, fields: 'id'});
    return {commentId: data.id!, place: 'the whole file'};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.addComment,
        {
            description: 'Adds a comment to a Google Doc, Sheet, Slides or other Drive file. In a Doc it can be on certain words, in a Sheet on one cell, and in Slides on certain words, an object or a slide. Without a place the comment is on the whole file',
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
                content: z.string().min(1).max(2048).describe('The text of the comment'),
                searchText: z.string().min(1).optional().describe('Only for a Google Doc or Slides: the words to put the comment on, within one paragraph'),
                occurrence: z.number().int().min(1).optional().default(1).describe('Which match of searchText to use, when it is in the file more than once'),
                tabId: z.string().optional().describe('Only with searchText in a Doc: the ID of the Doc tab to search in, from get-doc-content. Leave it out to search all tabs'),
                cell: z.string().optional().describe('Only for a Google Sheet: the cell to put the comment on, like Sheet1!B4'),
                objectId: z.string().optional().describe(`Only for Google Slides: the ID of the slide or object to put the comment on, from ${tools.getPresentationContent}. With searchText, only search there`),
            },
            annotations: {destructiveHint: false},
        },
        async ({fileId, content, searchText, occurrence, tabId, cell, objectId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {commentId, place} = await addComment(fileId, content, {searchText, occurrence, tabId, cell, objectId}, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Comment added successfully! ✅\n\n💬 On ${place} → \`${commentId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to add comment: ${error}`), tools.addComment);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to add comment ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
