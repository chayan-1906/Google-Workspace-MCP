import {z} from "zod";
import type {Auth, slides_v1} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getElementText, getSlideText, toPoints} from "../../utils/slides";

const getPresentationContent = async (presentationId: string, slideNumbers: number[] | undefined, showPositions: boolean, auth: Auth.OAuth2Client): Promise<string> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {data} = await slides.presentations.get({
        presentationId,
        fields: 'title,pageSize,slides(objectId,pageElements,slideProperties(layoutObjectId,isSkipped,notesPage(notesProperties,pageElements(objectId,shape(text))))),layouts(objectId,layoutProperties(name))',
    });

    const allSlides: slides_v1.Schema$Page[] = data.slides ?? [];
    const wrongNumber: number | undefined = slideNumbers?.find((slideNumber: number) => slideNumber > allSlides.length);
    if (wrongNumber) throw new Error(`There is no slide ${wrongNumber}, the presentation has ${allSlides.length} slide(s)`);

    const layoutNames: Map<string, string> = new Map((data.layouts ?? []).map(({objectId, layoutProperties}: slides_v1.Schema$Page) => [objectId ?? '', layoutProperties?.name ?? ''] as const));
    const slideTexts: string[] = allSlides.flatMap((slide: slides_v1.Schema$Page, i: number) => {
        if (slideNumbers && !slideNumbers.includes(i + 1)) return [];

        const {layoutObjectId, isSkipped, notesPage} = slide.slideProperties ?? {};
        const layoutName: string | undefined = layoutNames.get(layoutObjectId ?? '');
        const elements: string[] = (slide.pageElements ?? []).map((element: slides_v1.Schema$PageElement) => getElementText(element, showPositions)).filter(Boolean);
        const notes: string = getSlideText(notesPage?.pageElements?.find(({objectId}: slides_v1.Schema$PageElement) => objectId === notesPage.notesProperties?.speakerNotesObjectId)?.shape?.text);

        return [[
            `📽️ Slide ${i + 1} → \`${slide.objectId}\`${layoutName ? `, layout ${layoutName}` : ''}${isSkipped ? ', skipped when presenting' : ''}`,
            elements.join('\n') || '[Slide is empty]',
            ...(notes ? [`📝 Notes: ${notes}`] : []),
        ].join('\n')];
    });

    return `**${data.title}**, ${allSlides.length} slide(s), ${toPoints(data.pageSize?.width)} × ${toPoints(data.pageSize?.height)} points\n\n${slideTexts.join('\n\n')}`;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getPresentationContent,
        {
            description: `Reads the slides of a Google Slides presentation: the text, lists, links, tables and speaker notes, and the images, videos and charts, each with its ID. To see how a slide looks, use ${tools.getSlideImage}`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumbers: z.array(z.number().int().min(1)).min(1).optional().describe('Read only these slides, for example [1, 5]. Leave it out to read all slides'),
                showPositions: z.boolean().optional().default(false).describe('Also show the place and size of each object in points, measured from the top left corner of the slide. Lines and arrows are only listed with this'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({presentationId, slideNumbers, showPositions}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const text: string = await getPresentationContent(presentationId, slideNumbers, showPositions, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get presentation content: ${error}`), tools.getPresentationContent);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get presentation content ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
