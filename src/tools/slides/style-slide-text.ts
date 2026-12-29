import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {ISlideText, ISlideTextMatch, ISlideTextStyle, ISlideTextTarget} from "../../types/slides";
import {findInSlideText, getPositionedSlideText, getTargetText, slideTextTargetSchema} from "../../utils/slidesText";

const ALIGNMENTS = {left: 'START', center: 'CENTER', right: 'END', justified: 'JUSTIFIED'};

const getColor = (hexColor: string): slides_v1.Schema$OptionalColor => {
    const [red, green, blue]: number[] = [1, 3, 5].map((start: number) => parseInt(hexColor.slice(start, start + 2), 16) / 255);
    return {opaqueColor: {rgbColor: {red, green, blue}}};
}

const getStyleRequests = (place: Omit<ISlideText, 'text'>, textRange: slides_v1.Schema$Range, {fontSize, color, highlightColor, link, alignment, ...simpleStyles}: ISlideTextStyle): slides_v1.Schema$Request[] => {
    const style: slides_v1.Schema$TextStyle = {
        ...simpleStyles,
        ...(fontSize ? {fontSize: {magnitude: fontSize, unit: 'PT'}} : {}),
        ...(color ? {foregroundColor: getColor(color)} : {}),
        ...(highlightColor ? {backgroundColor: getColor(highlightColor)} : {}),
        ...(link ? {link: {url: link}} : {}),
    };
    // an empty link is not in the style but in the fields, which makes Google remove the old link
    const fields: string[] = [...Object.entries(style).filter(([, value]) => value !== undefined).map(([key]) => key), ...(link === '' ? ['link'] : [])];

    return [
        ...(fields.length > 0 ? [{updateTextStyle: {...place, textRange, style, fields: fields.join(',')}}] : []),
        ...(alignment ? [{updateParagraphStyle: {...place, textRange, style: {alignment: ALIGNMENTS[alignment]}, fields: 'alignment'}}] : []),
    ];
}

const styleSlideText = async (presentationId: string, target: ISlideTextTarget, style: ISlideTextStyle, searchText: string | undefined, occurrence: number | undefined, auth: Auth.OAuth2Client): Promise<string> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const slideText: ISlideText = await getTargetText(slides, presentationId, target);
    const {objectId, cellLocation} = slideText;
    if (getPositionedSlideText(slideText.text).length <= 1) throw new Error('There is no text to style yet');

    const allMatches: ISlideTextMatch[] = searchText ? findInSlideText(slideText, searchText, false) : [];
    const matches: ISlideTextMatch[] = occurrence ? allMatches.slice(occurrence - 1, occurrence) : allMatches;
    if (searchText && matches.length === 0) throw new Error(`"${searchText}": found ${allMatches.length} match(es)${occurrence ? `, so there is no number ${occurrence}` : ''}`);

    const textRanges: slides_v1.Schema$Range[] = searchText
        ? matches.map(({startIndex, endIndex}: ISlideTextMatch) => ({type: 'FIXED_RANGE', startIndex, endIndex}))
        : [{type: 'ALL'}];
    const requests: slides_v1.Schema$Request[] = textRanges.flatMap((textRange: slides_v1.Schema$Range) => getStyleRequests({objectId, cellLocation}, textRange, style));
    if (requests.length === 0) throw new Error('Give at least one style');

    await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});
    return searchText ? `${matches.length} of ${allMatches.length} match(es) of "${searchText}"` : 'the whole text';
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i, 'Write the colour like #FF0000');

    server.registerTool(
        tools.styleSlideText,
        {
            description: 'Styles the text of a text box, shape, table cell or the speaker notes in a Google Slides presentation: font, size, colours, bold, italic, underline, link and alignment. Styles the whole text, or only certain words with searchText',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                ...slideTextTargetSchema,
                searchText: z.string().min(1).optional().describe('Style only these words. Every match gets the style, or only one with occurrence'),
                occurrence: z.number().int().min(1).optional().describe('Only with searchText: style only this match, for example 2 for the second one'),
                style: z.object({
                    fontFamily: z.string().optional().describe('The name of the font, like Arial or Roboto'),
                    fontSize: z.number().positive().optional().describe('The size in points'),
                    bold: z.boolean().optional(),
                    italic: z.boolean().optional(),
                    underline: z.boolean().optional(),
                    strikethrough: z.boolean().optional(),
                    color: colorSchema.optional().describe('The colour of the text, like #FF0000'),
                    highlightColor: colorSchema.optional().describe('The colour behind the text, like #FFFF00'),
                    link: z.string().optional().describe('A web address. An empty text removes the link'),
                    alignment: z.enum(['left', 'center', 'right', 'justified']).optional().describe('Always changes whole paragraphs, also with searchText'),
                }).describe('The styles to change. Everything else stays as it is'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, objectId, cell, notesOfSlide, searchText, occurrence, style}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const styledText: string = await styleSlideText(presentationId, {objectId, cell, notesOfSlide}, style, searchText, occurrence, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Style changed for ${styledText} ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to style slide text: ${error}`), tools.styleSlideText);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to style slide text ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
