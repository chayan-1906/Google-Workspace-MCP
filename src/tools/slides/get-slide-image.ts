import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

// AI apps refuse very big answers
const MAX_IMAGE_BYTES = 700 * 1024;

const getSlideImage = async (presentationId: string, slideNumber: number, isLarge: boolean, auth: Auth.OAuth2Client) => {
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    const {data} = await slides.presentations.get({presentationId, fields: 'slides(objectId)'});
    const pageObjectId: string | null | undefined = data.slides?.[slideNumber - 1]?.objectId;
    if (!pageObjectId) throw new Error(`There is no slide ${slideNumber}, the presentation has ${data.slides?.length ?? 0} slide(s)`);

    const download = async (thumbnailSize: 'MEDIUM' | 'LARGE'): Promise<Buffer> => {
        const {data: thumbnail} = await slides.presentations.pages.getThumbnail({
            presentationId,
            pageObjectId,
            'thumbnailProperties.mimeType': 'PNG',
            'thumbnailProperties.thumbnailSize': thumbnailSize,
        });
        const response: Response = await fetch(thumbnail.contentUrl!);
        if (!response.ok) throw new Error(`Google did not give the image (${response.status})`);
        return Buffer.from(await response.arrayBuffer());
    };

    const largeImage: Buffer | undefined = isLarge ? await download('LARGE') : undefined;
    const isTooBig: boolean = !!largeImage && largeImage.length > MAX_IMAGE_BYTES;
    const image: Buffer = largeImage && !isTooBig ? largeImage : await download('MEDIUM');
    return {image: image.toString('base64'), isTooBig, slideCount: data.slides!.length};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.getSlideImage,
        {
            description: 'Shows one slide of a Google Slides presentation as an image. Use it after changing a slide, to check that the text fits and nothing overlaps. Animations are not shown',
            inputSchema: {
                presentationId: z.string().describe('The ID of the Google Slides presentation'),
                slideNumber: z.number().int().min(1).describe('The number of the slide, starting from 1'),
                large: z.boolean().optional().default(false).describe('Set to true for a bigger image, to read very small text'),
            },
            annotations: {readOnlyHint: true},
        },
        async ({presentationId, slideNumber, large}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {image, isTooBig, slideCount} = await getSlideImage(presentationId, slideNumber, large, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Slide ${slideNumber} of ${slideCount} ✅${isTooBig ? '\n\nThe large image is too big, so this is the normal size' : ''}`,
                        },
                        {
                            type: 'image',
                            data: image,
                            mimeType: 'image/png',
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to get slide image: ${error}`), tools.getSlideImage);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to get slide image ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
