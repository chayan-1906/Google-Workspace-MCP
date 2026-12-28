import {parseOffice, type CellMetadata, type OfficeContentNode, type OfficeParserAST, type SupportedFileType} from "officeparser";

const OFFICE_FILE_TYPES: Record<string, SupportedFileType> = {
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

const getMarkdown = async (file: OfficeParserAST, content: OfficeContentNode[]): Promise<string> => {
    // the package writes the metadata, such as the date, above every text, so it is left out here
    const {value} = await file.to.call({...file, metadata: {}, content}, 'md', {
        mdConfig: {fallbackToHtml: false, dialect: {extends: 'github', math: 'none'}},
    });
    // a page or slide starts with a line, and a heading ends with an ID like {#main-title}. both only take up context
    return String(value).replace(/^---\s*/, '').replace(/^(#+ .*) \{#[^}]*\}$/gm, '$1').trim();
}

// a cell has its text as Excel shows it (12.50%) only when that differs from the saved value (0.125)
const getCellText = (cell: OfficeContentNode): string => {
    const {shownText, valueType} = (cell.metadata ?? {}) as CellMetadata;
    const text: string = shownText ?? cell.text ?? '';
    // Google saves the number 81 as 81.0
    return (valueType === 'number' && !shownText ? text.replace(/\.0+$/, '') : text).replace(/\s*\n\s*/g, ' ');
}

const getSheetText = (sheet: OfficeContentNode): string => {
    const rows: string[] = [];

    for (const row of sheet.children ?? []) {
        const cells: string[] = [];
        let rowIndex = 0;
        for (const cell of row.children ?? []) {
            const {row: cellRow, col} = cell.metadata as CellMetadata;
            rowIndex = cellRow;
            cells[col] = getCellText(cell);
        }
        // Array.from also fills the places of the cells that the file leaves out
        const texts: string[] = Array.from(cells, (text) => text ?? '');
        while (texts.length > 0 && !texts[texts.length - 1]) texts.pop();
        if (texts.length > 0) rows.push(`Row ${rowIndex + 1}: ${texts.join(' | ')}`);
    }

    return rows.join('\n') || '(empty)';
}

// reads the text of a PDF, Word, Excel or PowerPoint file, and marks where each page, slide or sheet starts
const getOfficeText = async (bytes: Buffer, fileType: SupportedFileType): Promise<string> => {
    const file: OfficeParserAST = await parseOffice(bytes, {fileType, allowRemoteAssets: false});
    if (fileType === 'docx') return getMarkdown(file, file.content);

    const texts: string[] = [];
    for (const node of file.content) {
        if (node.type === 'sheet') texts.push(`[Sheet ${node.metadata?.sheetName}]\n${getSheetText(node)}`);
        else if (node.type === 'slide') texts.push(`[Slide ${node.metadata?.slideNumber}]\n${await getMarkdown(file, [node]) || '(no text)'}`);
        else if (node.type === 'page') texts.push(`[Page ${node.metadata?.pageNumber}]\n${await getMarkdown(file, [node]) || '(no text, this page may be only a picture)'}`);
        else texts.push(await getMarkdown(file, [node]));
    }
    return texts.join('\n\n');
}

export {OFFICE_FILE_TYPES, getOfficeText};
