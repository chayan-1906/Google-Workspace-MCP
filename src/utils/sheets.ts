import type {sheets_v4} from "googleapis";
import {ISheetTab} from "../types/sheets";

// 0 is A, 25 is Z, 26 is AA
const getColumnLetter = (columnIndex: number): string => (columnIndex >= 26 ? getColumnLetter(Math.floor(columnIndex / 26) - 1) : '') + String.fromCharCode(65 + columnIndex % 26);

// A is 0, Z is 25, AA is 26
const getColumnIndex = (letters: string): number => [...letters.toUpperCase()].reduce((index: number, letter: string) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

const getSheetTabs = async (sheets: sheets_v4.Sheets, spreadsheetId: string): Promise<ISheetTab[]> => {
    const {data} = await sheets.spreadsheets.get({spreadsheetId, fields: 'sheets.properties(sheetId,title,hidden,gridProperties(rowCount,columnCount))'});
    return (data.sheets ?? []).map(({properties}: sheets_v4.Schema$Sheet) => ({
        sheetId: properties?.sheetId ?? 0,
        title: properties?.title ?? '',
        rowCount: properties?.gridProperties?.rowCount ?? 0,
        columnCount: properties?.gridProperties?.columnCount ?? 0,
        isHidden: properties?.hidden ?? false,
    }));
}

// changes a range like COMM!H:H, COMM!H4:H48 or COMM (the whole tab) into the numbers Google needs
const parseRange = (range: string, tabs: ISheetTab[]): sheets_v4.Schema$GridRange => {
    const findTab = (name: string): ISheetTab | undefined => tabs.find((tab: ISheetTab) => tab.title === name.replace(/^'(.*)'$/, '$1').replace(/''/g, '\''));

    const wholeTab: ISheetTab | undefined = findTab(range);
    if (wholeTab) {
        return {sheetId: wholeTab.sheetId};
    }

    const separator: number = range.lastIndexOf('!');
    const tab: ISheetTab | undefined = findTab(range.slice(0, Math.max(separator, 0)));
    if (!tab) {
        throw new Error(`No sheet tab found for the range "${range}". Write it like ${tabs[0]?.title}!A1:B5. Tabs in this spreadsheet: ${tabs.map((sheetTab: ISheetTab) => sheetTab.title).join(', ')}`);
    }

    const parts: RegExpMatchArray | null = range.slice(separator + 1).match(/^([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/i);
    const [, startColumn = '', startRow = '', endColumn = startColumn, endRow = startRow] = parts ?? [];
    const gridRange: sheets_v4.Schema$GridRange = {
        sheetId: tab.sheetId,
        startColumnIndex: startColumn ? getColumnIndex(startColumn) : undefined,
        endColumnIndex: endColumn ? getColumnIndex(endColumn) + 1 : undefined,
        startRowIndex: startRow ? Number(startRow) - 1 : undefined,
        endRowIndex: endRow ? Number(endRow) : undefined,
    };

    const isEmpty: boolean = !startColumn && !startRow;
    const isHalfColumn: boolean = !!startColumn !== !!endColumn;
    const isWrongOrder: boolean = (gridRange.startColumnIndex ?? 0) >= (gridRange.endColumnIndex ?? Infinity) || (gridRange.startRowIndex ?? 0) >= (gridRange.endRowIndex ?? Infinity);
    if (!parts || isEmpty || isHalfColumn || isWrongOrder || startRow === '0') {
        throw new Error(`"${range}" is not a valid range. Write it like ${tab.title}!H:H, ${tab.title}!H4:H48 or ${tab.title}!4:10`);
    }

    // Google gives no error for cells outside the tab, it just ignores them
    if ((gridRange.endColumnIndex ?? 0) > tab.columnCount || (gridRange.endRowIndex ?? 0) > tab.rowCount) {
        throw new Error(`"${range}" is outside the tab. ${tab.title} ends at column ${getColumnLetter(tab.columnCount - 1)} and row ${tab.rowCount}`);
    }

    return gridRange;
}

// the other way around: changes the numbers of Google into a range like COMM!H4:H48
const formatRange = (range: sheets_v4.Schema$GridRange, title: string): string => {
    const startColumn: string = range.endColumnIndex ? getColumnLetter(range.startColumnIndex ?? 0) : range.startColumnIndex ? getColumnLetter(range.startColumnIndex) : '';
    const endColumn: string = range.endColumnIndex ? getColumnLetter(range.endColumnIndex - 1) : '';
    const startRow: string = range.startRowIndex || range.endRowIndex ? String((range.startRowIndex ?? 0) + 1) : '';
    const endRow: string = range.endRowIndex ? String(range.endRowIndex) : '';

    return startColumn || startRow ? `${title}!${startColumn}${startRow}:${endColumn}${endRow}` : `${title} (whole tab)`;
}

export {getColumnLetter, getSheetTabs, parseRange, formatRange};
