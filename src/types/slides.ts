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

// the space that an object takes up on a slide, in points from the top left corner
export interface ISlideBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

// update-slide-object:: only the given fields change
export type SlideBoxChange = Partial<ISlideBox>;

// add-slide-objects, update-slide-object:: colours like #FF0000, or none
export interface ISlideObjectLook {
    fillColor?: string;
    borderColor?: string;
    borderWidth?: number;
}

// add-slide-objects:: one new object. which fields it needs depends on its type
export interface INewSlideObject extends ISlideObjectLook, SlideBoxChange {
    type: 'text' | 'shape' | 'image' | 'table' | 'line' | 'video' | 'chart';
    text?: string;
    textStyle?: ISlideTextStyle;
    shapeType?: string;
    url?: string;
    data?: string[][];
    endX?: number;
    endY?: number;
    arrow?: 'none' | 'end' | 'start' | 'both';
    spreadsheetId?: string;
    chartId?: number;
}

// an object with the ID of the group around it, if there is one
export interface IFoundSlideObject {
    element: any;
    box: ISlideBox;
    groupId?: string;
}

export type SlideDirection = 'left' | 'right' | 'top' | 'bottom';

export type SlideTransition = 'none' | 'fade' | 'dissolve' | 'slide-from-right' | 'slide-from-left';

// set-slide-animations:: one animation of an object. the duration is in seconds
export interface ISlideAnimation {
    objectId: string;
    effect: 'appear' | 'fade-in' | 'fly-in' | 'zoom-in' | 'disappear' | 'fade-out' | 'fly-out' | 'zoom-out' | 'spin';
    start: 'on-click' | 'with-previous' | 'after-previous';
    duration: number;
    direction?: SlideDirection;
    lineByLine: boolean;
}

// an animation with the number of its object in the PowerPoint file. paragraphs has the lines that come one by one
export interface ISlideAnimationTarget {
    animation: ISlideAnimation;
    shapeId: string;
    paragraphs?: number[];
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

// add-slides:: a normal text box, for a theme that has no layout for it
export interface INewSlideTextBox extends ISlideBox {
    fontSize: number;
    bold?: boolean;
    centered?: boolean;
}

// add-slides:: a layout that the presentation really has, and which of its boxes get the text. the unused ones are deleted from the new slide
export interface IDeckLayout {
    layoutId: string;
    title?: any;
    body?: any;
    secondBody?: any;
    unused: any[];
    textBoxes?: { title: INewSlideTextBox; body?: INewSlideTextBox; secondBody?: INewSlideTextBox; };
}

// set-slides-theme:: colours like #FF0000 and names of fonts. only the given fields change
export interface ISlidesTheme {
    backgroundColor?: string;
    textColor?: string;
    secondTextColor?: string;
    titleColor?: string;
    accentColors?: string[];
    linkColor?: string;
    titleFont?: string;
    boldTitles?: boolean;
    bodyFont?: string;
}
