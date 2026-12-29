import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ISlidesTheme} from "../../types/slides";
import {colorSchema} from "../../utils/slidesText";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getThemeColors, getThemeRequests, hasUnreadableText, isReadable} from "../../utils/slidesTheme";

const setSlidesTheme = async (presentationId: string, theme: ISlidesTheme, auth: Auth.OAuth2Client): Promise<string[]> => {
    if (Object.values(theme).every((value: string | string[] | boolean | undefined) => value === undefined)) throw new Error('Give at least one colour or font');

    const slides = GoogleApiClientFactory.createSlidesClient(auth);
    const {data} = await slides.presentations.get({
        presentationId,
        fields: 'masters(objectId,pageProperties(colorScheme),pageElements(objectId,shape(placeholder,text))),layouts(objectId,layoutProperties(masterObjectId),pageProperties(pageBackgroundFill),pageElements(objectId,shape(placeholder,text))),slides(slideProperties(layoutObjectId,masterObjectId),pageProperties(pageBackgroundFill(propertyState)),pageElements)',
    });
    const masters: slides_v1.Schema$Page[] = data.masters ?? [];

    // a presentation can have several themes, for example after slides were copied into it. all of them change, so that they fit together
    const requests: slides_v1.Schema$Request[] = masters.flatMap((master: slides_v1.Schema$Page) => getThemeRequests(
        master,
        (data.layouts ?? []).filter(({layoutProperties}: slides_v1.Schema$Page) => layoutProperties?.masterObjectId === master.objectId),
        theme,
    ));
    if (requests.length === 0) throw new Error('The theme of this presentation has no text that can change');
    await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});

    const {LIGHT1: background, DARK1: text, HYPERLINK: link}: Record<string, string> = getThemeColors(masters[0], theme);
    const {backgroundColor, textColor, titleColor, secondTextColor, accentColors, linkColor, titleFont, boldTitles, bodyFont} = theme;
    const hardToRead: string[] = [textColor, titleColor, secondTextColor, linkColor].filter((color: string | undefined): color is string => !!color && !isReadable(color, background));
    const hasOwnBackground = ({pageProperties}: slides_v1.Schema$Page): boolean => (pageProperties?.pageBackgroundFill?.propertyState ?? 'RENDERED') !== 'INHERIT';
    const ownBackgroundCount: number = (data.slides ?? []).filter(hasOwnBackground).length;
    // only on slides with the new background, for the other ones it is not known what is behind the text
    const unreadableSlides: number[] = backgroundColor || textColor ? (data.slides ?? []).flatMap((slide: slides_v1.Schema$Page, i: number) => {
        const layout: slides_v1.Schema$Page | undefined = data.layouts?.find(({objectId}: slides_v1.Schema$Page) => objectId === slide.slideProperties?.layoutObjectId);
        const master: slides_v1.Schema$Page = masters.find(({objectId}: slides_v1.Schema$Page) => objectId === slide.slideProperties?.masterObjectId) ?? masters[0];
        if (hasOwnBackground(slide) || (layout && hasOwnBackground(layout))) return [];
        return slide.pageElements?.some((element: slides_v1.Schema$PageElement) => hasUnreadableText(element, getThemeColors(master, theme))) ? [i + 1] : [];
    }) : [];
    return [
        ...(backgroundColor || textColor || secondTextColor || titleColor || linkColor ? [`🎨 Background ${background}, text ${text}${titleColor ? `, titles ${titleColor}` : ''}, links ${link}`] : []),
        ...(accentColors ? [`🎨 Main colours ${accentColors.join(', ')}`] : []),
        ...(titleFont || bodyFont ? [`🔤 ${[titleFont && `Titles in ${titleFont}`, bodyFont && `text in ${bodyFont}`].filter(Boolean).join(', ')}`] : []),
        ...(boldTitles === undefined ? [] : [`🔤 Titles are ${boldTitles ? '' : 'not '}bold`]),
        ...(hardToRead.length > 0 ? [`⚠️ ${hardToRead.join(', ')} can be hard to read on the background ${background}`] : []),
        ...(unreadableSlides.length > 0 ? [`⚠️ Slide ${unreadableSlides.join(', ')}: some text has its own colour and can be hard to read now. Check with ${tools.getSlideImage}, and change it with ${tools.styleSlideText}`] : []),
        ...(ownBackgroundCount > 0 ? [`⚠️ ${ownBackgroundCount} slide(s) have their own background, which stays. Check them with ${tools.getSlideImage}, and change it with ${tools.updateSlideObject}`] : []),
    ];
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.setSlidesTheme,
        {
            description: `Gives a whole Google Slides presentation new theme colours and fonts, for example the colours of a brand. All slides that take their look from the theme change, and new slides get it too. Shapes, tables and text boxes that are already there keep their own fonts and colours, so set the theme before adding them. A theme from the Themes panel of Google Slides can't be chosen here. To use such a theme, or the same brand again, copy a presentation that already has it with ${tools.copyDriveFile}`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                backgroundColor: colorSchema.optional().describe('The background of all slides, like #FFFFFF. If the text can\'t be read on it, the text gets a fitting colour too'),
                textColor: colorSchema.optional().describe('The colour of titles and text'),
                secondTextColor: colorSchema.optional().describe('The colour of the text below the titles, when it is not the same as textColor. Without it, it is a little softer than textColor'),
                titleColor: colorSchema.optional().describe('The colour of the titles, when it is not the same as textColor'),
                accentColors: z.array(colorSchema).min(1).max(6).optional().describe('The main colours of the brand, the most important one first. They are the theme colours for shapes and charts'),
                linkColor: colorSchema.optional().describe('The colour of links'),
                titleFont: z.string().min(1).optional().describe('The font of the titles, like Montserrat. Any Google font works'),
                boldTitles: z.boolean().optional().describe('Set to true for bold titles, or to false for thin ones. Leave it out to keep them'),
                bodyFont: z.string().min(1).optional().describe('The font of all other text of the theme'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, ...theme}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await setSlidesTheme(presentationId, theme, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Theme changed successfully! ✅\n\n${results.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to set slides theme: ${error}`), tools.setSlidesTheme);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to set slides theme ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
