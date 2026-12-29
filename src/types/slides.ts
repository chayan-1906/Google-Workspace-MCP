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

// which text boxes a layout has, with the names Google gives them
export interface ISlideLayout {
    predefinedLayout: string;
    title?: string;
    body?: string;
    hasSecondBody?: boolean;
}
