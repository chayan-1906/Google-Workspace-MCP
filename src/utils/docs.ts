import type {docs_v1} from "googleapis";
import {IDocSegment, IDocSuggestion, IDocTab, ITextMatch} from "../types/docs";

const getSegments = (segments: Record<string, { content?: any[] }> | null | undefined, defaultId: string | null | undefined): IDocSegment[] => Object.entries(segments ?? {}).map(([segmentId, segment]) => ({
    segmentId,
    isDefault: segmentId === defaultId,
    content: segment.content ?? [],
}));

// tabs can have other tabs inside them, so this puts all of them in one list, in the order the Doc shows them
const flattenTabs = (tabs: docs_v1.Schema$Tab[]): IDocTab[] => tabs.flatMap((tab: docs_v1.Schema$Tab) => [
    {
        tabId: tab.tabProperties?.tabId ?? '',
        title: tab.tabProperties?.title ?? '',
        nestingLevel: tab.tabProperties?.nestingLevel ?? 0,
        content: tab.documentTab?.body?.content ?? [],
        headers: getSegments(tab.documentTab?.headers, tab.documentTab?.documentStyle?.defaultHeaderId),
        footers: getSegments(tab.documentTab?.footers, tab.documentTab?.documentStyle?.defaultFooterId),
    },
    ...flattenTabs(tab.childTabs ?? []),
]);

const getDocTabs = async (docs: docs_v1.Docs, documentId: string): Promise<IDocTab[]> => {
    const {data} = await docs.documents.get({documentId, includeTabsContent: true});
    return flattenTabs(data.tabs ?? []);
}

// without a tabId this is the first tab, the same tab Google uses when a request has no tabId
const getDocTab = async (docs: docs_v1.Docs, documentId: string, tabId?: string): Promise<IDocTab> => {
    const tabs: IDocTab[] = await getDocTabs(docs, documentId);
    const tab: IDocTab | undefined = tabId ? tabs.find((docTab: IDocTab) => docTab.tabId === tabId) : tabs[0];
    if (!tab) {
        throw new Error(`Tab ${tabId} not found. Tabs in this Doc: ${tabs.map((docTab: IDocTab) => `${docTab.title} (${docTab.tabId})`).join(', ')}`);
    }

    return tab;
}

// all paragraphs in order, also the ones inside tables and the table of contents.
// Google does not allow deleting the line break of the last paragraph of a tab or table cell, or of a paragraph right before a table
const getParagraphElements = (content: any[]): any[] => content.flatMap((element: any, index: number) => {
    if (element.paragraph) {
        return [{...element, canDeleteLineBreak: !!content[index + 1]?.paragraph}];
    }
    if (element.table) {
        return (element.table.tableRows ?? []).flatMap((row: any) => (row.tableCells ?? []).flatMap((cell: any) => getParagraphElements(cell.content ?? [])));
    }
    if (element.tableOfContents) {
        return getParagraphElements(element.tableOfContents.content ?? []);
    }
    return [];
});

// a part is a piece of text or a chip. each kind has its own key, and the IDs of suggestions are inside that
const isSuggestedDeletion = (part: any): boolean => Object.values(part).some((item: any) => item?.suggestedDeletionIds?.length > 0);
const isSuggestedInsertion = (part: any): boolean => Object.values(part).some((item: any) => item?.suggestedInsertionIds?.length > 0);

const getPartText = (part: any): string => {
    const partText: string = part.textRun?.content
        ?? part.dateElement?.dateElementProperties?.displayText
        ?? part.person?.personProperties?.name
        ?? part.person?.personProperties?.email
        ?? part.richLink?.richLinkProperties?.title
        ?? part.richLink?.richLinkProperties?.uri
        // Google writes automatic page numbers as PAGE_NUMBER or PAGE_COUNT
        ?? (part.autoText ? `[${part.autoText.type}]` : '');

    // suggested changes look like {++new text++} and {--old text--}, with the line break outside
    const [, text, lineBreak] = partText.match(/^([\s\S]*?)(\n?)$/) ?? ['', partText, ''];
    if (!text) return partText;
    if (isSuggestedDeletion(part)) return `{--${text}--}${lineBreak}`;
    return isSuggestedInsertion(part) ? `{++${text}++}${lineBreak}` : partText;
}

// the text a person sees, with the text of chips (people, dates and links to files).
// a table shows its position and has one line for each row, because the table tools need the position, row and column.
// when a cell has several lines, the next lines start with spaces, so they line up with the text after "Row 0: "
const getVisibleText = (content: any[]): string => content.map((element: any) => {
    if (element.table) {
        const rows: string[] = (element.table.tableRows ?? []).map((row: any, rowIndex: number) => {
            const label: string = `Row ${rowIndex}: `;
            const cells: string[] = (row.tableCells ?? []).map((cell: any) => getVisibleText(cell.content ?? []).trim() || '(empty)');
            return `${label}${cells.join(' | ').replace(/\n/g, `\n${' '.repeat(label.length)}`)}\n`;
        });
        return `[Table ${element.table.rows}×${element.table.columns}, position ${element.startIndex}-${element.endIndex}]\n${rows.join('')}`;
    }
    if (element.tableOfContents) {
        return getVisibleText(element.tableOfContents.content ?? []);
    }
    return (element.paragraph?.elements ?? []).map(getPartText).join('');
}).join('');

// the text of one paragraph, where every character is at the same position as in the Doc.
// images and chips are not text but still take up space, so they become placeholder characters
const getPositionedText = (element: any): string => (element.paragraph.elements ?? [])
    .map((part: any) => part.textRun?.content ?? '￼'.repeat(part.endIndex - part.startIndex))
    .join('');

const findTextInContent = (content: any[], searchText: string, caseSensitive: boolean): ITextMatch[] => {
    if (!searchText) {
        return [];
    }
    const pattern: RegExp = new RegExp(searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi');

    // like Google's own search, this does not find text that is already suggested to be deleted
    const getSearchText = (element: any): string => (element.paragraph.elements ?? [])
        .map((part: any) => part.textRun?.content && !isSuggestedDeletion(part) ? part.textRun.content : '￼'.repeat(part.endIndex - part.startIndex))
        .join('');

    return getParagraphElements(content).flatMap((element: any) => [...getSearchText(element).matchAll(pattern)].map((match: RegExpMatchArray) => {
        const startIndex: number = element.startIndex + match.index!;
        return {startIndex, endIndex: startIndex + match[0].length, text: match[0]};
    }));
}

// all suggestions that nobody has accepted or rejected yet, with Google's own short summary of each
const getSuggestions = async (docs: docs_v1.Docs, documentId: string): Promise<IDocSuggestion[]> => {
    const {data} = await docs.documents.get({
        documentId,
        includeTabsContent: true,
        commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
        // Google needs this one to give the suggestions
        suggestionsViewMode: 'SUGGESTIONS_INLINE',
        fields: 'suggestions(suggestionId,summaryText,status,headPost.author.displayName)',
    });

    return (data.suggestions ?? [])
        .filter(({status}: docs_v1.Schema$SuggestionThread) => status === 'OPEN')
        .map(({suggestionId, summaryText, headPost}: docs_v1.Schema$SuggestionThread) => ({
            suggestionId: suggestionId ?? '',
            author: headPost?.author?.displayName ?? 'Unknown',
            summary: (summaryText ?? '').replace(/\n/g, ', '),
        }));
}

// the same option is in every tool that can suggest a change
const SUGGEST_DESCRIPTION = 'Set to true to only suggest the change, so a person can accept or reject it. Without it the Doc is changed directly';

// with SUGGEST Google makes the changes as suggestions, and without it as normal edits
const getWriteControl = (suggest: boolean): docs_v1.Schema$WriteControl | undefined => suggest ? {writeMode: 'SUGGEST'} : undefined;

export {getDocTabs, getDocTab, getParagraphElements, getVisibleText, getPositionedText, findTextInContent, getSuggestions, getWriteControl, SUGGEST_DESCRIPTION};
