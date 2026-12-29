import type {slides_v1} from "googleapis";
import {getColor} from "./slidesText";
import {ISlidesTheme} from "../types/slides";

// Google only accepts all of these together. slides and layouts mostly use LIGHT1 as the background and DARK1 and DARK2 for the text, also in a dark theme
const THEME_COLOR_TYPES = ['DARK1', 'LIGHT1', 'DARK2', 'LIGHT2', 'ACCENT1', 'ACCENT2', 'ACCENT3', 'ACCENT4', 'ACCENT5', 'ACCENT6', 'HYPERLINK', 'FOLLOWED_HYPERLINK'];

const getRgbParts = (hexColor: string): number[] => [1, 3, 5].map((start: number) => parseInt(hexColor.slice(start, start + 2), 16));

const toHexColor = ({red, green, blue}: slides_v1.Schema$RgbColor): string => `#${[red, green, blue].map((part: number | null | undefined) => Math.round((part ?? 0) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

// share 0 gives the first colour, and 1 the second one
const mixColors = (hexColor: string, otherColor: string, share: number): string => {
    const other: number[] = getRgbParts(otherColor);
    return `#${getRgbParts(hexColor).map((part: number, i: number) => Math.round(part + (other[i] - part) * share).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

// how well a text can be read on a background, from 1 to 21. this is the formula of the web standard WCAG, where 4.5 is enough for normal text
const getContrast = (hexColor: string, otherColor: string): number => {
    const [light, dark]: number[] = [hexColor, otherColor].map((color: string) => {
        const [red, green, blue]: number[] = getRgbParts(color).map((part: number) => part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4);
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }).sort((a: number, b: number) => b - a);
    return (light + 0.05) / (dark + 0.05);
}

const isReadable = (textColor: string, backgroundColor: string): boolean => getContrast(textColor, backgroundColor) >= 4.5;

const getPlainTextColor = (backgroundColor: string): string => getContrast('#FFFFFF', backgroundColor) > getContrast('#000000', backgroundColor) ? '#FFFFFF' : '#000000';

// all 12 colours of the new theme. what is not given stays, but a text that could not be read on the new background gets a fitting colour
const getThemeColors = (master: slides_v1.Schema$Page, {backgroundColor, textColor, secondTextColor, accentColors = [], linkColor}: ISlidesTheme): Record<string, string> => {
    const colors: Record<string, string> = Object.fromEntries((master.pageProperties?.colorScheme?.colors ?? []).map(({type, color}: slides_v1.Schema$ThemeColorPair) => [type ?? '', toHexColor(color ?? {})] as const));
    const background: string = backgroundColor ?? colors.LIGHT1;
    const text: string = textColor ?? (isReadable(colors.DARK1, background) ? colors.DARK1 : getPlainTextColor(background));
    const hasNewText: boolean = !!backgroundColor || !!textColor;

    colors.LIGHT1 = background;
    colors.DARK1 = text;
    // Google fills new shapes with LIGHT2, so it has to be close to the background
    if (hasNewText) colors.LIGHT2 = mixColors(background, text, 0.1);
    if (secondTextColor || hasNewText) colors.DARK2 = secondTextColor ?? mixColors(text, background, 0.15);
    accentColors.forEach((color: string, i: number) => {
        colors[`ACCENT${i + 1}`] = color;
    });
    for (const type of ['HYPERLINK', 'FOLLOWED_HYPERLINK']) {
        if (linkColor || (hasNewText && !isReadable(colors[type], background))) colors[type] = linkColor ?? text;
    }
    return Object.fromEntries(THEME_COLOR_TYPES.map((type: string) => [type, colors[type]] as const));
}

// the font that normal text has in a theme
const getThemeFont = (master: slides_v1.Schema$Page | undefined): string | undefined => master?.pageElements
    ?.find(({shape}: slides_v1.Schema$PageElement) => shape?.placeholder?.type === 'BODY')?.shape?.text?.textElements
    ?.find(({textRun}: slides_v1.Schema$TextElement) => textRun)?.textRun?.style?.fontFamily ?? undefined;

// all requests to change one theme of a presentation. themeLayouts are the layouts that belong to it
const getThemeRequests = (master: slides_v1.Schema$Page, themeLayouts: slides_v1.Schema$Page[], theme: ISlidesTheme): slides_v1.Schema$Request[] => {
    const {backgroundColor, textColor, secondTextColor, titleColor, accentColors, linkColor, titleFont, boldTitles, bodyFont} = theme;
    const hasNewText: boolean = !!backgroundColor || !!textColor;
    const hasNewColors: boolean = hasNewText || !!secondTextColor || !!accentColors || !!linkColor;

    const colorRequests: slides_v1.Schema$Request[] = hasNewColors ? [{
        updatePageProperties: {
            objectId: master.objectId,
            pageProperties: {
                colorScheme: {colors: Object.entries(getThemeColors(master, theme)).map(([type, color]: [string, string]) => ({type, color: getColor(color).rgbColor}))},
                ...(backgroundColor ? {pageBackgroundFill: {solidFill: {color: {themeColor: 'LIGHT1'}}}} : {}),
            },
            fields: backgroundColor ? 'colorScheme,pageBackgroundFill.solidFill.color' : 'colorScheme',
        },
    }] : [];

    // some themes have title slides in a strong colour with LIGHT1 as the text. for those the first colour of the brand fits better than the text colour
    const newColors: Record<string, string> = getThemeColors(master, theme);
    const layoutRequests: slides_v1.Schema$Request[] = accentColors && hasNewText && isReadable(newColors.LIGHT1, accentColors[0])
        ? themeLayouts.filter(({pageProperties}: slides_v1.Schema$Page) => ['DARK1', 'TEXT1'].includes(pageProperties?.pageBackgroundFill?.solidFill?.color?.themeColor ?? '')).map(({objectId}: slides_v1.Schema$Page) => ({
            updatePageProperties: {
                objectId,
                pageProperties: {pageBackgroundFill: {solidFill: {color: {themeColor: 'ACCENT1'}}}},
                fields: 'pageBackgroundFill.solidFill.color',
            },
        }))
        : [];

    const textRequests: slides_v1.Schema$Request[] = [master, ...themeLayouts].flatMap((page: slides_v1.Schema$Page) => (page.pageElements ?? []).flatMap(({objectId, shape}: slides_v1.Schema$PageElement) => {
        const firstRun: slides_v1.Schema$TextRun | undefined = shape?.text?.textElements?.find(({textRun}: slides_v1.Schema$TextElement) => textRun)?.textRun;
        const type: string = shape?.placeholder?.type ?? '';
        if (!firstRun || !type) return [];

        const isMaster: boolean = page === master;
        const isTitle: boolean = type === 'TITLE' || type === 'CENTERED_TITLE';
        const fontFamily: string | undefined = isTitle ? titleFont : bodyFont;
        // a layout takes everything from the theme that it does not set itself, so only its own font has to change too
        const hasNewFont: boolean = !!fontFamily && (isMaster || !!firstRun.style?.fontFamily);
        const newColor: slides_v1.Schema$OpaqueColor | undefined = !isMaster ? undefined
            : isTitle && titleColor ? getColor(titleColor)
                : isTitle && hasNewText ? {themeColor: 'DARK1'}
                    : type === 'BODY' && (hasNewText || secondTextColor) ? {themeColor: 'DARK2'} : undefined;
        const hasNewBold: boolean = isTitle && boldTitles !== undefined && (isMaster || firstRun.style?.bold !== undefined);
        const style: slides_v1.Schema$TextStyle = {
            ...(hasNewFont ? {fontFamily} : {}),
            ...(hasNewBold ? {bold: boldTitles} : {}),
            ...(newColor ? {foregroundColor: {opaqueColor: newColor}} : {}),
        };
        return Object.keys(style).length > 0 ? [{updateTextStyle: {objectId, textRange: {type: 'ALL'}, style, fields: Object.keys(style).join(',')}}] : [];
    }));

    return [...colorRequests, ...layoutRequests, ...textRequests];
}

// whether an object has text in a colour that can't be read in the new theme. colors are the new theme colours
const hasUnreadableText = ({shape, table, elementGroup}: slides_v1.Schema$PageElement, colors: Record<string, string>): boolean => {
    if (elementGroup) return (elementGroup.children ?? []).some((child: slides_v1.Schema$PageElement) => hasUnreadableText(child, colors));

    // the theme has two names for the same four colours
    const getHexColor = ({themeColor, rgbColor}: slides_v1.Schema$OpaqueColor): string => themeColor ? colors[{TEXT1: 'DARK1', BACKGROUND1: 'LIGHT1', TEXT2: 'DARK2', BACKGROUND2: 'LIGHT2'}[themeColor] ?? themeColor] ?? colors.DARK1 : toHexColor(rgbColor ?? {});
    const isUnreadable = (text: slides_v1.Schema$TextContent | undefined, fill: slides_v1.Schema$ShapeBackgroundFill | undefined): boolean => {
        const hasFill: boolean = !!fill?.solidFill?.color && (fill.propertyState ?? 'RENDERED') === 'RENDERED';
        const background: string = hasFill ? getHexColor(fill!.solidFill!.color!) : colors.LIGHT1;
        return (text?.textElements ?? []).some(({textRun}: slides_v1.Schema$TextElement) => {
            const color: slides_v1.Schema$OpaqueColor | null | undefined = textRun?.style?.foregroundColor?.opaqueColor;
            return !!textRun?.content?.trim() && !!color && !isReadable(getHexColor(color), background);
        });
    };

    return isUnreadable(shape?.text, shape?.shapeProperties?.shapeBackgroundFill)
        || (table?.tableRows ?? []).some(({tableCells}: slides_v1.Schema$TableRow) => (tableCells ?? []).some(({text, tableCellProperties}: slides_v1.Schema$TableCell) => isUnreadable(text, tableCellProperties?.tableCellBackgroundFill)));
}

export {isReadable, getPlainTextColor, getThemeColors, getThemeFont, getThemeRequests, hasUnreadableText};
