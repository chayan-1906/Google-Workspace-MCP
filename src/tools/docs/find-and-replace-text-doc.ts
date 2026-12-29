import {z} from "zod";
import type {Auth, docs_v1} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";
import {IDocTab, ITabTextMatch, ITextMatch, ITextReplacement} from "../../types/docs";
import {findTextInContent, getDocTab, getDocTabs, getParagraphElements, getWriteControl, SUGGEST_DESCRIPTION} from "../../utils/docs";

// Google finds the text itself here, also in headers, footers and footnotes
const replaceAll = async (docs: docs_v1.Docs, documentId: string, {searchText, replaceText, caseSensitive}: ITextReplacement, suggest: boolean, tabId?: string): Promise<string> => {
    const {data} = await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: [
                {
                    replaceAllText: {
                        containsText: {text: searchText, matchCase: caseSensitive},
                        replaceText,
                        tabsCriteria: tabId ? {tabIds: [tabId]} : undefined,
                    },
                },
            ],
        },
    });

    const count: number = data.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0;
    return count > 0 ? `✅ "${searchText}" → "${replaceText}": ${count} ${suggest ? 'suggested' : 'replaced'}` :`⚠️ "${searchText}": not found, nothing changed`;
}

// Google can't replace only one match, so this finds its position first
const replaceOccurrence = async (docs: docs_v1.Docs, documentId: string, {searchText, replaceText, caseSensitive}: ITextReplacement, occurrence: number, suggest: boolean, tabId?: string): Promise<string> => {
    const tabs: IDocTab[] = tabId ? [await getDocTab(docs, documentId, tabId)] : await getDocTabs(docs, documentId);
    const matches: ITabTextMatch[] = tabs.flatMap((tab: IDocTab) => findTextInContent(tab.content, searchText, caseSensitive).map((match: ITextMatch) => ({...match, tabId: tab.tabId})));

    const match = matches[occurrence - 1];
    if (!match) return `⚠️ "${searchText}": found only ${matches.length} match(es), so there is no number ${occurrence}, nothing changed`;

    const requests: docs_v1.Schema$Request[] = [];
    if (replaceText) {
        // the new text goes in right after the old one, before that is deleted, so that it gets the same style
        requests.push({insertText: {location: {index: match.endIndex, tabId: match.tabId}, text: replaceText}});

        // when the old text is a link, Google gives the new text neither the link nor the other styles, such as bold
        const {content} = tabs.find((tab: IDocTab) => tab.tabId === match.tabId)!;
        const textStyle: docs_v1.Schema$TextStyle | undefined = getParagraphElements(content)
            .flatMap((element: any) => element.paragraph.elements ?? [])
            .find((part: any) => part.startIndex <= match.startIndex && match.startIndex < part.endIndex)?.textRun?.textStyle;
        if (textStyle?.link) {
            const range: docs_v1.Schema$Range = {startIndex: match.endIndex, endIndex: match.endIndex + replaceText.length, tabId: match.tabId};
            requests.push({updateTextStyle: {range, textStyle, fields: Object.keys(textStyle).join(',')}});
        }
    }
    requests.push({deleteContentRange: {range: {startIndex: match.startIndex, endIndex: match.endIndex, tabId: match.tabId}}});

    await docs.documents.batchUpdate({documentId, requestBody: {requests, writeControl: getWriteControl(suggest)}});
    return `✅ "${match.text}" → "${replaceText}": number ${occurrence} of ${matches.length} ${suggest ? 'suggested' : 'replaced'}`;
}

const findAndReplaceTextDoc = async (documentId: string, replacements: ITextReplacement[], tabId: string | undefined, suggest: boolean, auth: Auth.OAuth2Client): Promise<string[]> => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    // for a wrong tabId Google only says "Internal error", so this gives a clear error first
    if (tabId) await getDocTab(docs, documentId, tabId);

    const results: string[] = [];
    // one after the other, because each replacement can move the text that the next one looks for
    for (const replacement of replacements) {
        try {
            results.push(replacement.occurrence
                ? await replaceOccurrence(docs, documentId, replacement, replacement.occurrence, suggest, tabId)
                : await replaceAll(docs, documentId, replacement, suggest, tabId));
        } catch (error: any) {
            // the earlier replacements are already made, so the answer has to show them too
            results.push(`❌ "${replacement.searchText}": ${error.message}`);
        }
    }
    return results;
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.findAndReplaceTextDoc,
        {
            description: 'Finds and replaces text in a Google Docs document. Replaces every match, or only one of them when occurrence is given',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Docs document'),
                replacements: z.array(z.object({
                    searchText: z.string().min(1).describe('Text to search for, within one paragraph'),
                    replaceText: z.string().describe('The new text. An empty text deletes the found text'),
                    caseSensitive: z.boolean().optional().default(false).describe('Whether capital letters must match'),
                    occurrence: z.number().int().min(1).optional().describe('Replace only this match, for example 3 for the third one. Counts from the top of the Doc, tab by tab, without headers, footers and footnotes. Leave it out to replace every match'),
                })).min(1).describe('The replacements, made one after the other. A later one also sees the changes of the earlier ones'),
                tabId: z.string().optional().describe('The ID of the tab, from get-doc-content. Leave it out to use all tabs'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: true},
        },
        async ({documentId, replacements, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                const results: string[] = await findAndReplaceTextDoc(documentId, replacements, tabId, suggest, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: results.join('\n'),
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to find and replace text: ${error}`), tools.findAndReplaceTextDoc);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to find and replace text ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
