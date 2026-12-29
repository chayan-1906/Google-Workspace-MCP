// update-ranges
export interface IRangeUpdate {
    range: string;
    values: any[][];
}

// one tab of a spreadsheet
export interface ISheetTab {
    sheetId: number;
    title: string;
    rowCount: number;
    columnCount: number;
    isHidden: boolean;
    charts: ISheetChart[];
}

// a chart on a tab. the cell is where its top left corner is, a chart that fills a whole tab has none
export interface ISheetChart {
    chartId: number;
    title: string;
    cell?: string;
}

// duplicate-sheet-tab, copy-sheet-tab:: which tab in which spreadsheet
export interface ISheetTabPlace {
    spreadsheetId: string;
    sheetId: number;
}

// protect-cells
export interface IProtection {
    range: string;
    editorsEmails: string[];
    name?: string;
    warningOnly: boolean;
}

// update-protected-ranges:: only the given fields change
export interface IProtectionUpdate {
    protectedRangeId: number;
    range?: string;
    editorsEmails?: string[];
    name?: string;
    warningOnly?: boolean;
}
