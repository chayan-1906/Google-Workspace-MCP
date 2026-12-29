import {z} from "zod";
import type {Auth, slides_v1} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getLayoutPicker} from "../../utils/slidesLayouts";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {IDeckLayout, INewSlide, SlideLayout} from "../../types/slides";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {addSpeakerNotes, createSlideId, getLayoutName, getNewSlideRequests, newSlideSchema} from "../../utils/slides";

const addSlides = async (presentationId: string, newSlides: INewSlide[], position: number | undefined, auth: Auth.OAuth2Client): Promise<string[]> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {data: presentation} = await slides.presentations.get({
        presentationId,
        fields: 'pageSize,slides(objectId,slideProperties(layoutObjectId,masterObjectId)),layouts(objectId,layoutProperties,pageElements(transform,shape(placeholder),image(placeholder)))',
    });
    const slideCount: number = presentation.slides?.length ?? 0;
    const firstNumber: number = position ?? slideCount + 1;
    if (firstNumber > slideCount + 1) throw new Error(`The position can be 1 to ${slideCount + 1}, the presentation has ${slideCount} slide(s)`);

    const pickLayout: (layoutName: SlideLayout) => IDeckLayout = getLayoutPicker(presentation, firstNumber - 1);
    const slideIds: string[] = newSlides.map(createSlideId);
    const requests: slides_v1.Schema$Request[] = newSlides.flatMap((slide: INewSlide, i: number) => getNewSlideRequests(slide, slideIds[i], firstNumber - 1 + i, pickLayout));
    await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});

    try {
        await addSpeakerNotes(slides, presentationId, new Map(newSlides.flatMap(({notes}: INewSlide, i: number) => notes ? [[slideIds[i], notes] as const] : [])));
    } catch (error: any) {
        throw new Error(`The slides were added, but without their notes: ${error.message}`);
    }

    return slideIds.map((slideId: string, i: number) => {
        const hasTextBoxes: boolean = !!pickLayout(getLayoutName(newSlides[i])).textBoxes;
        return `📽️ Slide ${firstNumber + i} → \`${slideId}\`${hasTextBoxes ? ` (the theme has no layout for it, so it has normal text boxes. Check it with ${tools.getSlideImage})` : ''}`;
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.addSlides,
        {
            description: 'Adds one or more new slides with text and speaker notes to a Google Slides presentation, in the theme of the slide before them',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slides: z.array(newSlideSchema).min(1).describe('The new slides in order'),
                position: z.number().int().min(1).optional().describe('The number that the first new slide gets, for example 3 to put it after slide 2. Leave it out to add the slides at the end'),
            },
            annotations: {destructiveHint: false},
        },
        async ({presentationId, slides, position}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const newSlides: string[] = await addSlides(presentationId, slides, position, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `${newSlides.length} slide(s) added successfully! ✅\n\n${newSlides.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to add slides: ${error}`), tools.addSlides);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to add slides ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
