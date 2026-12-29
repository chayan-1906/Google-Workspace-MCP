import {z} from "zod";
import {strFromU8, strToU8} from "fflate";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {ISlideAnimation, ISlideAnimationTarget, SlideTransition} from "../../types/slides";
import {downloadPowerPoint, flattenElements, getShapeIds, getSlidePath, hasComments, restoreVideosAndCharts, uploadPowerPoint, writeAnimations} from "../../utils/slidesAnimations";

// the numbers of the lines that have text, an empty line would need a click without showing anything
const getLineNumbers = ({shape}: slides_v1.Schema$PageElement): number[] => {
    const text: string = (shape?.text?.textElements ?? []).map(({textRun, autoText}: slides_v1.Schema$TextElement) => textRun?.content ?? autoText?.content ?? '').join('');
    return text.split('\n').flatMap((line: string, i: number) => line.trim() ? [i] : []);
}

const setSlideAnimations = async (presentationId: string, slideNumber: number, animations: ISlideAnimation[] | undefined, transition: SlideTransition | undefined, auth: Auth.OAuth2Client): Promise<{ pictureCount: number; lostCommentPlaces: boolean; }> => {
    if (!animations && !transition) throw new Error('Give animations, a transition or both');

    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const slides = GoogleApiClientFactory.createSlidesClient(auth);
    const {data: presentation} = await slides.presentations.get({presentationId, fields: 'revisionId,slides(objectId,pageElements)'});
    const pages: slides_v1.Schema$Page[] = presentation.slides ?? [];
    const page: slides_v1.Schema$Page | undefined = pages[slideNumber - 1];
    if (!page) throw new Error(`There is no slide ${slideNumber}, the presentation has ${pages.length} slide(s)`);

    const powerPoint: Record<string, Uint8Array> = await downloadPowerPoint(drive, presentationId, auth);
    const slidePath: string = getSlidePath(powerPoint, slideNumber);
    const slideXml: string = strFromU8(powerPoint[slidePath]);
    const shapeIds: Map<string, string> = getShapeIds(slideXml, page);
    const elements: slides_v1.Schema$PageElement[] = flattenElements(page.pageElements ?? []);

    const targets: ISlideAnimationTarget[] | undefined = animations?.map((animation: ISlideAnimation) => {
        const element: slides_v1.Schema$PageElement | undefined = elements.find(({objectId}: slides_v1.Schema$PageElement) => objectId === animation.objectId);
        if (!element) throw new Error(`There is no object with the ID ${animation.objectId} on slide ${slideNumber}`);
        if (element.video || element.sheetsChart) throw new Error(`${animation.objectId} is a ${element.video ? 'video' : 'chart from a Google Sheet'}, which can't have an animation here`);
        if (!page.pageElements?.includes(element)) throw new Error(`${animation.objectId} is in a group, so only the whole group can have an animation`);

        const paragraphs: number[] | undefined = animation.lineByLine ? getLineNumbers(element) : undefined;
        if (paragraphs?.length === 0) throw new Error(`${animation.objectId} has no text, so it can't come line by line`);
        return {animation, shapeId: shapeIds.get(animation.objectId)!, paragraphs};
    });
    powerPoint[slidePath] = strToU8(writeAnimations(slideXml, targets, transition));

    // saving replaces the whole presentation, so it stops when somebody changed something in the meantime
    const {data: current} = await slides.presentations.get({presentationId, fields: 'revisionId'});
    if (current.revisionId !== presentation.revisionId) throw new Error('Somebody changed the presentation just now, so nothing was saved. Try again');

    await uploadPowerPoint(drive, presentationId, powerPoint);
    return {
        pictureCount: await restoreVideosAndCharts(slides, presentationId, pages),
        lostCommentPlaces: hasComments(powerPoint),
    };
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.setSlideAnimations,
        {
            description: `Sets the animations of the objects on one slide of a Google Slides presentation, and how the slide itself comes in. The new list replaces all animations of the slide. Google rebuilds the whole presentation for this: all slides and objects get new IDs, so read them again with ${tools.getPresentationContent} before the next change. Comments stay, but may no longer be attached to their slides and objects. Make all other changes first, and the animations last`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumber: z.number().int().min(1).describe('The number of the slide, starting from 1'),
                animations: z.array(z.object({
                    objectId: z.string().describe(`The ID of the object, from ${tools.getPresentationContent}. Not a video, a chart from a Google Sheet or an object inside a group`),
                    effect: z.enum(['appear', 'fade-in', 'fly-in', 'zoom-in', 'disappear', 'fade-out', 'fly-out', 'zoom-out', 'spin']),
                    start: z.enum(['on-click', 'with-previous', 'after-previous']).optional().default('on-click').describe('When it starts. As the first animation, with-previous and after-previous start by themselves with the slide'),
                    duration: z.number().min(0.1).max(60).optional().default(0.5).describe('How long it takes, in seconds'),
                    direction: z.enum(['left', 'right', 'top', 'bottom']).optional().describe('Only for fly-in and fly-out: the side it comes from or goes to. Without it the left side'),
                    lineByLine: z.boolean().optional().default(false).describe('Set to true to show a text or list one line after the other'),
                })).optional().describe('The animations in the order they play. An empty list removes all of them, and leaving it out keeps them'),
                transition: z.enum(['none', 'fade', 'dissolve', 'slide-from-right', 'slide-from-left']).optional().describe('How this slide replaces the one before. Leave it out to keep it'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, slideNumber, animations, transition}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {pictureCount, lostCommentPlaces} = await setSlideAnimations(presentationId, slideNumber, animations, transition, oauth2Client);
                const results: string[] = [
                    ...(animations ? [animations.length > 0 ? `🎬 ${animations.length} animation(s)` : '🎬 All animations removed'] : []),
                    ...(transition ? [`🎞️ Transition: ${transition}`] : []),
                    ...(pictureCount > 0 ? [`⚠️ ${pictureCount} video(s) or chart(s) became still pictures and could not be put back. The version history of the presentation still has them`] : []),
                    ...(lostCommentPlaces ? ['💬 The comments are still there, but some may no longer be attached to their slides and objects'] : []),
                    'All slides and objects have new IDs now',
                ];

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Slide ${slideNumber} updated successfully! ✅\n\n${results.join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to set slide animations: ${error}`), tools.setSlideAnimations);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to set slide animations ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
