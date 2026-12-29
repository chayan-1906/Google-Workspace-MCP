import {z} from "zod";
import type {Auth, docs_v1} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {getDocTab} from "../../utils/docs";
import {tools} from "../../utils/constants";
import {IDocSegment, IDocTab} from "../../types/docs";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const setSegment = async (docs: docs_v1.Docs, documentId: string, tab: IDocTab, type: 'header' | 'footer', text: string): Promise<string> => {
    const isHeader: boolean = type === 'header';
    const segment: IDocSegment | undefined = (isHeader ? tab.headers : tab.footers).find(({isDefault}: IDocSegment) => isDefault);
    const update = async (requests: docs_v1.Schema$Request[]): Promise<docs_v1.Schema$Response[]> => {
        const {data} = await docs.documents.batchUpdate({documentId, requestBody: {requests}});
        return data.replies ?? [];
    }

    if (!text) {
        if (!segment) return `There is no ${type} to remove`;

        const {segmentId} = segment;
        await update([isHeader ? {deleteHeader: {headerId: segmentId, tabId: tab.tabId}} : {deleteFooter: {footerId: segmentId, tabId: tab.tabId}}]);
        return `🗑️ The ${type} was removed`;
    }

    if (!segment) {
        // the first section of a tab starts at index 0
        const request: docs_v1.Schema$CreateHeaderRequest = {type: 'DEFAULT', sectionBreakLocation: {index: 0, tabId: tab.tabId}};
        const [reply] = await update([isHeader ? {createHeader: request} : {createFooter: request}]);
        const segmentId: string = (reply.createHeader?.headerId ?? reply.createFooter?.footerId)!;
        await update([{insertText: {location: {segmentId, index: 0, tabId: tab.tabId}, text}}]);
        return `✅ The ${type} was added`;
    }

    // the last line break of a header or footer can't be deleted
    const endIndex: number = (segment.content[segment.content.length - 1]?.endIndex ?? 1) - 1;
    const {segmentId} = segment;
    const requests: docs_v1.Schema$Request[] = [{insertText: {location: {segmentId, index: 0, tabId: tab.tabId}, text}}];
    if (endIndex > 0) requests.unshift({deleteContentRange: {range: {segmentId, startIndex: 0, endIndex, tabId: tab.tabId}}});
    await update(requests);
    return `✅ The ${type} was replaced`;
}

const setDocHeaderFooter = async (documentId: string, header: string | undefined, footer: string | undefined, tabId: string | undefined, auth: Auth.OAuth2Client): Promise<string[]> => {
    if (header === undefined && footer === undefined) throw new Error('Give a header, a footer or both');

    const docs = GoogleApiClientFactory.createDocsClient(auth);
    const tab: IDocTab = await getDocTab(docs, documentId, tabId);

    const results: string[] = [];
    if (header !== undefined) results.push(await setSegment(docs, documentId, tab, 'header', header));
    if (footer !== undefined) results.push(await setSegment(docs, documentId, tab, 'footer', footer));
    return results;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.setDocHeaderFooter,
        {
            description: 'Sets the text at the top (header) or bottom (footer) of every page of a Google Docs tab. An old header or footer is replaced completely, also its images and automatic page numbers, and Google has no way to add automatic page numbers here. A first page or section with its own header or footer is not changed',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                header: z.string().optional().describe('The new header text. An empty text removes the header. Leave it out to keep the header as it is'),
                footer: z.string().optional().describe('The new footer text. An empty text removes the footer. Leave it out to keep the footer as it is'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, header, footer, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await setDocHeaderFooter(documentId, header, footer, tabId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: results.join('\n'),
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to set header or footer: ${error}`), tools.setDocHeaderFooter);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to set header or footer ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
