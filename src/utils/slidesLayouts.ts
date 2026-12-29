import type {slides_v1} from "googleapis";
import {getPoints, SLIDE_LAYOUTS} from "./slides";
import {IDeckLayout, INewSlideTextBox, ISlideLayout, SlideLayout} from "../types/slides";

// a theme from a company or from PowerPoint has its own layouts. these are the names that Google gives to the ones that look the same
const LAYOUT_NAMES: Record<SlideLayout, string[]> = {
    title: ['TITLE'],
    section: ['SECTION_HEADER'],
    content: ['TITLE_AND_BODY', 'OBJECT'],
    'two-columns': ['TITLE_AND_TWO_COLUMNS', 'TWO_OBJECTS'],
    'title-only': ['TITLE_ONLY'],
    'big-number': ['BIG_NUMBER'],
    blank: ['BLANK'],
};

// these have a title and a text too, but the text is small, turned or not below the title
const SPECIAL_LAYOUTS = /VERTICAL|CAPTION|SECTION|POINT|NUMBER|COLUMN/i;

// Google does not put these on a new slide
const FOOTER_TYPES = ['SLIDE_NUMBER', 'FOOTER', 'DATE_AND_TIME', 'HEADER'];

const getPlaceholders = ({pageElements}: slides_v1.Schema$Page): slides_v1.Schema$Placeholder[] => (pageElements ?? [])
    .flatMap(({shape, image}: slides_v1.Schema$PageElement) => shape?.placeholder ?? image?.placeholder ?? [])
    .filter(({type}: slides_v1.Schema$Placeholder) => !FOOTER_TYPES.includes(type ?? ''))
    .map(({type, index}: slides_v1.Schema$Placeholder) => ({type, index: index ?? 0}))
    .sort((a: slides_v1.Schema$Placeholder, b: slides_v1.Schema$Placeholder) => a.index! - b.index!);

const getTitleTop = ({pageElements}: slides_v1.Schema$Page): number => {
    const transform: slides_v1.Schema$AffineTransform | undefined = (pageElements ?? []).find(({shape}: slides_v1.Schema$PageElement) => shape?.placeholder?.type === 'TITLE')?.transform;
    return getPoints({magnitude: transform?.translateY, unit: transform?.unit});
}

const getTextBoxes = (layoutName: SlideLayout, width: number, height: number): IDeckLayout['textBoxes'] => {
    const side: number = width * 0.05;
    const fullWidth: number = width - 2 * side;
    const columnWidth: number = (fullWidth - side) / 2;
    const title: INewSlideTextBox = {x: side, y: height * 0.06, width: fullWidth, height: height * 0.13, fontSize: 26, bold: true};
    const body: INewSlideTextBox = {x: side, y: height * 0.23, width: fullWidth, height: height * 0.65, fontSize: 18};

    return {
        title: {title: {...title, y: height * 0.3, height: height * 0.2, fontSize: 40, centered: true}, body: {...body, y: height * 0.52, height: height * 0.12, fontSize: 20, centered: true}},
        section: {title: {...title, y: height * 0.4, height: height * 0.2, fontSize: 36}},
        content: {title, body},
        'two-columns': {title, body: {...body, width: columnWidth}, secondBody: {...body, x: 2 * side + columnWidth, width: columnWidth}},
        'title-only': {title},
        'big-number': {title: {...title, y: height * 0.22, height: height * 0.35, fontSize: 96, centered: true}, body: {...body, y: height * 0.6, height: height * 0.2, centered: true}},
        blank: undefined,
    }[layoutName];
}

// gives a function that finds the best layout of this presentation for a new slide. slideIndex is the place of the first new slide
const getLayoutPicker = ({slides = [], layouts = [], pageSize}: slides_v1.Schema$Presentation, slideIndex: number): (layoutName: SlideLayout) => IDeckLayout => {
    // a presentation can have several themes, and Google only accepts the layouts of the one that the slide before has
    const neighbour: slides_v1.Schema$Page | undefined = slides[slideIndex - 1] ?? slides[0];
    const masterId: string | null | undefined = neighbour?.slideProperties?.masterObjectId ?? layouts[0]?.layoutProperties?.masterObjectId;
    const themeLayouts: slides_v1.Schema$Page[] = layouts.filter(({layoutProperties}: slides_v1.Schema$Page) => layoutProperties?.masterObjectId === masterId);

    const matchLayout = (page: slides_v1.Schema$Page, layoutName: SlideLayout, needsSameBoxes: boolean): IDeckLayout | undefined => {
        const layout: ISlideLayout = SLIDE_LAYOUTS[layoutName];
        const placeholders: slides_v1.Schema$Placeholder[] = getPlaceholders(page);
        const title: slides_v1.Schema$Placeholder | undefined = placeholders.find(({type}: slides_v1.Schema$Placeholder) => type === 'TITLE' || type === 'CENTERED_TITLE');
        const bodies: slides_v1.Schema$Placeholder[] = placeholders.filter(({type}: slides_v1.Schema$Placeholder) => type === 'BODY' || type === 'SUBTITLE');
        const [body, secondBody]: slides_v1.Schema$Placeholder[] = [...(layout.body ? bodies.slice(0, 1) : []), ...(layout.hasSecondBody ? bodies.slice(1, 2) : [])];
        if ((layout.title && !title) || (layout.body && !body) || (layout.hasSecondBody && !secondBody)) return undefined;

        const used: (slides_v1.Schema$Placeholder | undefined)[] = [layout.title ? title : undefined, body, secondBody];
        const unused: slides_v1.Schema$Placeholder[] = placeholders.filter((placeholder: slides_v1.Schema$Placeholder) => !used.includes(placeholder));
        // some themes have a cover picture in a layout with the name "Blank", but that one has a box for a title
        if (layoutName === 'blank' && unused.length > 0) return undefined;
        // without a known name only the same kinds of boxes show what the layout is for, and a title in the lower part means a cover
        if (needsSameBoxes && (unused.length > 0 || title?.type !== layout.title || (body && body.type !== layout.body))) return undefined;
        if (needsSameBoxes && layoutName !== 'title' && getTitleTop(page) > getPoints(pageSize?.height) / 3) return undefined;
        return {layoutId: page.objectId!, title: used[0], body, secondBody, unused};
    };

    return (layoutName: SlideLayout): IDeckLayout => {
        const getName = ({layoutProperties}: slides_v1.Schema$Page): string => layoutProperties?.name ?? '';
        const named: slides_v1.Schema$Page[] = LAYOUT_NAMES[layoutName].flatMap((name: string) => themeLayouts.filter((page: slides_v1.Schema$Page) => getName(page) === name));
        const others: slides_v1.Schema$Page[] = ['title', 'content', 'two-columns', 'title-only'].includes(layoutName) ? themeLayouts.filter((page: slides_v1.Schema$Page) => !SPECIAL_LAYOUTS.test(getName(page))) : [];
        const matches: (IDeckLayout | undefined)[] = [
            ...named.map((page: slides_v1.Schema$Page) => matchLayout(page, layoutName, false)),
            ...others.map((page: slides_v1.Schema$Page) => matchLayout(page, layoutName, true)),
        ];
        const match: IDeckLayout | undefined = matches.find((deckLayout: IDeckLayout | undefined) => deckLayout);
        if (match) return match;

        // no layout has the right boxes, so the slide gets normal text boxes on the emptiest background: like the slide before, or else a blank one
        const usedLayout: slides_v1.Schema$Page | undefined = themeLayouts.find(({objectId}: slides_v1.Schema$Page) => objectId === neighbour?.slideProperties?.layoutObjectId);
        const blankLayouts: slides_v1.Schema$Page[] = themeLayouts.filter((page: slides_v1.Schema$Page) => getName(page).startsWith('BLANK'));
        const candidates: slides_v1.Schema$Page[] = [...(usedLayout ? [usedLayout] : []), ...blankLayouts, ...themeLayouts];
        const background: slides_v1.Schema$Page | undefined = candidates.find((page: slides_v1.Schema$Page) => getPlaceholders(page).length === 0) ?? candidates[0];
        if (!background) throw new Error('The theme of this presentation has no layouts');

        return {
            layoutId: background.objectId!,
            unused: getPlaceholders(background),
            textBoxes: getTextBoxes(layoutName, getPoints(pageSize?.width), getPoints(pageSize?.height)),
        };
    };
}

export {getLayoutPicker};
