import {isUtf8} from "buffer";
import type {drive_v3} from "googleapis";

// a text inside a Drive search query stands between single quotes, so a quote or backslash in it needs a backslash before it
const escapeQueryText = (text: string): string => text.replace(/[\\']/g, '\\$&');

// Google sends long lists in pages, so this asks for the next page until there is none
const listAllFiles = async (drive: drive_v3.Drive, query: string, fileFields: string): Promise<drive_v3.Schema$File[]> => {
    const files: drive_v3.Schema$File[] = [];
    let pageToken: string | undefined;

    do {
        const {data}: { data: drive_v3.Schema$FileList } = await drive.files.list({
            q: query,
            fields: `nextPageToken, files(${fileFields})`,
            pageSize: 1000,
            spaces: 'drive',
            // without this Google searches only the shared drive files that the user has opened before
            corpora: 'allDrives',
            pageToken,
        });
        files.push(...(data.files ?? []));
        pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    return files;
}

// gives null when the bytes are not text. the file type from Drive is not enough, it is often wrong for code and Markdown files
const decodeText = (bytes: Buffer): string | null => {
    // some Windows apps save text as UTF-16, which starts with these two bytes
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.toString('utf16le').slice(1);
    if (bytes.includes(0)) return null;
    // older files, such as a CSV from Excel, may not be UTF-8
    return isUtf8(bytes) ? bytes.toString('utf8').replace(/^﻿/, '') : bytes.toString('latin1');
}

const MAX_PART_LENGTH = 20000;

// a part ends at the end of a line when it can, so that lines are not cut in the middle
const splitIntoParts = (text: string): string[] => {
    const parts: string[] = [];
    let start = 0;

    while (text.length - start > MAX_PART_LENGTH) {
        let end: number = text.lastIndexOf('\n', start + MAX_PART_LENGTH - 1) + 1;
        if (end <= start) {
            end = start + MAX_PART_LENGTH;
            // an emoji takes two places, so this keeps both in the same part
            if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        }
        parts.push(text.slice(start, end));
        start = end;
    }

    return [...parts, text.slice(start)];
}

const END_DATE_DESCRIPTION = 'Optional last day of the access, like 2027-01-31, at most one year from now. Google allows this only for some accounts, mostly work and school ones';

// the access ends at the end of that day, in the time zone of this computer
const getExpirationTime = (endDate: string | undefined): string | undefined => {
    if (!endDate) return undefined;

    const time: Date = new Date(`${endDate}T23:59:59`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || Number.isNaN(time.getTime())) throw new Error(`"${endDate}" is not a valid date. Write it like 2027-01-31`);
    return time.toISOString();
}

export {escapeQueryText, listAllFiles, decodeText, splitIntoParts, getExpirationTime, END_DATE_DESCRIPTION};
