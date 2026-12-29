import {z} from "zod";
import {OAuth2Client} from 'googleapis-common';
import type {Auth, slides_v1} from 'googleapis';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getSlides} from "../../utils/slidesText";
import {findSlideObject} from "../../utils/slidesObjects";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteSlideObjects = async (presentationId: string, objectIds: string[], auth: Auth.OAuth2Client): Promise<number> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    // Google would also delete a whole slide with the same request, so every ID has to be an object on a slide
    const elements: slides_v1.Schema$PageElement[] = (await getSlides(slides, presentationId)).flatMap(({pageElements}: slides_v1.Schema$Page) => pageElements ?? []);
    const uniqueIds: string[] = [...new Set(objectIds)];
    const wrongIds: string[] = uniqueIds.filter((objectId: string) => !findSlideObject(elements, objectId));
    if (wrongIds.length > 0) throw new Error(`There is no object with the ID ${wrongIds.join(', ')} on any slide, so nothing was deleted`);

    await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: uniqueIds.map((objectId: string) => ({deleteObject: {objectId}})),
        },
    });
    return uniqueIds.length;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteSlideObjects,
        {
            description: `Deletes text boxes, shapes, images, tables or other objects from the slides of a Google Slides presentation. To delete whole slides use ${tools.deleteSlides}`,
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                objectIds: z.array(z.string()).min(1).describe(`The IDs of the objects, from ${tools.getPresentationContent}`),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, objectIds}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const count: number = await deleteSlideObjects(presentationId, objectIds, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `${count} object(s) deleted successfully! ✅`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete slide objects: ${error}`), tools.deleteSlideObjects);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete slide objects ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
