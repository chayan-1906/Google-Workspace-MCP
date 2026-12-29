import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

// Google answers with the ID of a new object or comment, or with how many texts or shapes were replaced
const getReplyText = (reply: slides_v1.Schema$Response): string => {
    const details: Record<string, any> = Object.values(reply)[0] ?? {};
    const values: Record<string, any> = {...details, commentId: details.commentThread?.commentId};
    return ['objectId', 'commentId', 'occurrencesChanged'].filter((key: string) => values[key] !== undefined).map((key: string) => `${key} \`${values[key]}\``).join(', ');
}

const batchUpdateSlides = async (presentationId: string, requests: Record<string, any>[], auth: Auth.OAuth2Client): Promise<string[]> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);
    const {data} = await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {requests},
    });

    return requests.map((request: Record<string, any>, i: number) => {
        const replyText: string = getReplyText(data.replies?.[i] ?? {});
        return `${i + 1}. ${Object.keys(request)[0]}${replyText ? ` → ${replyText}` : ''}`;
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.batchUpdateSlides,
        {
            description: `Makes several changes in a Google Slides presentation in one call, written as Google Slides API batchUpdate requests. If one request is wrong, none of the changes are made. Use the other slides tools when they can do the job, and this one for many changes at once, or for what they can't do: rows, columns, merged cells and cell colours of a table (insertTableRows, deleteTableColumn, mergeTableCells, updateTableCellProperties), groupObjects, turning an object (updatePageElementTransform), alt text (updatePageElementAltText), line spacing (updateParagraphStyle), replaceImage, skipping a slide (updateSlideProperties), etc.
Get the IDs of slides and objects from ${tools.getPresentationContent}. To use a new object later in the same call, give it your own objectId of 5 to 50 letters, numbers or underscores. deleteObject with the ID of a slide deletes the whole slide.`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                requests: z.array(z.record(z.string(), z.any())).min(1).describe('The batchUpdate requests, made in this order. Example: [{"insertTableRows": {"tableObjectId": "table_1", "cellLocation": {"rowIndex": 2}, "insertBelow": true, "number": 1}}, {"updateSlideProperties": {"objectId": "slide_1", "slideProperties": {"isSkipped": true}, "fields": "isSkipped"}}, {"updatePageElementAltText": {"objectId": "image_1", "description": "Our office"}}]'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, requests}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await batchUpdateSlides(presentationId, requests, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Made ${results.length} change(s) successfully! ✅\n\n${results.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to update slides: ${error}`), tools.batchUpdateSlides);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to update slides ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
