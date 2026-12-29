import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getColor, getSlides} from "../../utils/slidesText";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {IFoundSlideObject, ISlideObjectLook, SlideBoxChange} from "../../types/slides";
import {findSlideObject, getElementKind, getLookRequests, getMoveRequests, slideObjectLookSchema} from "../../utils/slidesObjects";

const ORDERS = {front: 'BRING_TO_FRONT', forward: 'BRING_FORWARD', backward: 'SEND_BACKWARD', back: 'SEND_TO_BACK'};

const getBackgroundRequest = (slideId: string, fillColor: string): slides_v1.Schema$Request => ({
    updatePageProperties: {
        objectId: slideId,
        // without a colour the slide gets the background of its theme again
        ...(fillColor.toLowerCase() === 'none'
            ? {pageProperties: {}, fields: 'pageBackgroundFill'}
            : {pageProperties: {pageBackgroundFill: {solidFill: {color: getColor(fillColor)}}}, fields: 'pageBackgroundFill.solidFill.color'}),
    },
});

const updateSlideObject = async (presentationId: string, objectId: string, change: SlideBoxChange, look: ISlideObjectLook, order: keyof typeof ORDERS | undefined, refreshChart: boolean, auth: Auth.OAuth2Client) => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);
    const pages: slides_v1.Schema$Page[] = await getSlides(slides, presentationId);
    const isMoved: boolean = Object.values(change).some((value: number | undefined) => value !== undefined);

    const requests: slides_v1.Schema$Request[] = [];
    if (pages.some((page: slides_v1.Schema$Page) => page.objectId === objectId)) {
        if (!look.fillColor || look.borderColor || look.borderWidth || isMoved || order || refreshChart) throw new Error('For a slide only fillColor can change, which is its background');
        requests.push(getBackgroundRequest(objectId, look.fillColor));
    } else {
        const found: IFoundSlideObject | undefined = findSlideObject(pages.flatMap(({pageElements}: slides_v1.Schema$Page) => pageElements ?? []), objectId);
        if (!found) throw new Error(`There is no object with the ID ${objectId} on any slide`);

        const {element, box, groupId} = found;
        if (groupId && (isMoved || order)) throw new Error(`This object is in a group, so only the whole group \`${groupId}\` can be moved, resized or brought to the front`);
        const kind: string = getElementKind(element);
        if (refreshChart && kind !== 'chart') throw new Error('Only a chart from a Google Sheet can be refreshed');

        if (isMoved) requests.push(...getMoveRequests(element, box, change));
        requests.push(...getLookRequests(objectId, kind, look));
        if (order) requests.push({updatePageElementsZOrder: {pageElementObjectIds: [objectId], operation: ORDERS[order]}});
        if (refreshChart) requests.push({refreshSheetsChart: {objectId}});
    }
    if (requests.length === 0) throw new Error('Give at least one change');

    await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.updateSlideObject,
        {
            description: `Moves or resizes an object on a slide, changes its fill colour or border, or brings it to the front or back. With the ID of a slide, fillColor sets its background. For text use ${tools.setSlideText} and ${tools.styleSlideText}`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                objectId: z.string().describe(`The ID of the object or slide, from ${tools.getPresentationContent}`),
                x: z.number().optional().describe('The new distance from the left in points'),
                y: z.number().optional().describe('The new distance from the top in points'),
                width: z.number().positive().optional().describe('The new width in points. An image, video or chart keeps its shape when only width or height is given'),
                height: z.number().positive().optional().describe('The new height in points'),
                ...slideObjectLookSchema,
                order: z.enum(['front', 'forward', 'backward', 'back']).optional().describe('front puts it on top of everything, back puts it behind everything, forward and backward move it one step'),
                refreshChart: z.boolean().optional().default(false).describe('Set to true to update a chart with the newest numbers from its Google Sheet'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, objectId, x, y, width, height, fillColor, borderColor, borderWidth, order, refreshChart}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                await updateSlideObject(presentationId, objectId, {x, y, width, height}, {fillColor, borderColor, borderWidth}, order, refreshChart, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `\`${objectId}\` updated successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to update slide object: ${error}`), tools.updateSlideObject);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to update slide object ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
