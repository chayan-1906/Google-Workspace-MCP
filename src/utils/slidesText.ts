import {z} from "zod";
import {getSearchPattern} from "./text";
import type {slides_v1} from "googleapis";
import {ISlideText, ISlideTextMatch, ISlideTextTarget} from "../types/slides";

// the same three ways to name a text in every tool that changes one
const slideTextTargetSchema = {
    objectId: z.string().optional().describe('The ID of the text box, shape or table, from get-presentation-content. Not needed with notesOfSlide'),
    cell: z.object({
        row: z.number().int().min(0),
        column: z.number().int().min(0),
    }).optional().describe('Only for a table: the row and column of the cell, both starting from 0'),
    notesOfSlide: z.number().int().min(1).optional().describe('Use the speaker notes of the slide with this number instead of an object'),
};

const getSlides = async (slides: slides_v1.Slides, presentationId: string): Promise<slides_v1.Schema$Page[]> => {
    const {data} = await slides.presentations.get({
        presentationId,
        fields: 'slides(objectId,pageElements,slideProperties(notesPage(notesProperties,pageElements(objectId,shape(text)))))',
    });
    return data.slides ?? [];
}

// all texts of the given objects in order, also the ones inside groups and tables
const getSlideTexts = (elements: slides_v1.Schema$PageElement[]): ISlideText[] => elements.flatMap(({objectId, shape, table, elementGroup}: slides_v1.Schema$PageElement): ISlideText[] => {
    if (elementGroup) return getSlideTexts(elementGroup.children ?? []);
    if (shape) return [{objectId: objectId ?? '', text: shape.text}];
    return (table?.tableRows ?? []).flatMap(({tableCells}: slides_v1.Schema$TableRow, rowIndex: number) =>
        (tableCells ?? []).map(({text}: slides_v1.Schema$TableCell, columnIndex: number) => ({objectId: objectId ?? '', cellLocation: {rowIndex, columnIndex}, text})));
});

const getTargetText = async (slides: slides_v1.Slides, presentationId: string, {objectId, cell, notesOfSlide}: ISlideTextTarget): Promise<ISlideText> => {
    if (!objectId === !notesOfSlide) throw new Error('Give either an objectId or notesOfSlide');

    const pages: slides_v1.Schema$Page[] = await getSlides(slides, presentationId);
    if (notesOfSlide) {
        const notesPage: slides_v1.Schema$Page | undefined = pages[notesOfSlide - 1]?.slideProperties?.notesPage;
        const notesId: string | null | undefined = notesPage?.notesProperties?.speakerNotesObjectId;
        if (!notesId) throw new Error(`There is no slide ${notesOfSlide}, the presentation has ${pages.length} slide(s)`);
        return {objectId: notesId, text: notesPage?.pageElements?.find((element: slides_v1.Schema$PageElement) => element.objectId === notesId)?.shape?.text};
    }

    const texts: ISlideText[] = pages.flatMap(({pageElements}: slides_v1.Schema$Page) => getSlideTexts(pageElements ?? [])).filter((slideText: ISlideText) => slideText.objectId === objectId);
    if (texts.length === 0) throw new Error(`There is no text box, shape or table with the ID ${objectId}`);
    if (!texts[0].cellLocation) return texts[0];

    if (!cell) throw new Error('This is a table, so a cell is needed too');
    const cellText: ISlideText | undefined = texts.find(({cellLocation}: ISlideText) => cellLocation?.rowIndex === cell.row && cellLocation.columnIndex === cell.column);
    if (!cellText) throw new Error(`The table has no cell in row ${cell.row} and column ${cell.column}. Both start from 0`);
    return cellText;
}

// the text where every character is at the same position as for Google. a slide number is not text, so it becomes placeholder characters.
// Google always has one line break at the end, which can't be changed
const getPositionedSlideText = (text: slides_v1.Schema$TextContent | undefined): string => (text?.textElements ?? [])
    .filter(({paragraphMarker}: slides_v1.Schema$TextElement) => !paragraphMarker)
    .map(({textRun, startIndex, endIndex}: slides_v1.Schema$TextElement) => textRun?.content ?? '￼'.repeat((endIndex ?? 0) - (startIndex ?? 0)))
    .join('');

const findInSlideText = (slideText: ISlideText, searchText: string, caseSensitive: boolean): ISlideTextMatch[] => {
    const textElements: slides_v1.Schema$TextElement[] = slideText.text?.textElements ?? [];

    return [...getPositionedSlideText(slideText.text).matchAll(getSearchPattern(searchText, caseSensitive))].map((found: RegExpMatchArray) => ({
        ...slideText,
        startIndex: found.index!,
        endIndex: found.index! + found[0].length,
        match: found[0],
        style: textElements.find(({textRun, startIndex, endIndex}: slides_v1.Schema$TextElement) => textRun && (startIndex ?? 0) <= found.index! && found.index! < (endIndex ?? 0))?.textRun?.style,
    }));
}

export {slideTextTargetSchema, getSlides, getSlideTexts, getTargetText, getPositionedSlideText, findInSlideText};
