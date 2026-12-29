import type {sheets_v4} from "googleapis";
import {ISheetChart, ISheetTab, ISheetTabPlace} from "../types/sheets";

// 0 is A, 25 is Z, 26 is AA
const getColumnLetter = (columnIndex: number): string => (columnIndex >= 26 ? getColumnLetter(Math.floor(columnIndex / 26) - 1) : '') + String.fromCharCode(65 + columnIndex % 26);

// A is 0, Z is 25, AA is 26
const getColumnIndex = (letters: string): number => [...letters.toUpperCase()].reduce((index: number, letter: string) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

// Google leaves out rowIndex and columnIndex when they are 0
const getSheetChart = ({chartId, spec, position}: sheets_v4.Schema$EmbeddedChart): ISheetChart => {
    const anchorCell: sheets_v4.Schema$GridCoordinate | undefined = position?.overlayPosition?.anchorCell;
    return {
        chartId: chartId ?? 0,
        title: spec?.title ?? '',
        cell: anchorCell && `${getColumnLetter(anchorCell.columnIndex ?? 0)}${(anchorCell.rowIndex ?? 0) + 1}`,
    };
}

const getSheetTabs = async (sheets: sheets_v4.Sheets, spreadsheetId: string): Promise<ISheetTab[]> => {
    const {data} = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount)),charts(chartId,spec.title,position.overlayPosition.anchorCell))',
    });
    return (data.sheets ?? []).map(({properties, charts}: sheets_v4.Schema$Sheet) => ({
        sheetId: properties?.sheetId ?? 0,
        title: properties?.title ?? '',
        rowCount: properties?.gridProperties?.rowCount ?? 0,
        columnCount: properties?.gridProperties?.columnCount ?? 0,
        isHidden: properties?.hidden ?? false,
        charts: (charts ?? []).map(getSheetChart),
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

// Google writes the places in a batchUpdate request in three ways: a block of cells, whole rows or columns, or one cell
const RANGE_KEYS = ['range', 'ranges', 'source', 'sources', 'unprotectedRanges'];
const DIMENSION_KEYS = ['range', 'source', 'dimensions'];
const CELL_KEYS = ['start', 'coordinate', 'anchorCell', 'destination'];
const DIMENSION_REQUESTS = ['insertDimension', 'deleteDimension', 'moveDimension', 'updateDimensionProperties', 'autoResizeDimensions', 'addDimensionGroup', 'deleteDimensionGroup', 'updateDimensionGroup'];

const parseDimensionRange = (range: string, tabs: ISheetTab[]): sheets_v4.Schema$DimensionRange => {
    const {sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex} = parseRange(range, tabs);
    if ((startRowIndex === undefined) === (startColumnIndex === undefined)) {
        throw new Error(`"${range}" must be whole rows like Sheet1!4:10, or whole columns like Sheet1!B:D`);
    }

    return startRowIndex !== undefined
        ? {sheetId, dimension: 'ROWS', startIndex: startRowIndex, endIndex: endRowIndex}
        : {sheetId, dimension: 'COLUMNS', startIndex: startColumnIndex, endIndex: endColumnIndex};
}

const parseCell = (cell: string, tabs: ISheetTab[]): sheets_v4.Schema$GridCoordinate => {
    const {sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex} = parseRange(cell, tabs);
    // whole rows, whole columns and the whole tab have no row or no column
    if (typeof startRowIndex !== 'number' || typeof startColumnIndex !== 'number' || endRowIndex !== startRowIndex + 1 || endColumnIndex !== startColumnIndex + 1) {
        throw new Error(`"${cell}" must be one cell, like Sheet1!B4`);
    }

    return {sheetId, rowIndex: startRowIndex, columnIndex: startColumnIndex};
}

const parseTabName = (name: string, tabs: ISheetTab[]): number => {
    const tab: ISheetTab | undefined = tabs.find((sheetTab: ISheetTab) => sheetTab.title === name);
    if (!tab) {
        throw new Error(`No sheet tab found with the name "${name}". Tabs in this spreadsheet: ${tabs.map((sheetTab: ISheetTab) => sheetTab.title).join(', ')}`);
    }

    return tab.sheetId;
}

// changes the ranges and tab names that are written as text in a batchUpdate request into the numbers Google needs.
// everything else, also a range that already has numbers, stays as it is
const parseRequest = (request: Record<string, any>, tabs: ISheetTab[]): sheets_v4.Schema$Request => {
    const hasDimensions: boolean = DIMENSION_REQUESTS.includes(Object.keys(request)[0]);

    const parseValue = (key: string, value: any): any => {
        if (Array.isArray(value)) return value.map((item: any) => parseValue(key, item));
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, parseValue(childKey, child)]));
        }
        if (typeof value !== 'string') return value;
        if (key === 'sheetId' || key === 'sourceSheetId') return parseTabName(value, tabs);
        if (hasDimensions) return DIMENSION_KEYS.includes(key) ? parseDimensionRange(value, tabs) : value;
        if (RANGE_KEYS.includes(key)) return parseRange(value, tabs);
        // only cutPaste has one cell as its destination, the other requests have a block of cells
        if (key === 'destination' && !request.cutPaste) return parseRange(value, tabs);
        return CELL_KEYS.includes(key) ? parseCell(value, tabs) : value;
    };

    return parseValue('', request);
}

// Google leaves out the protection when it copies a tab, so this adds the same protection to the new tab.
// the new tab already exists here, so a problem comes back as text and not as an error
const copyTabProtection = async (sheets: sheets_v4.Sheets, source: ISheetTabPlace, target: ISheetTabPlace): Promise<string> => {
    try {
        const {data} = await sheets.spreadsheets.get({
            spreadsheetId: source.spreadsheetId,
            fields: 'sheets(properties.sheetId,protectedRanges(range,description,warningOnly,editors,unprotectedRanges))',
        });
        const sourceTab: sheets_v4.Schema$Sheet | undefined = data.sheets?.find((sheet: sheets_v4.Schema$Sheet) => (sheet.properties?.sheetId ?? 0) === source.sheetId);
        const protections: sheets_v4.Schema$ProtectedRange[] = sourceTab?.protectedRanges ?? [];
        if (protections.length === 0) {
            return '';
        }

        const moveRange = (range: sheets_v4.Schema$GridRange): sheets_v4.Schema$GridRange => ({...range, sheetId: target.sheetId});
        await sheets.spreadsheets.batchUpdate({
            spreadsheetId: target.spreadsheetId,
            requestBody: {
                requests: protections.map(({range, description, warningOnly, editors, unprotectedRanges}: sheets_v4.Schema$ProtectedRange) => ({
                    addProtectedRange: {
                        protectedRange: {
                            range: moveRange(range ?? {}),
                            description,
                            warningOnly,
                            // an empty list keeps the range closed when this account can't see its editors
                            editors: warningOnly ? undefined : editors ?? {users: []},
                            unprotectedRanges: unprotectedRanges?.map(moveRange),
                        },
                    },
                })),
            },
        });

        const hiddenCount: number = protections.filter(({warningOnly, editors}: sheets_v4.Schema$ProtectedRange) => !warningOnly && !editors).length;
        const hiddenText: string = hiddenCount > 0 ? `\n⚠️ This account can't see who can edit ${hiddenCount} of them, so in the new tab only you and the owner can edit those` : '';
        return `\n🔒 ${protections.length} protected range(s) copied${hiddenText}`;
    } catch (error: any) {
        return `\n⚠️ The protection was not copied, so the new tab is not protected: ${error.message}`;
    }
}

export {getColumnLetter, getSheetTabs, parseRange, parseCell, formatRange, parseRequest, copyTabProtection};
