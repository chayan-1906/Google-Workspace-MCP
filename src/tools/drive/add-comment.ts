import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ICommentPlace} from "../../types/drive";
import {getSheetTabs, parseCell} from "../../utils/sheets";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {IDocTab, ITabTextMatch, ITextMatch} from "../../types/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {findTextInContent, getDocTab, getDocTabs} from "../../utils/docs";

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

const addComment = async (fileId: string, content: string, {searchText, occurrence, tabId, cell}: ICommentPlace, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);

    if (searchText || cell) {
        const {data: file} = await drive.files.get({fileId, fields: 'mimeType'});
        if (searchText && file.mimeType !== 'application/vnd.google-apps.document') throw new Error('searchText only works in a Google Doc');
        if (cell && file.mimeType !== 'application/vnd.google-apps.spreadsheet') throw new Error('cell only works in a Google Sheet');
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
            description: 'Adds a comment to a Google Doc, Sheet or other Drive file. In a Doc it can be on certain words, and in a Sheet on one cell. Without a place the comment is on the whole file',
            inputSchema: {
                fileId: z.string().describe('The ID of the file'),
                content: z.string().min(1).max(2048).describe('The text of the comment'),
                searchText: z.string().min(1).optional().describe('Only for a Google Doc: the words to put the comment on, within one paragraph'),
                occurrence: z.number().int().min(1).optional().default(1).describe('Which match of searchText to use, when it is in the Doc more than once'),
                tabId: z.string().optional().describe('Only with searchText: the ID of the Doc tab to search in, from get-doc-content. Leave it out to search all tabs'),
                cell: z.string().optional().describe('Only for a Google Sheet: the cell to put the comment on, like Sheet1!B4'),
            },
            annotations: {destructiveHint: false},
        },
        async ({fileId, content, searchText, occurrence, tabId, cell}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {commentId, place} = await addComment(fileId, content, {searchText, occurrence, tabId, cell}, oauth2Client);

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
