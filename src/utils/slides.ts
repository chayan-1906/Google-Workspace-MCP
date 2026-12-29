import {randomUUID} from "crypto";
import type {slides_v1} from "googleapis";
import {INewSlide, ISlideLayout, SlideLayout} from "../types/slides";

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

const getTextRequests = (objectId: string, text: string | undefined, hasBullets: boolean): slides_v1.Schema$Request[] => {
    if (!text) return [];
    if (!hasBullets) return [{insertText: {objectId, text}}];

    return [
        // Google makes a list inside a list from the tabs at the start of a line
        {insertText: {objectId, text: text.replace(/^(?: {2}|\t)+/gm, (spaces: string) => '\t'.repeat(spaces.replace(/ {2}/g, '\t').length))}},
        {createParagraphBullets: {objectId, textRange: {type: 'ALL'}, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE'}},
    ];
}

// all requests for one new slide. the slide gets the given ID, so that its notes can be added later
const getNewSlideRequests = (slide: INewSlide, slideId: string): slides_v1.Schema$Request[] => {
    const layoutName: SlideLayout = getLayoutName(slide);
    const layout: ISlideLayout = SLIDE_LAYOUTS[layoutName];
    const {title, body, secondBody, bullets} = slide;
    if ((title && !layout.title) || (body && !layout.body) || (secondBody && !layout.hasSecondBody)) {
        throw new Error(`The layout "${layoutName}" has no place for ${[title && !layout.title && 'a title', body && !layout.body && 'a body', secondBody && !layout.hasSecondBody && 'a second body'].filter(Boolean).join(' and ')}`);
    }

    // only the list layouts get bullets, a subtitle or the text under a big number looks wrong with them
    const hasBullets: boolean = bullets && ['content', 'two-columns'].includes(layoutName);
    return [
        {
            createSlide: {
                objectId: slideId,
                slideLayoutReference: {predefinedLayout: layout.predefinedLayout},
                placeholderIdMappings: [
                    ...(layout.title ? [{layoutPlaceholder: {type: layout.title, index: 0}, objectId: `${slideId}_title`}] : []),
                    ...(layout.body ? [{layoutPlaceholder: {type: layout.body, index: 0}, objectId: `${slideId}_body`}] : []),
                    ...(layout.hasSecondBody ? [{layoutPlaceholder: {type: 'BODY', index: 1}, objectId: `${slideId}_body2`}] : []),
                ],
            },
        },
        ...getTextRequests(`${slideId}_title`, title, false),
        ...getTextRequests(`${slideId}_body`, body, hasBullets),
        ...getTextRequests(`${slideId}_body2`, secondBody, hasBullets),
    ];
}

const createSlideId = (): string => randomUUID();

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

export {getNewSlideRequests, createSlideId, addSpeakerNotes};
