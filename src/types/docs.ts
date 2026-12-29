// one tab of a Google Doc. a tab inside another tab has a higher nestingLevel
export interface IDocTab {
    tabId: string;
    title: string;
    nestingLevel: number;
    content: any[];
    headers: IDocSegment[];
    footers: IDocSegment[];
}

// a header or footer. a tab can have more than one, but only the default one is on every page
export interface IDocSegment {
    segmentId: string;
    isDefault: boolean;
    content: any[];
}

// get-doc-content:: a suggested change that is not accepted or rejected yet
export interface IDocSuggestion {
    suggestionId: string;
    author: string;
    summary: string;
}

// find-text-indices
export interface ITextMatch {
    startIndex: number;
    endIndex: number;
    text: string;
}

// find-and-replace-text-doc:: without an occurrence every match is replaced
export interface ITextReplacement {
    searchText: string;
    replaceText: string;
    caseSensitive: boolean;
    occurrence?: number;
}

// find-and-replace-text-doc:: a match in any tab of the Doc
export interface ITabTextMatch extends ITextMatch {
    tabId: string;
}

// get-all-custom-formatting-doc
export interface IFormattingInfo {
    textStyles: any[];
    paragraphStyles: any[];
    lists: any[];
    namedStyles: any;
    summary: {
        totalElements: number;
        textStylesCount: number;
        paragraphStylesCount: number;
        listsCount: number;
    };
}

// get-paragraph-ranges
export interface IParagraphBoundary {
    paragraphNumber: number;
    startIndex: number;
    endIndex: number;
    content: string;
}
