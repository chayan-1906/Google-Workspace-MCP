import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ITextReplacement} from "../../types/docs";
import {getSlideIds, pickSlideIds} from "../../utils/slides";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {ISlideText, ISlideTextMatch} from "../../types/slides";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {findInSlideText, getSlides, getSlideTexts} from "../../utils/slidesText";

const replaceAll = async (slides: slides_v1.Slides, presentationId: string, {searchText, replaceText, caseSensitive}: ITextReplacement, slideIds: string[] | undefined): Promise<string> => {
    const {data} = await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: [{replaceAllText: {containsText: {text: searchText, matchCase: caseSensitive}, replaceText, pageObjectIds: slideIds}}],
        },
    });

    const count: number = data.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0;
    return count > 0 ? `✅ "${searchText}" → "${replaceText}": ${count} replaced` : `⚠️ "${searchText}": not found, nothing changed`;
}

// Google can't replace only one match, so this finds its position first
const replaceOccurrence = async (slides: slides_v1.Slides, presentationId: string, {searchText, replaceText, caseSensitive}: ITextReplacement, occurrence: number, slideIds: string[] | undefined): Promise<string> => {
    const pages: slides_v1.Schema$Page[] = (await getSlides(slides, presentationId)).filter(({objectId}: slides_v1.Schema$Page) => !slideIds || slideIds.includes(objectId ?? ''));
    const matches: ISlideTextMatch[] = pages.flatMap(({pageElements}: slides_v1.Schema$Page) => getSlideTexts(pageElements ?? []))
        .flatMap((slideText: ISlideText) => findInSlideText(slideText, searchText, caseSensitive));

    const found: ISlideTextMatch | undefined = matches[occurrence - 1];
    if (!found) return `⚠️ "${searchText}": found only ${matches.length} match(es), so there is no number ${occurrence}, nothing changed`;

    const {objectId, cellLocation, startIndex, endIndex, match, style} = found;
    const requests: slides_v1.Schema$Request[] = [];
    if (replaceText) {
        // the new text goes in right after the old one, before that is deleted, so that it gets the same style
        requests.push({insertText: {objectId, cellLocation, insertionIndex: endIndex, text: replaceText}});
        // when the old text is a link, Google gives the new text neither the link nor the other styles
        if (style?.link) {
            const textRange: slides_v1.Schema$Range = {type: 'FIXED_RANGE', startIndex: endIndex, endIndex: endIndex + replaceText.length};
            requests.push({updateTextStyle: {objectId, cellLocation, textRange, style, fields: Object.keys(style).join(',')}});
        }
    }
    requests.push({deleteText: {objectId, cellLocation, textRange: {type: 'FIXED_RANGE', startIndex, endIndex}}});

    await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});
    return `✅ "${match}" → "${replaceText}": number ${occurrence} of ${matches.length} replaced`;
}

const findAndReplaceSlides = async (presentationId: string, replacements: ITextReplacement[], slideNumbers: number[] | undefined, auth: Auth.OAuth2Client): Promise<string[]> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);
    const slideIds: string[] | undefined = slideNumbers && pickSlideIds(await getSlideIds(slides, presentationId), slideNumbers);

    const results: string[] = [];
    // one after the other, because each replacement can move the text that the next one looks for
    for (const replacement of replacements) {
        try {
            results.push(replacement.occurrence
                ? await replaceOccurrence(slides, presentationId, replacement, replacement.occurrence, slideIds)
                : await replaceAll(slides, presentationId, replacement, slideIds));
        } catch (error: any) {
            // the earlier replacements are already made, so the answer has to show them too
            results.push(`❌ "${replacement.searchText}": ${error.message}`);
        }
    }
    return results;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.findAndReplaceSlides,
        {
            description: 'Finds and replaces text in a Google Slides presentation. Replaces every match, or only one of them when occurrence is given',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                replacements: z.array(z.object({
                    searchText: z.string().min(1).describe('Text to search for'),
                    replaceText: z.string().describe('The new text. An empty text deletes the found text'),
                    caseSensitive: z.boolean().optional().default(false).describe('Whether capital letters must match'),
                    occurrence: z.number().int().min(1).optional().describe('Replace only this match, for example 3 for the third one. Counts slide by slide, without the speaker notes. Leave it out to replace every match'),
                })).min(1).describe('The replacements, made one after the other. A later one also sees the changes of the earlier ones'),
                slideNumbers: z.array(z.number().int().min(1)).min(1).optional().describe('Replace only on these slides, without their speaker notes. Leave it out for all slides, and then also the notes'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, replacements, slideNumbers}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await findAndReplaceSlides(presentationId, replacements, slideNumbers, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: results.join('\n'),
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to find and replace text: ${error}`), tools.findAndReplaceSlides);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to find and replace text ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
