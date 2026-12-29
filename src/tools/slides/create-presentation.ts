import {z} from "zod";
import type {Auth, slides_v1} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {INewSlide} from "../../types/slides";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {addSpeakerNotes, createSlideId, getNewSlideRequests} from "../../utils/slides";

const createPresentation = async (name: string, newSlides: INewSlide[], parentFolderId: string | undefined, auth: Auth.OAuth2Client) => {
    const drive = GoogleApiClientFactory.createDriveClient(auth);
    const slides = GoogleApiClientFactory.createSlidesClient(auth);

    // made before the file, so that a wrong layout gives an error before anything is created
    const slideIds: string[] = newSlides.map(createSlideId);
    const requests: slides_v1.Schema$Request[] = newSlides.flatMap((slide: INewSlide, i: number) => getNewSlideRequests(slide, slideIds[i]));

    const {data: file} = await drive.files.create({
        requestBody: {name, mimeType: 'application/vnd.google-apps.presentation', parents: parentFolderId ? [parentFolderId] : undefined},
        fields: 'id, webViewLink',
    });
    const presentationId: string = file.id!;

    if (newSlides.length > 0) {
        try {
            // a new presentation already has one empty slide, which is not needed when there are others
            const {data} = await slides.presentations.get({presentationId, fields: 'slides.objectId'});
            const emptySlides: slides_v1.Schema$Request[] = (data.slides ?? []).map(({objectId}: slides_v1.Schema$Page) => ({deleteObject: {objectId}}));

            await slides.presentations.batchUpdate({presentationId, requestBody: {requests: [...requests, ...emptySlides]}});
            await addSpeakerNotes(slides, presentationId, new Map(newSlides.flatMap(({notes}: INewSlide, i: number) => notes ? [[slideIds[i], notes] as const] : [])));
        } catch (error: any) {
            throw new Error(`The presentation \`${presentationId}\` was created, but its slides are not complete: ${error.message}`);
        }
    }

    return {presentationId, url: file.webViewLink!};
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.createPresentation,
        {
            description: 'Creates a new Google Slides presentation, empty or with all its slides, text and speaker notes in one call',
            inputSchema: {
                name: z.string().min(1).describe('The name of the new presentation'),
                parentFolderId: z.string().optional().describe('Optional parent folder ID to create the presentation inside'),
                slides: z.array(z.object({
                    layout: z.enum(['title', 'section', 'content', 'two-columns', 'title-only', 'big-number', 'blank']).optional().describe('title is for the first slide, with the body as the subtitle. section has only a big title, big-number has a number as the title and a text under it. Leave it out to choose the layout by the given text'),
                    title: z.string().optional().describe('The title of the slide'),
                    body: z.string().optional().describe('The text of the slide. Each line is one point of the list, and a line that starts with two spaces is a point inside the one above it. About 6 short lines fit on a slide'),
                    secondBody: z.string().optional().describe('The text of the right column, only for two-columns'),
                    bullets: z.boolean().optional().default(true).describe('Set to false to show the body as normal text instead of a list'),
                    notes: z.string().optional().describe('The speaker notes, which only the speaker sees'),
                })).optional().default([]).describe('The slides in order. Leave it out for an empty presentation'),
            },
            annotations: {destructiveHint: false},
        },
        async ({name, parentFolderId, slides}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const {presentationId, url} = await createPresentation(name, slides, parentFolderId, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Presentation *${name}* with ${slides.length || 1} slide(s) created successfully! ✅\n\n🔗 [Open Presentation](${url})\n🆔 \`${presentationId}\``,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to create presentation: ${error}`), tools.createPresentation);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to create presentation ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
