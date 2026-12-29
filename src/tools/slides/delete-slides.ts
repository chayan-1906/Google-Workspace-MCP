import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getSlideIds, pickSlideIds} from "../../utils/slides";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const deleteSlides = async (presentationId: string, slideNumbers: number[], auth: Auth.OAuth2Client) => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const slideIds: string[] = await getSlideIds(slides, presentationId);
    const deletedIds: string[] = pickSlideIds(slideIds, slideNumbers);
    await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: deletedIds.map((objectId: string) => ({deleteObject: {objectId}})),
        },
    });

    return {deletedCount: deletedIds.length, leftCount: slideIds.length - deletedIds.length};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.deleteSlides,
        {
            description: 'Deletes one or more slides from a Google Slides presentation. They do not go to the trash, and only come back when a person restores an old version of the presentation in Google Slides',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumbers: z.array(z.number().int().min(1)).min(1).describe('The numbers of the slides to delete, starting from 1, as they are before anything is deleted'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, slideNumbers}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {deletedCount, leftCount} = await deleteSlides(presentationId, slideNumbers, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `${deletedCount} slide(s) deleted successfully! ✅\n\n${leftCount} slide(s) left. The slides after a deleted one have new numbers now`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to delete slides: ${error}`), tools.deleteSlides);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to delete slides ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
