import {z} from "zod";
import type {slides_v1} from "googleapis";
import {getPlainTextColor} from "./slidesTheme";
import {getElementBox, getPoints} from "./slides";
import {getColor, getTextStyleRequests} from "./slidesText";
import {IFoundSlideObject, INewSlideObject, ISlideBox, ISlideObjectLook, ISlideText, SlideBoxChange} from "../types/slides";

const fillOrNoneSchema = z.string().regex(/^(none|#[0-9a-f]{6})$/i, 'Write the colour like #FF0000, or none');

// add-slide-objects and update-slide-object take colours and borders in the same way
const slideObjectLookSchema = {
    fillColor: fillOrNoneSchema.optional().describe('The colour inside a shape, text box or table, like #FFEE00, or none'),
    borderColor: fillOrNoneSchema.optional().describe('The colour of the border, like #000000, or none. For a line it is the colour of the line'),
    borderWidth: z.number().positive().optional().describe('The width of the border or line in points'),
};

const toDimension = (points: number): slides_v1.Schema$Dimension => ({magnitude: points, unit: 'PT'});

const isNone = (color: string | undefined): boolean => color?.toLowerCase() === 'none';

// what Google calls the border of a shape, image or video
const getOutline = ({borderColor, borderWidth}: ISlideObjectLook): { outline: slides_v1.Schema$Outline; fields: string[] } => {
    if (isNone(borderColor)) return {outline: {propertyState: 'NOT_RENDERED'}, fields: ['outline.propertyState']};
    return {
        outline: {
            ...(borderColor ? {outlineFill: {solidFill: {color: getColor(borderColor)}}} : {}),
            ...(borderWidth ? {weight: toDimension(borderWidth)} : {}),
        },
        fields: [...(borderColor ? ['outline.outlineFill.solidFill.color'] : []), ...(borderWidth ? ['outline.weight'] : [])],
    };
}

// every kind of object has its own request for the same colours and borders
const getLookRequests = (objectId: string, kind: string, look: ISlideObjectLook): slides_v1.Schema$Request[] => {
    const {fillColor, borderColor, borderWidth} = look;
    if (!fillColor && !borderColor && !borderWidth) return [];
    if (fillColor && !['shape', 'text', 'table'].includes(kind)) throw new Error(`An object of the type ${kind} has no fill colour`);

    const {outline, fields} = getOutline(look);
    switch (kind) {
        case 'text':
        case 'shape': {
            const shapeBackgroundFill: slides_v1.Schema$ShapeBackgroundFill = fillColor && !isNone(fillColor) ? {solidFill: {color: getColor(fillColor)}} : {propertyState: 'NOT_RENDERED'};
            const fillFields: string[] = fillColor ? [isNone(fillColor) ? 'shapeBackgroundFill.propertyState' : 'shapeBackgroundFill.solidFill.color'] : [];
            return [{updateShapeProperties: {objectId, shapeProperties: {shapeBackgroundFill, outline}, fields: [...fillFields, ...fields].join(',')}}];
        }
        case 'image':
            return [{updateImageProperties: {objectId, imageProperties: {outline}, fields: fields.join(',')}}];
        case 'video':
            return [{updateVideoProperties: {objectId, videoProperties: {outline}, fields: fields.join(',')}}];
        case 'line': {
            if (isNone(borderColor)) throw new Error('A line needs a colour');
            const lineProperties: slides_v1.Schema$LineProperties = {
                ...(borderColor ? {lineFill: {solidFill: {color: getColor(borderColor)}}} : {}),
                ...(borderWidth ? {weight: toDimension(borderWidth)} : {}),
            };
            return [{updateLineProperties: {objectId, lineProperties, fields: [...(borderColor ? ['lineFill.solidFill.color'] : []), ...(borderWidth ? ['weight'] : [])].join(',')}}];
        }
        case 'table': {
            // the border of a table can't be taken away, so it becomes invisible
            const tableBorderFill: slides_v1.Schema$TableBorderFill = {solidFill: isNone(borderColor) ? {alpha: 0} : {color: borderColor ? getColor(borderColor) : undefined, alpha: 1}};
            const borderFields: string[] = [...(borderColor ? [isNone(borderColor) ? 'tableBorderFill.solidFill.alpha' : 'tableBorderFill.solidFill'] : []), ...(borderWidth ? ['weight'] : [])];
            const tableCellBackgroundFill: slides_v1.Schema$TableCellBackgroundFill = fillColor && !isNone(fillColor) ? {solidFill: {color: getColor(fillColor)}} : {propertyState: 'NOT_RENDERED'};
            return [
                ...(fillColor ? [{updateTableCellProperties: {objectId, tableCellProperties: {tableCellBackgroundFill}, fields: isNone(fillColor) ? 'tableCellBackgroundFill.propertyState' : 'tableCellBackgroundFill.solidFill.color'}}] : []),
                ...(borderFields.length > 0 ? [{updateTableBorderProperties: {objectId, borderPosition: 'ALL', tableBorderProperties: {tableBorderFill, weight: borderWidth ? toDimension(borderWidth) : undefined}, fields: borderFields.join(',')}}] : []),
            ];
        }
        default:
            throw new Error(`The colours and border of an object of the type ${kind} can't be changed`);
    }
}

const getElementKind = ({shape, image, video, line, table, sheetsChart, elementGroup}: slides_v1.Schema$PageElement): string => {
    if (shape) return 'shape';
    if (image) return 'image';
    if (video) return 'video';
    if (line) return 'line';
    if (table) return 'table';
    if (sheetsChart) return 'chart';
    return elementGroup ? 'group' : 'word art';
}

const findSlideObject = (elements: slides_v1.Schema$PageElement[], objectId: string, groupId?: string): IFoundSlideObject | undefined => {
    for (const element of elements) {
        if (element.objectId === objectId) return {element, box: getElementBox(element), groupId};
        const found: IFoundSlideObject | undefined = findSlideObject(element.elementGroup?.children ?? [], objectId, groupId ?? element.objectId ?? undefined);
        if (found) return found;
    }
    return undefined;
}

// moves and stretches an object from its old box into the new one. an image, video or chart keeps its shape when only one side is given
const getMoveRequests = (element: slides_v1.Schema$PageElement, box: ISlideBox, change: SlideBoxChange): slides_v1.Schema$Request[] => {
    const kind: string = getElementKind(element);
    const objectId: string = element.objectId ?? '';
    const keepsShape: boolean = ['image', 'video', 'chart'].includes(kind);
    const givenScaleX: number | undefined = change.width && box.width ? change.width / box.width : undefined;
    const givenScaleY: number | undefined = change.height && box.height ? change.height / box.height : undefined;
    const scaleX: number = givenScaleX ?? (keepsShape ? givenScaleY : undefined) ?? 1;
    const scaleY: number = givenScaleY ?? (keepsShape ? givenScaleX : undefined) ?? 1;
    const isTable: boolean = kind === 'table';
    // Google does not stretch a table, its columns and rows have to change instead
    const transform: slides_v1.Schema$AffineTransform = {
        scaleX: isTable ? 1 : scaleX,
        scaleY: isTable ? 1 : scaleY,
        translateX: (change.x ?? box.x) - (isTable ? 1 : scaleX) * box.x,
        translateY: (change.y ?? box.y) - (isTable ? 1 : scaleY) * box.y,
        unit: 'PT',
    };

    return [
        {updatePageElementTransform: {objectId, applyMode: 'RELATIVE', transform}},
        ...(isTable && scaleX !== 1 ? (element.table?.tableColumns ?? []).map(({columnWidth}: slides_v1.Schema$TableColumnProperties, i: number) => ({
            updateTableColumnProperties: {objectId, columnIndices: [i], tableColumnProperties: {columnWidth: toDimension(getPoints(columnWidth) * scaleX)}, fields: 'columnWidth'},
        })) : []),
        ...(isTable && scaleY !== 1 ? (element.table?.tableRows ?? []).map(({rowHeight}: slides_v1.Schema$TableRow, i: number) => ({
            updateTableRowProperties: {objectId, rowIndices: [i], tableRowProperties: {minRowHeight: toDimension(getPoints(rowHeight) * scaleY)}, fields: 'minRowHeight'},
        })) : []),
    ];
}

const getYouTubeId = (url: string): string => {
    const id: string | undefined = url.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([\w-]{11})/)?.[1];
    if (!id) throw new Error(`"${url}" is not a YouTube address. Write it like https://www.youtube.com/watch?v=...`);
    return id;
}

// all requests for one new object on a slide
const getNewObjectRequests = (newObject: INewSlideObject, objectId: string, pageObjectId: string): slides_v1.Schema$Request[] => {
    const {type, x = 0, y = 0, width, height, text, textStyle, shapeType, url, data, endX, endY, arrow, spreadsheetId, chartId} = newObject;
    const need = <T, >(value: T | undefined, name: string): T => {
        if (value === undefined || value === '') throw new Error(`An object of the type ${type} needs ${name}`);
        return value;
    };
    const getElementProperties = (boxWidth: number, boxHeight: number): slides_v1.Schema$PageElementProperties => ({
        pageObjectId,
        size: {width: toDimension(boxWidth), height: toDimension(boxHeight)},
        transform: {scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: 'PT'},
    });
    const lookRequests: slides_v1.Schema$Request[] = getLookRequests(objectId, type, newObject);
    const {fillColor} = newObject;
    // Google makes the text of shapes and tables always black, which can't be read in a dark theme or on a dark fill
    const getDefaultColorRequests = (place: Omit<ISlideText, 'text'>): slides_v1.Schema$Request[] => {
        const hasFill: boolean = !!fillColor && !isNone(fillColor);
        if (textStyle?.color || (type === 'text' && !hasFill)) return [];
        const opaqueColor: slides_v1.Schema$OpaqueColor = hasFill ? getColor(getPlainTextColor(fillColor!)) : {themeColor: 'DARK1'};
        return [{updateTextStyle: {...place, textRange: {type: 'ALL'}, style: {foregroundColor: {opaqueColor}}, fields: 'foregroundColor'}}];
    };
    const textRequests: slides_v1.Schema$Request[] = text ? [
        {insertText: {objectId, text}},
        ...getDefaultColorRequests({objectId}),
        ...(textStyle ? getTextStyleRequests({objectId}, {type: 'ALL'}, textStyle) : []),
    ] : [];

    switch (type) {
        case 'text':
            need(text, 'a text');
            return [{createShape: {objectId, shapeType: 'TEXT_BOX', elementProperties: getElementProperties(need(width, 'a width'), need(height, 'a height'))}}, ...textRequests, ...lookRequests];
        case 'shape':
            return [{createShape: {objectId, shapeType: shapeType ?? 'RECTANGLE', elementProperties: getElementProperties(need(width, 'a width'), need(height, 'a height'))}}, ...textRequests, ...lookRequests];
        case 'image':
            if (!width !== !height) throw new Error('Give both width and height for an image, or none of them');
            return [{
                createImage: {
                    objectId,
                    url: need(url, 'a url'),
                    elementProperties: width && height ? getElementProperties(width, height) : {pageObjectId, transform: {scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: 'PT'}},
                },
            }, ...lookRequests];
        case 'video':
            return [{createVideo: {objectId, source: 'YOUTUBE', id: getYouTubeId(need(url, 'a url')), elementProperties: getElementProperties(need(width, 'a width'), need(height, 'a height'))}}, ...lookRequests];
        case 'chart':
            return [{
                createSheetsChart: {
                    objectId,
                    spreadsheetId: need(spreadsheetId, 'a spreadsheetId'),
                    chartId: need(chartId, 'a chartId'),
                    linkingMode: 'LINKED',
                    elementProperties: getElementProperties(need(width, 'a width'), need(height, 'a height')),
                },
            }, ...lookRequests];
        case 'line': {
            const [toX, toY]: number[] = [need(endX, 'an endX'), need(endY, 'an endY')];
            return [
                {
                    createLine: {
                        objectId,
                        lineCategory: 'STRAIGHT',
                        elementProperties: {
                            pageObjectId,
                            size: {width: toDimension(Math.abs(toX - x)), height: toDimension(Math.abs(toY - y))},
                            // a line that goes to the left or up is a mirrored one
                            transform: {scaleX: toX < x ? -1 : 1, scaleY: toY < y ? -1 : 1, translateX: x, translateY: y, unit: 'PT'},
                        },
                    },
                },
                ...(arrow && arrow !== 'none' ? [{
                    updateLineProperties: {
                        objectId,
                        lineProperties: {startArrow: arrow === 'end' ? 'NONE' : 'FILL_ARROW', endArrow: arrow === 'start' ? 'NONE' : 'FILL_ARROW'},
                        fields: 'startArrow,endArrow',
                    },
                }] : []),
                ...lookRequests,
            ];
        }
        case 'table': {
            const cells: string[][] = need(data, 'data');
            const columns: number = Math.max(0, ...cells.map((row: string[]) => row.length));
            if (columns === 0) throw new Error('The data of a table needs at least one cell');
            return [
                {createTable: {objectId, rows: cells.length, columns, elementProperties: getElementProperties(need(width, 'a width'), height ?? cells.length * 20)}},
                ...cells.flatMap((row: string[], rowIndex: number) => row.flatMap((cellText: string, columnIndex: number) => {
                    const place = {objectId, cellLocation: {rowIndex, columnIndex}};
                    return cellText ? [
                        {insertText: {...place, text: cellText}},
                        ...getDefaultColorRequests(place),
                        ...(textStyle ? getTextStyleRequests(place, {type: 'ALL'}, textStyle) : []),
                    ] : [];
                })),
                ...lookRequests,
            ];
        }
    }
}

export {slideObjectLookSchema, getLookRequests, getElementKind, findSlideObject, getMoveRequests, getNewObjectRequests};
