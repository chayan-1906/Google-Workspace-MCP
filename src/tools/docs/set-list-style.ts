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

const setListStyle = async (documentId: string, startIndex: number, endIndex: number, listType: string, suggest: boolean, auth: Auth.OAuth2Client, tabId?: string) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const requests: any[] = [];

    if (listType === 'NONE') {
        requests.push({
            deleteParagraphBullets: {
                range: {
                    startIndex,
                    endIndex,
                    tabId,
                },
            },
        });
    } else {
        requests.push({
            createParagraphBullets: {
                range: {
                    startIndex,
                    endIndex,
                    tabId,
                },
                bulletPreset: listType,
            },
        });
    }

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
        tools.setListStyle,
        {
            description: 'Applies list formatting (bullets or numbering) to a range of text in a Google Doc',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Doc'),
                startIndex: z.number().describe('Start index of text range (0-based, inclusive)'),
                endIndex: z.number().describe('End index of text range (0-based, exclusive)'),
                listType: z.enum(['BULLET_DISC_CIRCLE_SQUARE', 'BULLET_DIAMONDX_ARROW3D_SQUARE', 'BULLET_CHECKBOX', 'BULLET_ARROW_DIAMOND_DISC', 'NUMBERED_DECIMAL_ALPHA_ROMAN', 'NUMBERED_DECIMAL_ALPHA_ROMAN_PARENS', 'NUMBERED_DECIMAL_NESTED', 'NUMBERED_UPPERALPHA_ALPHA_ROMAN', 'NUMBERED_UPPERROMAN_UPPERALPHA_DECIMAL', 'NONE']).describe('List style preset to apply, or NONE to remove list formatting'),
                tabId: z.string().optional().describe('Tab ID if document has multiple tabs'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, startIndex, endIndex, listType, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await setListStyle(documentId, startIndex, endIndex, listType, suggest, oauth2Client, tabId);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `List style applied${suggest ? ' as a suggestion' : ' successfully'}! ✅\n\n📄 Document: \`${documentId}\`\n📍 Range: ${startIndex}-${endIndex}\n🎨 Style: ${listType}${tabId ? `\n📑 Tab: ${tabId}` : ''}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to set list style: ${error}`), tools.setListStyle);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to set list style ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
