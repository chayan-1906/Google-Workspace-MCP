// create-presentation:: the layouts of Google that a new slide can have
export type SlideLayout = 'title' | 'section' | 'content' | 'two-columns' | 'title-only' | 'big-number' | 'blank';

// create-presentation:: the text of one new slide
export interface INewSlide {
    layout?: SlideLayout;
    title?: string;
    body?: string;
    secondBody?: string;
    bullets: boolean;
    notes?: string;
}

// get-presentation-content:: how an object is placed, stretched and turned on a slide, with x and y in points
export interface IPointTransform {
    scaleX: number;
    scaleY: number;
    shearX: number;
    shearY: number;
    x: number;
    y: number;
}

// set-slide-text, style-slide-text:: a text box or shape, one cell of a table, or the speaker notes of a slide
export interface ISlideTextTarget {
    objectId?: string;
    cell?: { row: number; column: number; };
    notesOfSlide?: number;
}

// one text on a slide, in the way Google needs it to change it. an empty text box has no text
export interface ISlideText {
    objectId: string;
    cellLocation?: { rowIndex: number; columnIndex: number; };
    text?: any;
}

// find-and-replace-slides, style-slide-text:: a found text with the style of its first letter
export interface ISlideTextMatch extends ISlideText {
    startIndex: number;
    endIndex: number;
    match: string;
    style?: any;
}

// style-slide-text:: only the given fields change
export interface ISlideTextStyle {
    fontFamily?: string;
    fontSize?: number;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    color?: string;
    highlightColor?: string;
    link?: string;
    alignment?: 'left' | 'center' | 'right' | 'justified';
}

// which text boxes a layout has, with the names Google gives them
export interface ISlideLayout {
    predefinedLayout: string;
    title?: string;
    body?: string;
    hasSecondBody?: boolean;
}
