// one tab of a Google Doc. a tab inside another tab has a higher nestingLevel
export interface IDocTab {
    tabId: string;
    title: string;
    nestingLevel: number;
    content: any[];
}

// find-text-indices
export interface ITextMatch {
    startIndex: number;
    endIndex: number;
    text: string;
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
