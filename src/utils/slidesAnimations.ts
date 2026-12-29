import {Readable} from "stream";
import type {Auth, drive_v3, slides_v1} from "googleapis";
import {strFromU8, strToU8, unzipSync, zipSync} from "fflate";
import {createObjectId, getElementBox} from "./slides";
import {ISlideAnimation, ISlideAnimationTarget, ISlideBox, SlideDirection, SlideTransition} from "../types/slides";

// the Slides API has no animations. but Google keeps them when a PowerPoint file becomes a presentation, so all of this works on that file
const POWERPOINT_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

type PowerPointFile = Record<string, Uint8Array>;

const TRANSITIONS: Record<SlideTransition, string> = {
    none: '',
    fade: '<p:transition spd="med"><p:fade/></p:transition>',
    dissolve: '<p:transition spd="med"><p:dissolve/></p:transition>',
    'slide-from-right': '<p:transition spd="med"><p:push dir="l"/></p:transition>',
    'slide-from-left': '<p:transition spd="med"><p:push dir="r"/></p:transition>',
};

const TRANSITION_PATTERN = /<mc:AlternateContent(?:(?!<\/mc:AlternateContent>)[\s\S])*?<p:transition[\s\S]*?<\/mc:AlternateContent>|<p:transition(?:[^>]*\/>|[\s\S]*?<\/p:transition>)/;
const TIMING_PATTERN = /<p:timing(?:\s*\/>|[\s\S]*?<\/p:timing>)/;

// where an object stands when it is just outside the slide, and which of its two places that changes
const OUTSIDE_PLACES: Record<SlideDirection, [string, string]> = {
    left: ['ppt_x', '0-#ppt_w/2'],
    right: ['ppt_x', '1+#ppt_w/2'],
    top: ['ppt_y', '0-#ppt_h/2'],
    bottom: ['ppt_y', '1+#ppt_h/2'],
};

const downloadPowerPoint = async (drive: drive_v3.Drive, presentationId: string, auth: Auth.OAuth2Client): Promise<PowerPointFile> => {
    // this link also works for presentations that are too big for files.export
    const {data: file} = await drive.files.get({fileId: presentationId, fields: 'exportLinks'});
    const url: string | undefined = file.exportLinks?.[POWERPOINT_TYPE];
    if (!url) throw new Error('This file is not a Google Slides presentation, or it can\'t be downloaded');

    const {data} = await auth.request<ArrayBuffer>({url, responseType: 'arraybuffer'});
    return unzipSync(new Uint8Array(data));
}

const hasComments = (powerPoint: PowerPointFile): boolean => Object.keys(powerPoint).some((path: string) => path.startsWith('ppt/comments/'));

// the presentation keeps its comments when the file is saved, so the ones in the PowerPoint file would come in a second time
const removeComments = (powerPoint: PowerPointFile): PowerPointFile => Object.fromEntries(Object.entries(powerPoint)
    .filter(([path]) => !path.startsWith('ppt/comment'))
    .map(([path, content]) => {
        if (path === '[Content_Types].xml') return [path, strToU8(strFromU8(content).replace(/<Override\b[^>]*\bPartName="\/ppt\/comment[^>]*\/>/g, ''))];
        if (path.endsWith('.rels')) return [path, strToU8(strFromU8(content).replace(/<Relationship\b[^>]*\bType="[^"]*\/comment\w*"[^>]*\/>/g, ''))];
        return [path, content];
    }));

const uploadPowerPoint = async (drive: drive_v3.Drive, presentationId: string, powerPoint: PowerPointFile): Promise<void> => {
    await drive.files.update({
        fileId: presentationId,
        media: {mimeType: POWERPOINT_TYPE, body: Readable.from([Buffer.from(zipSync(removeComments(powerPoint)))])},
        fields: 'id',
    });
}

// the name of the file inside the PowerPoint file that has the slide with this number
const getSlidePath = (powerPoint: PowerPointFile, slideNumber: number): string => {
    const slideRefs: string[] = [...strFromU8(powerPoint['ppt/presentation.xml']).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((found: RegExpMatchArray) => found[1]);
    const links: string[] = strFromU8(powerPoint['ppt/_rels/presentation.xml.rels']).match(/<Relationship\b[^>]*>/g) ?? [];
    const target: string | undefined = links.find((link: string) => link.includes(`Id="${slideRefs[slideNumber - 1]}"`))?.match(/Target="([^"]+)"/)?.[1];
    const path: string = `ppt/${target}`;
    if (!target || !powerPoint[path]) throw new Error(`Slide ${slideNumber} is not in the PowerPoint file of Google`);
    return path;
}

const flattenElements = (elements: slides_v1.Schema$PageElement[]): slides_v1.Schema$PageElement[] => elements.flatMap((element: slides_v1.Schema$PageElement) => [element, ...flattenElements(element.elementGroup?.children ?? [])]);

// the PowerPoint file has its own number for each object, but in the same order as the slide. the first number is the slide itself
const getShapeIds = (slideXml: string, page: slides_v1.Schema$Page): Map<string, string> => {
    const shapeIds: string[] = [...slideXml.matchAll(/<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map((found: RegExpMatchArray) => found[1]).slice(1);
    const elements: slides_v1.Schema$PageElement[] = flattenElements(page.pageElements ?? []);
    if (shapeIds.length !== elements.length) throw new Error('The objects of this slide can\'t be matched with its PowerPoint file, so nothing was changed');
    return new Map(elements.map(({objectId}: slides_v1.Schema$PageElement, i: number) => [objectId ?? '', shapeIds[i]] as const));
}

const getEffectBody = ({effect, direction = 'left', duration}: ISlideAnimation, shapeId: string, paragraph: number | undefined, nextId: () => number): string => {
    const milliseconds: number = Math.round(duration * 1000);
    const text: string = paragraph === undefined ? '' : `<p:txEl><p:pRg st="${paragraph}" end="${paragraph}"/></p:txEl>`;
    const target: string = `<p:tgtEl>${text ? `<p:spTgt spid="${shapeId}">${text}</p:spTgt>` : `<p:spTgt spid="${shapeId}"/>`}</p:tgtEl>`;
    const isExit: boolean = ['disappear', 'fade-out', 'fly-out', 'zoom-out'].includes(effect);
    const setVisible = (value: string, delay: number): string => `<p:set><p:cBhvr><p:cTn id="${nextId()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst></p:cTn>${target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${value}"/></p:to></p:set>`;
    const change = (attribute: string, outside: string): string => {
        const [from, to]: string[] = isExit ? [`#${attribute}`, outside] : [outside, `#${attribute}`];
        return `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${nextId()}" dur="${milliseconds}"/>${target}<p:attrNameLst><p:attrName>${attribute}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`;
    };

    if (effect === 'spin') {
        return `<p:animRot by="21600000"><p:cBhvr><p:cTn id="${nextId()}" dur="${milliseconds}" fill="hold"/>${target}<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`;
    }

    const movement: string = {
        appear: '',
        disappear: '',
        'fade-in': `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${nextId()}" dur="${milliseconds}"/>${target}</p:cBhvr></p:animEffect>`,
        'fade-out': `<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="${nextId()}" dur="${milliseconds}"/>${target}</p:cBhvr></p:animEffect>`,
        'fly-in': change(...OUTSIDE_PLACES[direction]),
        'fly-out': change(...OUTSIDE_PLACES[direction]),
        'zoom-in': change('ppt_w', '0') + change('ppt_h', '0'),
        'zoom-out': change('ppt_w', '0') + change('ppt_h', '0'),
    }[effect];
    return isExit ? movement + setVisible('hidden', effect === 'disappear' ? 0 : milliseconds) : setVisible('visible', 0) + movement;
}

// Google takes the direction only from this number
const DIRECTION_NUMBERS: Record<SlideDirection, number> = {top: 1, right: 2, bottom: 4, left: 8};

const PRESETS: Record<ISlideAnimation['effect'], [number, string]> = {
    appear: [1, 'entr'], 'fade-in': [10, 'entr'], 'fly-in': [2, 'entr'], 'zoom-in': [23, 'entr'],
    disappear: [1, 'exit'], 'fade-out': [10, 'exit'], 'fly-out': [2, 'exit'], 'zoom-out': [23, 'exit'],
    spin: [8, 'emph'],
};

// PowerPoint wants three levels: what waits for a click, the steps after that click, and the effects that start together in a step
const getTimingXml = (targets: ISlideAnimationTarget[]): string => {
    if (targets.length === 0) return '';

    let lastId = 2;
    const nextId = (): number => ++lastId;
    const clicks: { startsAlone: boolean; steps: { delay: number; end: number; effects: string[]; }[]; }[] = [];

    for (const {animation, shapeId, paragraphs} of targets) {
        // line by line is one effect for each line. after the first line the others wait for a click, or for the line before
        (paragraphs ?? [undefined]).forEach((paragraph: number | undefined, i: number) => {
            const start: ISlideAnimation['start'] = i > 0 && animation.start === 'with-previous' ? 'after-previous' : animation.start;
            const milliseconds: number = ['appear', 'disappear'].includes(animation.effect) ? 0 : Math.round(animation.duration * 1000);
            if (start === 'on-click' || clicks.length === 0) clicks.push({startsAlone: start !== 'on-click', steps: [{delay: 0, end: 0, effects: []}]});

            const {steps} = clicks[clicks.length - 1];
            const previousEnd: number = steps[steps.length - 1].end;
            if (start === 'after-previous' && steps[steps.length - 1].effects.length > 0) steps.push({delay: previousEnd, end: previousEnd, effects: []});

            const step = steps[steps.length - 1];
            const [presetId, presetClass] = PRESETS[animation.effect];
            const nodeType: string = {'on-click': 'clickEffect', 'with-previous': 'withEffect', 'after-previous': 'afterEffect'}[start];
            const subtype: number = animation.effect.startsWith('fly') ? DIRECTION_NUMBERS[animation.direction ?? 'left'] : 0;
            step.effects.push(`<p:par><p:cTn id="${nextId()}" presetID="${presetId}" presetClass="${presetClass}" presetSubtype="${subtype}" fill="hold" nodeType="${nodeType}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${getEffectBody(animation, shapeId, paragraph, nextId)}</p:childTnLst></p:cTn></p:par>`);
            step.end = Math.max(step.end, step.delay + milliseconds);
        });
    }

    const clicksXml: string = clicks.map(({startsAlone, steps}) => {
        const stepsXml: string = steps.map(({delay, effects}) => `<p:par><p:cTn id="${nextId()}" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst><p:childTnLst>${effects.join('')}</p:childTnLst></p:cTn></p:par>`).join('');
        // without a click the first animation starts together with the slide
        const slideStart: string = startsAlone ? '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : '';
        return `<p:par><p:cTn id="${nextId()}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${slideStart}</p:stCondLst><p:childTnLst>${stepsXml}</p:childTnLst></p:cTn></p:par>`;
    }).join('');

    return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicksXml}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

// puts new animations and a new transition into a slide. what is not given stays as it is
const writeAnimations = (slideXml: string, targets: ISlideAnimationTarget[] | undefined, transition: SlideTransition | undefined): string => {
    const transitionXml: string = transition ? TRANSITIONS[transition] : slideXml.match(TRANSITION_PATTERN)?.[0] ?? '';
    const timingXml: string = targets ? getTimingXml(targets) : slideXml.match(TIMING_PATTERN)?.[0] ?? '';
    const cleanXml: string = slideXml.replace(TRANSITION_PATTERN, '').replace(TIMING_PATTERN, '');
    // PowerPoint only accepts them in this order, before the extensions at the end
    return cleanXml.replace(/(<p:extLst>(?:(?!<p:extLst>)[\s\S])*<\/p:extLst>)?\s*<\/p:sld>\s*$/, (_: string, extensions: string = '') => `${transitionXml}${timingXml}${extensions}</p:sld>`);
}

const readTransition = (slideXml: string): string => {
    const xml: string = slideXml.match(TRANSITION_PATTERN)?.[0] ?? '';
    if (!xml) return 'none';
    if (xml.includes('<p:push')) return xml.includes('dir="r"') ? 'slide-from-left' : 'slide-from-right';
    if (xml.includes('<p:fade')) return xml.includes('thruBlk') ? 'dissolve' : 'fade';
    return `another one (${xml.match(/<p\d*:(?!transition)(\w+)/)?.[1] ?? 'unknown'})`;
}

// the animations of a slide in order, one line for each. objectIds has the object ID for each number in the PowerPoint file
const readAnimations = (slideXml: string, objectIds: Map<string, string>, videoIds: Set<string>): string[] => {
    const timingXml: string = slideXml.match(TIMING_PATTERN)?.[0] ?? '';
    const effects: string[] = timingXml.split(/(?=<p:cTn\b[^>]*nodeType="(?:click|with|after)Effect")/).slice(1);

    const lines: string[] = effects.flatMap((xml: string) => {
        const head: string = xml.slice(0, xml.indexOf('>'));
        const getHeadValue = (name: string): string => head.match(new RegExp(`${name}="(\\w+)"`))?.[1] ?? '';
        const objectId: string = objectIds.get(xml.match(/spid="(\d+)"/)?.[1] ?? '') ?? 'unknown object';
        // Google writes one for every video, also when nobody made it
        if (videoIds.has(objectId)) return [];

        const [presetId, presetClass]: string[] = [getHeadValue('presetID'), getHeadValue('presetClass')];
        const effect: string = Object.entries(PRESETS).find(([, [id, className]]) => String(id) === presetId && className === presetClass)?.[0] ?? `another effect (${presetClass} ${presetId})`;
        const direction: string | undefined = effect.startsWith('fly') ? Object.entries(DIRECTION_NUMBERS).find(([, number]) => String(number) === getHeadValue('presetSubtype'))?.[0] : undefined;
        const start: string = {clickEffect: 'on-click', withEffect: 'with-previous', afterEffect: 'after-previous'}[getHeadValue('nodeType')] ?? '';
        const duration: number = Math.max(0, ...[...xml.matchAll(/\bdur="(\d+)"/g)].map((found: RegExpMatchArray) => Number(found[1])).filter((value: number) => value > 1)) / 1000;
        return [`${effect}${direction ? ` (${direction})` : ''}, ${start}${duration ? `, ${duration} s` : ''}${xml.includes('<p:pRg') ? ', line by line' : ''} → \`${objectId}\``];
    });

    // line by line is one effect for each line of the text, and is shown once
    return lines.filter((line: string, i: number) => !line.includes('line by line') || line !== lines[i - 1]).map((line: string, i: number) => `${i + 1}. ${line}`);
}

// Google turns videos and charts into still pictures when it reads the PowerPoint file, so this puts the real ones back in their place.
// gives the number of objects that had to stay a picture
const restoreVideosAndCharts = async (slides: slides_v1.Slides, presentationId: string, oldPages: slides_v1.Schema$Page[]): Promise<number> => {
    const isLost = ({video, sheetsChart}: slides_v1.Schema$PageElement): boolean => !!video || !!sheetsChart;
    const lostCount: number = oldPages.reduce((sum: number, {pageElements}: slides_v1.Schema$Page) => sum + flattenElements(pageElements ?? []).filter(isLost).length, 0);
    if (lostCount === 0) return 0;

    const {data} = await slides.presentations.get({presentationId, fields: 'slides(objectId,pageElements(objectId,image(contentUrl)))'});
    let restoredCount = 0;
    for (const [pageIndex, {pageElements: oldElements = []}] of oldPages.entries()) {
        const newPage: slides_v1.Schema$Page | undefined = data.slides?.[pageIndex];
        const newElements: slides_v1.Schema$PageElement[] = newPage?.pageElements ?? [];
        // an object inside a group can't be swapped, and without the same number of objects the right picture is not sure
        if (newElements.length !== oldElements.length) continue;

        for (const [i, oldElement] of oldElements.entries()) {
            const picture: slides_v1.Schema$PageElement = newElements[i];
            if (!isLost(oldElement) || !picture.image) continue;

            const {video, sheetsChart, title, description} = oldElement;
            const {x, y, width, height}: ISlideBox = getElementBox(oldElement);
            const objectId: string = createObjectId(video ? 'video' : 'chart');
            const elementProperties: slides_v1.Schema$PageElementProperties = {
                pageObjectId: newPage?.objectId,
                size: {width: {magnitude: width, unit: 'PT'}, height: {magnitude: height, unit: 'PT'}},
                transform: {scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: 'PT'},
            };
            const {autoPlay, start, end, mute}: slides_v1.Schema$VideoProperties = video?.videoProperties ?? {};
            const playback = Object.fromEntries(Object.entries({autoPlay, start, end, mute}).filter(([, value]) => value !== undefined && value !== null));
            const requests: slides_v1.Schema$Request[] = [
                video
                    ? {createVideo: {objectId, source: video.source, id: video.id, elementProperties}}
                    : {createSheetsChart: {objectId, spreadsheetId: sheetsChart?.spreadsheetId, chartId: sheetsChart?.chartId, linkingMode: 'LINKED', elementProperties}},
                ...(Object.keys(playback).length > 0 ? [{updateVideoProperties: {objectId, videoProperties: playback, fields: Object.keys(playback).join(',')}}] : []),
                ...(title || description ? [{updatePageElementAltText: {objectId, title, description}}] : []),
                {deleteObject: {objectId: picture.objectId}},
                // a new object lies on top of everything, so it goes back behind the objects that were above it
                ...oldElements.slice(i + 1).map(() => ({updatePageElementsZOrder: {pageElementObjectIds: [objectId], operation: 'SEND_BACKWARD'}})),
            ];
            try {
                await slides.presentations.batchUpdate({presentationId, requestBody: {requests}});
                restoredCount++;
            } catch {
                // for example a chart from a Sheet that this account can't open. the picture stays then
            }
        }
    }
    return lostCount - restoredCount;
}

export {downloadPowerPoint, hasComments, uploadPowerPoint, getSlidePath, flattenElements, getShapeIds, writeAnimations, readTransition, readAnimations, restoreVideosAndCharts};
