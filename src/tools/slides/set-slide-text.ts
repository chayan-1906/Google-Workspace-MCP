import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ISlideTextTarget} from "../../types/slides";
import {BULLET_PRESET, getListText} from "../../utils/slides";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getPositionedSlideText, getTargetText, slideTextTargetSchema} from "../../utils/slidesText";

const setSlideText = async (presentationId: string, target: ISlideTextTarget, newText: string, append: boolean, bullets: boolean | undefined, auth: Auth.OAuth2Client) => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {objectId, cellLocation, text: oldText} = await getTargetText(slides, presentationId, target);
    const wasList: boolean = (oldText?.textElements ?? []).some(({paragraphMarker}: slides_v1.Schema$TextElement) => paragraphMarker?.bullet);
    const isList: boolean = bullets ?? wasList;
    const text: string = isList ? getListText(newText) : newText;
    // without the line break that Google always has at the end
    const oldLength: number = Math.max(getPositionedSlideText(oldText).length - 1, 0);
    const place = {objectId, cellLocation};
    const requests: slides_v1.Schema$Request[] = [];

    // Google only makes points inside points for lines that are not in a list yet, so an old list is taken away first
    if (append) {
        const lineBreak: string = oldLength > 0 ? '\n' : '';
        const textRange: slides_v1.Schema$Range = {type: 'FIXED_RANGE', startIndex: oldLength + lineBreak.length, endIndex: oldLength + lineBreak.length + text.length};
        requests.push({insertText: {...place, insertionIndex: oldLength, text: `${lineBreak}${text}`}});
        if (wasList) requests.push({deleteParagraphBullets: {...place, textRange}});
        if (isList) requests.push({createParagraphBullets: {...place, textRange, bulletPreset: BULLET_PRESET}});
    } else {
        const textRange: slides_v1.Schema$Range = {type: 'ALL'};
        if (wasList) requests.push({deleteParagraphBullets: {...place, textRange}});
        if (oldLength > 0) requests.push({deleteText: {...place, textRange}});
        if (text) requests.push({insertText: {...place, insertionIndex: 0, text}});
        if (text && isList) requests.push({createParagraphBullets: {...place, textRange, bulletPreset: BULLET_PRESET}});
    }

    if (requests.length > 0) await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.setSlideText,
        {
            description: `Changes the text of a text box, shape, table cell or the speaker notes in a Google Slides presentation. The new text keeps the style of the old one. To change only some words, use ${tools.findAndReplaceSlides}`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                ...slideTextTargetSchema,
                text: z.string().describe('The new text. In a list each line is one point, and a line that starts with two spaces is a point inside the one above it. An empty text clears the old one'),
                append: z.boolean().optional().default(false).describe('Set to true to add the text as new lines after the old text, instead of replacing it'),
                bullets: z.boolean().optional().describe('true makes a list, false makes normal text. Leave it out to keep it like the old text'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, objectId, cell, notesOfSlide, text, append, bullets}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await setSlideText(presentationId, {objectId, cell, notesOfSlide}, text, append, bullets, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Text ${append ? 'added' : 'changed'} successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to set slide text: ${error}`), tools.setSlideText);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to set slide text ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
