import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getWriteControl, SUGGEST_DESCRIPTION} from "../../utils/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const removeAllFormattingDoc = async (documentId: string, startIndex: number, endIndex: number, suggest: boolean, auth: Auth.OAuth2Client, tabId?: string) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const requests: any[] = [];
    const range = {startIndex, endIndex, tabId};

    // Remove bullets/numbering first, because Google adds an indent when it removes them
    requests.push({
        deleteParagraphBullets: {range},
    });

    // a field that is listed in fields but has no value goes back to the normal style of the Doc
    // Remove paragraph formatting
    requests.push({
        updateParagraphStyle: {
            range,
            paragraphStyle: {
                namedStyleType: 'NORMAL_TEXT',
                direction: 'LEFT_TO_RIGHT',
            },
            fields: 'namedStyleType,direction,alignment,lineSpacing,spaceAbove,spaceBelow,indentFirstLine,indentStart,indentEnd',
        },
    });

    // Remove text formatting
    requests.push({
        updateTextStyle: {
            range,
            textStyle: {},
            fields: 'bold,italic,underline,strikethrough,smallCaps,baselineOffset,backgroundColor,foregroundColor,fontSize,weightedFontFamily',
        },
    });

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests,
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.removeAllFormattingDoc,
        {
            description: 'Removes all text and paragraph formatting from a range in a Google Doc',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Doc'),
                startIndex: z.number().describe('Start index of text range (0-based, inclusive)'),
                endIndex: z.number().describe('End index of text range (0-based, exclusive)'),
                tabId: z.string().optional().describe('Tab ID if document has multiple tabs'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, startIndex, endIndex, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await removeAllFormattingDoc(documentId, startIndex, endIndex, suggest, oauth2Client, tabId);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `All formatting removed${suggest ? ' as a suggestion' : ' successfully'}! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to remove formatting: ${error}`), tools.removeAllFormattingDoc);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to remove formatting ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
