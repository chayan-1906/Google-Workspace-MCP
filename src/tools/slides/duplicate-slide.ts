import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {createSlideId, getSlideIds, pickSlideIds} from "../../utils/slides";

const duplicateSlide = async (presentationId: string, slideNumber: number, auth: Auth.OAuth2Client): Promise<string> => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const [slideId]: string[] = pickSlideIds(await getSlideIds(slides, presentationId), [slideNumber]);
    const newSlideId: string = createSlideId();
    await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: [{duplicateObject: {objectId: slideId, objectIds: {[slideId]: newSlideId}}}],
        },
    });

    return newSlideId;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.duplicateSlide,
        {
            description: 'Copies a slide of a Google Slides presentation with everything on it. The copy comes right after the slide',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumber: z.number().int().min(1).describe('The number of the slide to copy, starting from 1'),
            },
            annotations: {destructiveHint: false},
        },
        async ({presentationId, slideNumber}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const newSlideId: string = await duplicateSlide(presentationId, slideNumber, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Slide ${slideNumber} copied successfully! ✅\n\n📽️ Slide ${slideNumber + 1} → \`${newSlideId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to copy slide: ${error}`), tools.duplicateSlide);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to copy slide ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
