import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getDocTab, getPositionedText, getWriteControl, SUGGEST_DESCRIPTION} from "../../utils/docs";

const appendDocText = async (documentId: string, text: string, tabId: string | undefined, suggest: boolean, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const {content} = await getDocTab(docs, documentId, tabId);
    // a tab always ends with a paragraph
    const lastParagraph: any = content[content.length - 1];
    const isLastLineEmpty: boolean = getPositionedText(lastParagraph) === '\n';

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: [
                {
                    insertText: {
                        location: {
                            index: lastParagraph.endIndex - 1,
                            tabId,
                        },
                        text: isLastLineEmpty ? text : `\n${text}`,
                    },
                },
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.appendDocText,
        {
            description: 'Appends text content to the end of a tab of a Google Docs document, on a new line',
            inputSchema: {
                documentId: z.string().describe('The ID for the Google Docs document to modify'),
                text: z.string().min(1).describe('The text content to append at the end. It starts on a new line automatically'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: false},
        },
        async ({documentId, text, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await appendDocText(documentId, text, tabId, suggest, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${documentId}* text appended${suggest ? ' as a suggestion' : ' successfully'}! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to append text: ${error}`), tools.appendDocText);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to append text ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
