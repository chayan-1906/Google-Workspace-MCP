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

export {escapeQueryText, listAllFiles};
