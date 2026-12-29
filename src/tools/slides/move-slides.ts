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

const moveSlides = async (presentationId: string, slideNumbers: number[], newPosition: number, auth: Auth.OAuth2Client): Promise<number> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const slideIds: string[] = await getSlideIds(slides, presentationId);
    const movedIds: string[] = pickSlideIds(slideIds, slideNumbers);
    const otherIds: string[] = slideIds.filter((slideId: string) => !movedIds.includes(slideId));
    if (newPosition > otherIds.length + 1) throw new Error(`The new position can be 1 to ${otherIds.length + 1} when ${movedIds.length} of the ${slideIds.length} slide(s) move`);

    // Google counts the place as it is before the move, so this finds the slide that has to come right after the moved ones
    const nextSlideId: string | undefined = otherIds[newPosition - 1];
    await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: [
                {
                    updateSlidesPosition: {
                        slideObjectIds: movedIds,
                        insertionIndex: nextSlideId ? slideIds.indexOf(nextSlideId) : slideIds.length,
                    },
                },
            ],
        },
    });

    return movedIds.length;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.moveSlides,
        {
            description: 'Moves one or more slides to another place in a Google Slides presentation. Several slides stay in their order and end up next to each other',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumbers: z.array(z.number().int().min(1)).min(1).describe('The numbers of the slides to move, starting from 1'),
                newPosition: z.number().int().min(1).describe('The number that the first moved slide has after the move'),
            },
            annotations: {destructiveHint: true},
        },
        async ({presentationId, slideNumbers, newPosition}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const count: number = await moveSlides(presentationId, slideNumbers, newPosition, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `${count} slide(s) moved successfully! ✅\n\nNow at ${count > 1 ? `${newPosition} to ${newPosition + count - 1}` : newPosition}. The numbers of other slides may have changed too`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to move slides: ${error}`), tools.moveSlides);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to move slides ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
