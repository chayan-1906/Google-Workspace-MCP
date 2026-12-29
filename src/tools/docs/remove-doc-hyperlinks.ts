import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {ITextMatch} from "../../types/docs";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {getDocTab, getParagraphElements, getWriteControl, SUGGEST_DESCRIPTION} from "../../utils/docs";

const findLinksInContent = (content: any[]): ITextMatch[] => getParagraphElements(content).flatMap((element: any) => {
    const links: (ITextMatch & { target: string })[] = [];

    for (const part of element.paragraph.elements ?? []) {
        if (!part.textRun?.textStyle?.link) {
            continue;
        }

        const target: string = JSON.stringify(part.textRun.textStyle.link);
        const previousLink = links[links.length - 1];
        // a link that is partly bold or coloured comes in several parts, but it is one link
        if (previousLink?.target === target && previousLink.endIndex === part.startIndex) {
            previousLink.endIndex = part.endIndex;
            previousLink.text += part.textRun.content;
        } else {
            links.push({startIndex: part.startIndex, endIndex: part.endIndex, text: part.textRun.content, target});
        }
    }

    return links;
});

const removeDocHyperlinks = async (documentId: string, suggest: boolean, auth: Auth.OAuth2Client, searchText?: string, occurrence?: number, tabId?: string) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const {content} = await getDocTab(docs, documentId, tabId);
    const matchingLinks: ITextMatch[] = findLinksInContent(content)
        .filter((link: ITextMatch) => !searchText || link.text.toLowerCase().includes(searchText.toLowerCase()));

    if (matchingLinks.length === 0) {
        throw new Error(searchText ?
            `No hyperlinks found containing text "${searchText}"` :
            'No hyperlinks found in this tab'
        );
    }

    if (occurrence && occurrence > matchingLinks.length) {
        throw new Error(`Only ${matchingLinks.length} hyperlink(s) found containing "${searchText}", but you requested occurrence ${occurrence}`);
    }

    const linksToRemove: ITextMatch[] = occurrence ? [matchingLinks[occurrence - 1]] : matchingLinks;

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: linksToRemove.map((link: ITextMatch) => ({
                updateTextStyle: {
                    range: {
                        startIndex: link.startIndex,
                        endIndex: link.endIndex,
                        tabId,
                    },
                    // a field that is listed in fields but has no value here is removed
                    textStyle: {},
                    fields: 'link',
                },
            })),
        },
    });

    return {
        removedCount: linksToRemove.length,
        links: linksToRemove.map(link => ({
            text: link.text.trim(),
            startIndex: link.startIndex,
            endIndex: link.endIndex,
        })),
    };
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.removeDocHyperlinks,
        {
            description: 'Removes hyperlinks from text in a Google Docs document. Can remove all hyperlinks or only those containing specific text',
            inputSchema: {
                documentId: z.string().describe('The ID for the Google Docs document to modify'),
                searchText: z.string().optional().describe('Optional text to search for. Only hyperlinks containing this text will be removed. If not provided, you must set removeAll to true.'),
                removeAll: z.boolean().optional().default(false).describe('Set to true to remove all hyperlinks in the tab. Required if searchText is not provided.'),
                occurrence: z.number().min(1).optional().describe('Optional: Which occurrence of the searchText to remove (1-based). If not provided, removes all occurrences of searchText.'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use the first tab'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, searchText, removeAll, occurrence, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            // Validation: either searchText or removeAll must be provided
            if (!searchText && !removeAll) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Please provide either 'searchText' to remove specific hyperlinks or set 'removeAll' to true to remove all hyperlinks ❌`,
                        },
                    ],
                };
            }

            // Validation: occurrence can only be used with searchText
            if (occurrence && !searchText) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: `The 'occurrence' parameter can only be used together with 'searchText' ❌`,
                        },
                    ],
                };
            }

            try {
                const result = await removeDocHyperlinks(documentId, suggest, oauth2Client, searchText, occurrence, tabId);

                const linksList = result.links.map((link, index) =>
                    `${index + 1}. "${link.text}" (position ${link.startIndex}-${link.endIndex})`
                ).join('\n');

                let actionDescription: string;
                if (removeAll) {
                    actionDescription = 'All hyperlinks';
                } else if (searchText && occurrence) {
                    actionDescription = `${occurrence}${occurrence === 1 ? 'st' : occurrence === 2 ? 'nd' : occurrence === 3 ? 'rd' : 'th'} hyperlink containing "${searchText}"`;
                } else {
                    actionDescription = `Hyperlinks containing "${searchText}"`;
                }

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Doc *${documentId}* hyperlinks removed${suggest ? ' as a suggestion' : ' successfully'}! ✅\n\n🔗 ${actionDescription} removed: ${result.removedCount}\n\nRemoved links:\n${linksList}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to remove hyperlinks: ${error}`), tools.removeDocHyperlinks);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to remove hyperlinks ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
