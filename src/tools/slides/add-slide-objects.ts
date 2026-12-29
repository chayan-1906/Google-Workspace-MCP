import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {INewSlideObject} from "../../types/slides";
import {getThemeFont} from "../../utils/slidesTheme";
import {slideTextStyleSchema} from "../../utils/slidesText";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {createObjectId, pickSlideIds} from "../../utils/slides";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getNewObjectRequests, slideObjectLookSchema} from "../../utils/slidesObjects";

const addSlideObjects = async (presentationId: string, slideNumber: number, newObjects: INewSlideObject[], auth: Auth.OAuth2Client): Promise<string[]> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {data} = await slides.presentations.get({
        presentationId,
        fields: 'slides(objectId,slideProperties(masterObjectId)),masters(objectId,pageElements(shape(placeholder,text)))',
    });
    const pages: slides_v1.Schema$Page[] = data.slides ?? [];
    const [slideId]: string[] = pickSlideIds(pages.map(({objectId}: slides_v1.Schema$Page) => objectId ?? ''), [slideNumber]);
    const master: slides_v1.Schema$Page | undefined = data.masters?.find(({objectId}: slides_v1.Schema$Page) => objectId === pages[slideNumber - 1].slideProperties?.masterObjectId);

    const objectIds: string[] = newObjects.map(({type}: INewSlideObject) => createObjectId(type));
    const requests: slides_v1.Schema$Request[] = newObjects.flatMap((newObject: INewSlideObject, i: number) => getNewObjectRequests(
        // shapes and text boxes get the font of the theme from Google, but tables always get Arial
        newObject.type === 'table' ? {...newObject, textStyle: {fontFamily: getThemeFont(master), ...newObject.textStyle}} : newObject,
        objectIds[i],
        slideId,
    ));
    await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});

    return objectIds;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.addSlideObjects,
        {
            description: `Adds text boxes, shapes, images, tables, lines, YouTube videos or charts from a Google Sheet to a slide, one or more in one call. If one is wrong, none are added. Places and sizes are in points from the top left corner, and a normal slide is 720 × 405. Check the result with ${tools.getSlideImage}`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumber: z.number().int().min(1).describe('The number of the slide, starting from 1'),
                objects: z.array(z.object({
                    type: z.enum(['text', 'shape', 'image', 'table', 'line', 'video', 'chart']),
                    x: z.number().optional().describe('The distance from the left. For a line, where it starts'),
                    y: z.number().optional().describe('The distance from the top. For a line, where it starts'),
                    width: z.number().positive().optional().describe('Needed for everything except a line and an image'),
                    height: z.number().positive().optional().describe('Needed for everything except a line, a table and an image'),
                    text: z.string().optional().describe('For text and shape'),
                    textStyle: slideTextStyleSchema.optional().describe('For text, shape and table'),
                    shapeType: z.string().optional().describe('For shape, a Google Slides shape type: RECTANGLE (default), ROUND_RECTANGLE, ELLIPSE, TRIANGLE, DIAMOND, STAR_5, HEART, CLOUD, RIGHT_ARROW, LEFT_ARROW, UP_ARROW, DOWN_ARROW, CHEVRON, WEDGE_RECTANGLE_CALLOUT, etc.'),
                    url: z.string().optional().describe('For image, a direct link to a public PNG, JPEG or GIF. For video, the YouTube address'),
                    data: z.array(z.array(z.string())).min(1).optional().describe('For table, the text of all cells, row by row'),
                    endX: z.number().optional().describe('For line, where it ends'),
                    endY: z.number().optional().describe('For line, where it ends'),
                    arrow: z.enum(['none', 'end', 'start', 'both']).optional().describe('For line, which ends have an arrow'),
                    spreadsheetId: z.string().optional().describe('For chart, the ID of the Google Sheet'),
                    chartId: z.number().int().optional().describe(`For chart, its ID from ${tools.getSpreadsheetInfo}`),
                    ...slideObjectLookSchema,
                })).min(1).describe('The new objects. A later one lies on top of the earlier ones'),
            },
            annotations: {destructiveHint: false},
        },
        async ({presentationId, slideNumber, objects}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const objectIds: string[] = await addSlideObjects(presentationId, slideNumber, objects, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `${objectIds.length} object(s) added to slide ${slideNumber} successfully! ✅\n\n${objectIds.map((objectId: string, i: number) => `• ${objects[i].type} → \`${objectId}\``).join('\n')}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to add slide objects: ${error}`), tools.addSlideObjects);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to add slide objects ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
