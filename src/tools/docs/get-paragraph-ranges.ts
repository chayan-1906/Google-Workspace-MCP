import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {IParagraphBoundary} from "../../types/docs";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getDocTab, getParagraphElements, getVisibleText} from "../../utils/docs";

// empty paragraphs are skipped and do not get a number
const getParagraphBoundaries = (content: any[]): IParagraphBoundary[] => getParagraphElements(content)
    .map((element: any) => ({element, text: getVisibleText([element]).trim()}))
    .filter(({text}) => text.length > 0)
    .map(({element, text}, index: number) => ({
        paragraphNumber: index + 1,
        startIndex: element.startIndex,
        endIndex: element.canDeleteLineBreak ? element.endIndex : element.endIndex - 1,
        content: text,
    }));

const getParagraphRanges = async (documentId: string, paragraphNumbers: number[], tabId: string | undefined, auth: Auth.OAuth2Client): Promise<{ paragraphs: IParagraphBoundary[]; ranges: { startIndex: number; endIndex: number }[] }> => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const {content} = await getDocTab(docs, documentId, tabId);
    const allParagraphs: IParagraphBoundary[] = getParagraphBoundaries(content);

    const requestedParagraphs = allParagraphs.filter(p => paragraphNumbers.includes(p.paragraphNumber));
    const ranges = requestedParagraphs.map(p => ({startIndex: p.startIndex, endIndex: p.endIndex}));

    return {paragraphs: requestedParagraphs, ranges};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getParagraphRanges,
        {
            description: 'Identifies paragraph boundaries and returns exact ranges for deletion',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                paragraphNumbers: z.array(z.number().min(1)).describe('Array of paragraph numbers to get ranges for (1-based). Empty paragraphs are not counted'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({documentId, paragraphNumbers, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const result = await getParagraphRanges(documentId, paragraphNumbers, tabId, oauth2Client);

                const paragraphInfo = result.paragraphs.map(p =>
                    `${p.paragraphNumber}. [${p.startIndex}:${p.endIndex}] "${p.content.substring(0, 50)}${p.content.length > 50 ? '...' : ''}"`
                ).join('\n');

                const rangesJson = JSON.stringify(result.ranges);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Paragraph ranges identified:\n\n${paragraphInfo}\n\nRanges for deletion: ${rangesJson}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get paragraph ranges: ${error}`), tools.getParagraphRanges);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get paragraph ranges ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
