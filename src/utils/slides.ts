import {z} from "zod";
import {randomUUID} from "crypto";
import type {slides_v1} from "googleapis";
import {IDeckLayout, INewSlide, INewSlideTextBox, IPointTransform, ISlideBox, ISlideLayout, SlideLayout} from "../types/slides";

const SLIDE_LAYOUTS: Record<SlideLayout, ISlideLayout> = {
    title: {predefinedLayout: 'TITLE', title: 'CENTERED_TITLE', body: 'SUBTITLE'},
    section: {predefinedLayout: 'SECTION_HEADER', title: 'TITLE'},
    content: {predefinedLayout: 'TITLE_AND_BODY', title: 'TITLE', body: 'BODY'},
    'two-columns': {predefinedLayout: 'TITLE_AND_TWO_COLUMNS', title: 'TITLE', body: 'BODY', hasSecondBody: true},
    'title-only': {predefinedLayout: 'TITLE_ONLY', title: 'TITLE'},
    'big-number': {predefinedLayout: 'BIG_NUMBER', title: 'TITLE', body: 'BODY'},
    blank: {predefinedLayout: 'BLANK'},
};

// without a layout the text decides, so that no empty text boxes stay on the slide
const getLayoutName = ({layout, title, body, secondBody}: INewSlide): SlideLayout => {
    if (layout) return layout;
    if (secondBody) return 'two-columns';
    if (body) return 'content';
    return title ? 'title-only' : 'blank';
}

const BULLET_PRESET = 'BULLET_DISC_CIRCLE_SQUARE';

// Google makes a list inside a list from the tabs at the start of a line, and people write two spaces
const getListText = (text: string): string => text.replace(/^(?: {2}|\t)+/gm, (spaces: string) => '\t'.repeat(spaces.replace(/ {2}/g, '\t').length));

const getTextRequests = (objectId: string, text: string | undefined, hasBullets: boolean): slides_v1.Schema$Request[] => {
    if (!text) return [];
    if (!hasBullets) return [{insertText: {objectId, text}}];

    return [
        {insertText: {objectId, text: getListText(text)}},
        {createParagraphBullets: {objectId, textRange: {type: 'ALL'}, bulletPreset: BULLET_PRESET}},
    ];
}

// create-presentation and add-slides take new slides in the same way
const newSlideSchema = z.object({
    layout: z.enum(['title', 'section', 'content', 'two-columns', 'title-only', 'big-number', 'blank']).optional().describe('title is for the first slide, with the body as the subtitle. section has only a big title, big-number has a number as the title and a text under it. Leave it out to choose the layout by the given text'),
    title: z.string().optional().describe('The title of the slide'),
    body: z.string().optional().describe('The text of the slide. Each line is one point of the list, and a line that starts with two spaces is a point inside the one above it. About 6 short lines fit on a slide'),
    secondBody: z.string().optional().describe('The text of the right column, only for two-columns'),
    bullets: z.boolean().optional().default(true).describe('Set to false to show the body as normal text instead of a list'),
    notes: z.string().optional().describe('The speaker notes, which only the speaker sees'),
});

// the text of one box of a new slide. with a textBox the box is made here, otherwise it already comes from the layout
const getBoxRequests = (slideId: string, objectId: string, text: string | undefined, hasBullets: boolean, textBox: INewSlideTextBox | undefined): slides_v1.Schema$Request[] => {
    if (!text || !textBox) return getTextRequests(objectId, text, hasBullets);

    const {x, y, width, height, fontSize, bold = false, centered}: INewSlideTextBox = textBox;
    return [
        {
            createShape: {
                objectId,
                shapeType: 'TEXT_BOX',
                elementProperties: {
                    pageObjectId: slideId,
                    size: {width: {magnitude: width, unit: 'PT'}, height: {magnitude: height, unit: 'PT'}},
                    transform: {scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: 'PT'},
                },
            },
        },
        ...getTextRequests(objectId, text, hasBullets),
        {updateTextStyle: {objectId, textRange: {type: 'ALL'}, style: {bold, fontSize: {magnitude: fontSize, unit: 'PT'}}, fields: 'bold,fontSize'}},
        ...(centered ? [{updateParagraphStyle: {objectId, textRange: {type: 'ALL'}, style: {alignment: 'CENTER'}, fields: 'alignment'}}] : []),
    ];
}

// all requests for one new slide. the slide gets the given ID, so that its notes can be added later. without an index it goes to the end.
// a new presentation always has the layouts of Google, for any other one pickLayout gives a layout that it really has
const getNewSlideRequests = (slide: INewSlide, slideId: string, insertionIndex?: number, pickLayout?: (layoutName: SlideLayout) => IDeckLayout): slides_v1.Schema$Request[] => {
    const layoutName: SlideLayout = getLayoutName(slide);
    const layout: ISlideLayout = SLIDE_LAYOUTS[layoutName];
    const {title, body, secondBody, bullets} = slide;
    if ((title && !layout.title) || (body && !layout.body) || (secondBody && !layout.hasSecondBody)) {
        throw new Error(`The layout "${layoutName}" has no place for ${[title && !layout.title && 'a title', body && !layout.body && 'a body', secondBody && !layout.hasSecondBody && 'a second body'].filter(Boolean).join(' and ')}`);
    }

    // only the list layouts get bullets, a subtitle or the text under a big number looks wrong with them
    const hasBullets: boolean = bullets && ['content', 'two-columns'].includes(layoutName);
    const deckLayout: IDeckLayout | undefined = pickLayout?.(layoutName);
    const boxes: Omit<IDeckLayout, 'layoutId'> = deckLayout ?? {
        title: layout.title && {type: layout.title, index: 0},
        body: layout.body && {type: layout.body, index: 0},
        secondBody: layout.hasSecondBody && {type: 'BODY', index: 1},
        unused: [],
    };

    return [
        {
            createSlide: {
                objectId: slideId,
                insertionIndex,
                slideLayoutReference: deckLayout ? {layoutId: deckLayout.layoutId} : {predefinedLayout: layout.predefinedLayout},
                placeholderIdMappings: [
                    ...(boxes.title ? [{layoutPlaceholder: boxes.title, objectId: `${slideId}_title`}] : []),
                    ...(boxes.body ? [{layoutPlaceholder: boxes.body, objectId: `${slideId}_body`}] : []),
                    ...(boxes.secondBody ? [{layoutPlaceholder: boxes.secondBody, objectId: `${slideId}_body2`}] : []),
                    ...boxes.unused.map((layoutPlaceholder: slides_v1.Schema$Placeholder, i: number) => ({layoutPlaceholder, objectId: `${slideId}_unused${i}`})),
                ],
            },
        },
        ...boxes.unused.map((_: slides_v1.Schema$Placeholder, i: number) => ({deleteObject: {objectId: `${slideId}_unused${i}`}})),
        ...getBoxRequests(slideId, `${slideId}_title`, title, false, boxes.textBoxes?.title),
        ...getBoxRequests(slideId, `${slideId}_body`, body, hasBullets, boxes.textBoxes?.body),
        ...getBoxRequests(slideId, `${slideId}_body2`, secondBody, hasBullets, boxes.textBoxes?.secondBody),
    ];
}

// short, because every ID is read again and again and takes up context
const createObjectId = (kind: string): string => `${kind}_${randomUUID().slice(0, 8)}`;
const createSlideId = (): string => createObjectId('slide');

// Google makes the box for the speaker notes together with the slide, so its ID is only known after that
const addSpeakerNotes = async (slides: slides_v1.Slides, presentationId: string, notes: Map<string, string>): Promise<void> => {
    if (notes.size === 0) return;

    const {data} = await slides.presentations.get({
        presentationId,
        fields: 'slides(objectId,slideProperties.notesPage.notesProperties.speakerNotesObjectId)',
    });

    await slides.presentations.batchUpdate({
        presentationId,
        requestBody: {
            requests: (data.slides ?? []).filter(({objectId}: slides_v1.Schema$Page) => notes.has(objectId ?? '')).map(({objectId, slideProperties}: slides_v1.Schema$Page) => ({
                insertText: {
                    objectId: slideProperties?.notesPage?.notesProperties?.speakerNotesObjectId,
                    text: notes.get(objectId ?? ''),
                },
            })),
        },
    });
}

// the IDs of all slides in order, so the ID of slide 3 is at index 2
const getSlideIds = async (slides: slides_v1.Slides, presentationId: string): Promise<string[]> => {
    const {data} = await slides.presentations.get({presentationId, fields: 'slides(objectId)'});
    return (data.slides ?? []).map(({objectId}: slides_v1.Schema$Page) => objectId ?? '');
}

// people say "slide 3", but Google needs its ID. the result has the order of the presentation and no slide twice
const pickSlideIds = (slideIds: string[], slideNumbers: number[]): string[] => {
    const wrongNumber: number | undefined = slideNumbers.find((slideNumber: number) => slideNumber < 1 || slideNumber > slideIds.length);
    if (wrongNumber !== undefined) throw new Error(`There is no slide ${wrongNumber}, the presentation has ${slideIds.length} slide(s)`);

    return slideIds.filter((_: string, i: number) => slideNumbers.includes(i + 1));
}

// Google gives most sizes in EMU, and 12700 EMU are one point
const getPoints = (dimension: slides_v1.Schema$Dimension | null | undefined): number => (dimension?.magnitude ?? 0) / (dimension?.unit === 'PT' ? 1 : 12700);
const toPoints = (dimension: slides_v1.Schema$Dimension | null | undefined): number => Math.round(getPoints(dimension));

// the text as a person sees it: points of a list start with "- ", and links look like [text](address)
const getSlideText = (text: slides_v1.Schema$TextContent | null | undefined): string => (text?.textElements ?? []).map(({paragraphMarker, textRun, autoText}: slides_v1.Schema$TextElement) => {
    if (paragraphMarker) return paragraphMarker.bullet ? `${'  '.repeat(paragraphMarker.bullet.nestingLevel ?? 0)}- ` : '';
    // a line break inside a paragraph comes as a vertical tab
    const content: string = (textRun?.content ?? autoText?.content ?? '').replace(/\v/g, '\n');
    const url: string | null | undefined = textRun?.style?.link?.url;
    return url && content.trim() ? content.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_: string, before: string, linkText: string, after: string) => `${before}[${linkText}](${url})${after}`) : content;
}).join('').trimEnd();

// one line for each row. when a cell has several lines, the next lines line up with the text after "Row 0: "
const getTableText = (table: slides_v1.Schema$Table): string => (table.tableRows ?? []).map(({tableCells}: slides_v1.Schema$TableRow, i: number) => {
    const label: string = `Row ${i}: `;
    const cells: string = (tableCells ?? []).map(({text}: slides_v1.Schema$TableCell) => getSlideText(text) || '(empty)').join(' | ');
    return `${label}${cells.replace(/\n/g, `\n${' '.repeat(label.length)}`)}`;
}).join('\n');

// the place of an object inside a group is measured from the group, so this puts both together. the result is in points
const joinTransforms = (transform: slides_v1.Schema$AffineTransform | undefined, parent: IPointTransform | undefined): IPointTransform => {
    const {scaleX = 0, scaleY = 0, shearX = 0, shearY = 0, translateX = 0, translateY = 0, unit}: slides_v1.Schema$AffineTransform = transform ?? {scaleX: 1, scaleY: 1};
    const own: IPointTransform = {
        scaleX: scaleX ?? 0,
        scaleY: scaleY ?? 0,
        shearX: shearX ?? 0,
        shearY: shearY ?? 0,
        x: getPoints({magnitude: translateX, unit}),
        y: getPoints({magnitude: translateY, unit}),
    };
    if (!parent) return own;

    return {
        scaleX: parent.scaleX * own.scaleX + parent.shearX * own.shearY,
        shearX: parent.scaleX * own.shearX + parent.shearX * own.scaleY,
        shearY: parent.shearY * own.scaleX + parent.scaleY * own.shearY,
        scaleY: parent.shearY * own.shearX + parent.scaleY * own.scaleY,
        x: parent.scaleX * own.x + parent.shearX * own.y + parent.x,
        y: parent.shearY * own.x + parent.scaleY * own.y + parent.y,
    };
}

// the space that an object takes up on the slide, also when it is turned or mirrored
const getElementBox = ({size, table, elementGroup, transform}: slides_v1.Schema$PageElement, parent?: IPointTransform): ISlideBox => {
    const place: IPointTransform = joinTransforms(transform, parent);
    const {scaleX, scaleY, shearX, shearY, x, y}: IPointTransform = place;

    // Google gives no size for a group, so this is the space around all objects in it
    if (elementGroup) {
        const boxes: ISlideBox[] = (elementGroup.children ?? []).map((child: slides_v1.Schema$PageElement) => getElementBox(child, place));
        const [left, top]: number[] = [Math.min(...boxes.map((box: ISlideBox) => box.x)), Math.min(...boxes.map((box: ISlideBox) => box.y))];
        return {
            x: left,
            y: top,
            width: Math.max(...boxes.map((box: ISlideBox) => box.x + box.width)) - left,
            height: Math.max(...boxes.map((box: ISlideBox) => box.y + box.height)) - top,
        };
    }

    // the size of a table is only right in its columns and rows
    if (table) {
        return {
            x,
            y,
            width: (table.tableColumns ?? []).reduce((sum: number, {columnWidth}: slides_v1.Schema$TableColumnProperties) => sum + getPoints(columnWidth), 0),
            height: (table.tableRows ?? []).reduce((sum: number, {rowHeight}: slides_v1.Schema$TableRow) => sum + getPoints(rowHeight), 0),
        };
    }

    const [width, height]: number[] = [getPoints(size?.width), getPoints(size?.height)];
    const xParts: number[] = [scaleX * width, shearX * height];
    const yParts: number[] = [shearY * width, scaleY * height];
    const getStart = (start: number, parts: number[]): number => start + parts.reduce((sum: number, part: number) => sum + Math.min(part, 0), 0);
    const getLength = (parts: number[]): number => parts.reduce((sum: number, part: number) => sum + Math.abs(part), 0);
    return {x: getStart(x, xParts), y: getStart(y, yParts), width: getLength(xParts), height: getLength(yParts)};
}

// what kind of object it is, in a few words
const getElementName = ({shape, image, video, table, sheetsChart, wordArt, elementGroup, line}: slides_v1.Schema$PageElement): string => {
    if (line) return 'Line';
    if (table) return `Table ${table.rows}×${table.columns}`;
    if (image) return 'Image';
    if (video) return `Video ${video.source === 'YOUTUBE' ? `https://www.youtube.com/watch?v=${video.id}` : `from Drive, file ${video.id}`}`;
    if (sheetsChart) return `Chart ${sheetsChart.chartId} from the Google Sheet ${sheetsChart.spreadsheetId}`;
    if (wordArt) return 'Word art';
    if (elementGroup) return 'Group';
    const placeholderType: string | null | undefined = shape?.placeholder?.type;
    if (placeholderType) return `${placeholderType.replace('CENTERED_', '').charAt(0)}${placeholderType.replace('CENTERED_', '').slice(1).replace(/_/g, ' ').toLowerCase()} box`;
    return shape?.shapeType === 'TEXT_BOX' ? 'Text box' : `Shape ${shape?.shapeType ?? 'of an unknown kind'}`;
}

// one object of a slide with its ID and text. lines and arrows have nothing to read, so they are only shown with their positions
const getElementText = (element: slides_v1.Schema$PageElement, showPositions: boolean, parent?: IPointTransform): string => {
    const {objectId, title, description, transform, shape, table, line, wordArt, elementGroup} = element;
    if (line && !showPositions) return '';

    const altText: string = [title, description].filter(Boolean).join(', ');
    const place: IPointTransform = joinTransforms(transform, parent);
    const {x, y, width, height}: ISlideBox = getElementBox(element, parent);
    const position: string = showPositions ? `, at ${Math.round(x)},${Math.round(y)}, size ${Math.round(width)}×${Math.round(height)}` : '';
    const head: string = `• ${getElementName(element)}${altText ? ` "${altText}"` : ''} → \`${objectId}\`${position}`;
    const children: string[] = (elementGroup?.children ?? []).map((child: slides_v1.Schema$PageElement) => getElementText(child, showPositions, place)).filter(Boolean);
    const text: string = table ? getTableText(table) : wordArt?.renderedText ?? (shape ? getSlideText(shape.text) || (shape.placeholder ? '(empty)' : '') : children.join('\n'));
    return text ? `${head}\n${text.replace(/^/gm, '  ')}` : head;
}

export {SLIDE_LAYOUTS, BULLET_PRESET, getListText, getLayoutName, newSlideSchema, getNewSlideRequests, createObjectId, createSlideId, addSpeakerNotes, getSlideIds, pickSlideIds, getPoints, toPoints, getSlideText, getElementBox, getElementText};
