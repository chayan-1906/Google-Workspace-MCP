import {z} from "zod";
import {strFromU8} from "fflate";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {downloadPowerPoint, flattenElements, getShapeIds, getSlidePath, readAnimations, readTransition} from "../../utils/slidesAnimations";

const getSlideAnimations = async (presentationId: string, auth: Auth.OAuth2Client): Promise<string[]> => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {data} = await slides.presentations.get({presentationId, fields: 'slides(objectId,pageElements(objectId,elementGroup,video(id)))'});
    const powerPoint: Record<string, Uint8Array> = await downloadPowerPoint(drive, presentationId, auth);

    return (data.slides ?? []).map((page: slides_v1.Schema$Page, i: number) => {
        const slideXml: string = strFromU8(powerPoint[getSlidePath(powerPoint, i + 1)]);
        const objectIds: Map<string, string> = new Map([...getShapeIds(slideXml, page)].map(([objectId, shapeId]) => [shapeId, objectId] as const));
        const videoIds: Set<string> = new Set(flattenElements(page.pageElements ?? []).filter(({video}: slides_v1.Schema$PageElement) => video).map(({objectId}: slides_v1.Schema$PageElement) => objectId ?? ''));
        const animations: string[] = readAnimations(slideXml, objectIds, videoIds);
        return `📽️ Slide ${i + 1}, transition: ${readTransition(slideXml)}\n${animations.join('\n') || 'No animations'}`;
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getSlideAnimations,
        {
            description: 'Lists the animations and the transition of each slide of a Google Slides presentation, in the order they play',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({presentationId}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const slideTexts: string[] = await getSlideAnimations(presentationId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: slideTexts.join('\n\n'),
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get slide animations: ${error}`), tools.getSlideAnimations);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get slide animations ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
