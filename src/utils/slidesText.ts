import {z} from "zod";
import {getSearchPattern} from "./text";
import type {slides_v1} from "googleapis";
import {ISlideText, ISlideTextMatch, ISlideTextStyle, ISlideTextTarget} from "../types/slides";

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

const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i, 'Write the colour like #FF0000');

// style-slide-text and add-slide-objects take text styles in the same way
const slideTextStyleSchema = z.object({
    fontFamily: z.string().optional().describe('The name of the font, like Arial or Roboto'),
    fontSize: z.number().positive().optional().describe('The size in points'),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    strikethrough: z.boolean().optional(),
    color: colorSchema.optional().describe('The colour of the text, like #FF0000'),
    highlightColor: colorSchema.optional().describe('The colour behind the text, like #FFFF00'),
    link: z.string().optional().describe('A web address. An empty text removes the link'),
    alignment: z.enum(['left', 'center', 'right', 'justified']).optional().describe('Always changes whole paragraphs'),
});

const ALIGNMENTS = {left: 'START', center: 'CENTER', right: 'END', justified: 'JUSTIFIED'};

// #FF0000 is red. Google wants each part of the colour as a number from 0 to 1
const getColor = (hexColor: string): slides_v1.Schema$OpaqueColor => {
    const [red, green, blue]: number[] = [1, 3, 5].map((start: number) => parseInt(hexColor.slice(start, start + 2), 16) / 255);
    return {rgbColor: {red, green, blue}};
}

const getTextStyleRequests = (place: Omit<ISlideText, 'text'>, textRange: slides_v1.Schema$Range, {fontSize, color, highlightColor, link, alignment, ...simpleStyles}: ISlideTextStyle): slides_v1.Schema$Request[] => {
    const style: slides_v1.Schema$TextStyle = {
        ...simpleStyles,
        ...(fontSize ? {fontSize: {magnitude: fontSize, unit: 'PT'}} : {}),
        ...(color ? {foregroundColor: {opaqueColor: getColor(color)}} : {}),
        ...(highlightColor ? {backgroundColor: {opaqueColor: getColor(highlightColor)}} : {}),
        ...(link ? {link: {url: link}} : {}),
    };
    // an empty link is not in the style but in the fields, which makes Google remove the old link
    const fields: string[] = [...Object.entries(style).filter(([, value]) => value !== undefined).map(([key]) => key), ...(link === '' ? ['link'] : [])];

    return [
        ...(fields.length > 0 ? [{updateTextStyle: {...place, textRange, style, fields: fields.join(',')}}] : []),
        ...(alignment ? [{updateParagraphStyle: {...place, textRange, style: {alignment: ALIGNMENTS[alignment]}, fields: 'alignment'}}] : []),
    ];
}

export {colorSchema, slideTextTargetSchema, slideTextStyleSchema, getSlides, getSlideTexts, getTargetText, getPositionedSlideText, findInSlideText, getColor, getTextStyleRequests};
