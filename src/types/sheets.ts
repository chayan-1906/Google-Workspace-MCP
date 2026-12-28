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
