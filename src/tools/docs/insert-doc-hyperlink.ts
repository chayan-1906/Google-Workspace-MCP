import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ITextMatch} from "../../types/docs";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {findTextInContent, getDocTab} from "../../utils/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const findTextInDoc = async (documentId: string, searchText: string, tabId: string | undefined, auth: Auth.OAuth2Client): Promise<ITextMatch[]> => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const {content} = await getDocTab(docs, documentId, tabId);

    return findTextInContent(content, searchText, false);
}

const insertLinksInDoc = async (documentId: string, url: string, ranges: { startIndex: number; endIndex: number }[], tabId: string | undefined, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            requests: ranges.map(({startIndex, endIndex}) => ({
                updateTextStyle: {
                    range: {
                        startIndex,
                        endIndex,
                        tabId,
                    },
                    textStyle: {
                        link: {
                            url: url
                        }
                    },
                    fields: 'link'
                }
            })),
        }
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.insertDocHyperlink,
        {
            description: 'Adds a hyperlink to existing text in a Google Docs document. Links ALL occurrences of searchText or specific range',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                url: z.string().describe('The URL to link to'),
                startIndex: z.number().optional().describe('The start index of the text to link (0-based, inclusive)'),
                endIndex: z.number().optional().describe('The end index of the text to link (0-based, exclusive)'),
                searchText: z.string().optional().describe('Text to search for - links ALL occurrences found'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, url, startIndex, endIndex, searchText, tabId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                if (searchText) {
                    const matches = await findTextInDoc(documentId, searchText, tabId, oauth2Client);

                    if (matches.length === 0) {
                        return {
                            content: [
                                {
                                    type: 'text',
                                    text: `Text "${searchText}" not found ❌`,
                                },
                            ],
                        };
                    }

                    await insertLinksInDoc(documentId, url, matches, tabId, oauth2Client);

                    return {
                        content: [
                            {
                                type: 'text',
                                text: `${matches.length} occurrence(s) of "${searchText}" linked ✅`,
                            },
                        ],
                    };
                }

                if (startIndex !== undefined && endIndex !== undefined) {
                    await insertLinksInDoc(documentId, url, [{startIndex, endIndex}], tabId, oauth2Client);
                    return {
                        content: [
                            {
                                type: 'text',
                                text: `Range [${startIndex}:${endIndex}] linked ✅`,
                            },
                        ],
                    };
                }

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Provide startIndex/endIndex or searchText ❌`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to insert link: ${error}`), tools.insertDocHyperlink);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to insert link ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
