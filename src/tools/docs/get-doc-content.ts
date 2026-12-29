import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {IDocSegment, IDocTab} from "../../types/docs";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getDocTab, getDocTabs, getVisibleText} from "../../utils/docs";

const getSegmentsText = (label: string, segments: IDocSegment[]): string => segments
    .map((segment: IDocSegment) => getVisibleText(segment.content).trim())
    .filter(Boolean)
    .map((text: string) => `[${label}] ${text}\n\n`)
    .join('');

const getDocContent = async (documentId: string, tabId: string | undefined, auth: Auth.OAuth2Client): Promise<string> => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const tabs: IDocTab[] = tabId ? [await getDocTab(docs, documentId, tabId)] : await getDocTabs(docs, documentId);

    return tabs
        .map((tab: IDocTab) => `📑 ${'↳ '.repeat(tab.nestingLevel)}${tab.title} → \`${tab.tabId}\`\n\n${getSegmentsText('Header', tab.headers)}${getSegmentsText('Footer', tab.footers)}${getVisibleText(tab.content).trim() || '[Tab is empty]'}`)
        .join('\n\n');
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getDocContent,
        {
            description: 'Retrieves the plain text of all tabs of a Google Docs document, with the title and ID of each tab and the start and end position of each table. Includes tabs inside other tabs, headers, footers, tables, dates, people and links to files',
            inputSchema: {
                documentId: z.string().describe('The ID for the Google Docs document to retrieve content from'),
                tabId: z.string().optional().describe('Read only the tab with this ID. Leave it out to read all tabs'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({documentId, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const text = await getDocContent(documentId, tabId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${documentId}* content retrieved successfully! ✅\n\n${text}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get document content: ${error}`), tools.getDocContent);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get document content ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
