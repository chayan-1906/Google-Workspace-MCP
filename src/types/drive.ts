// doc-ids-by-name
export interface IDocMetadata {
    documentId: string;
    documentName: string;
}

// get-sheet-ids-by-name
export interface ISheetMetadata {
    sheetId: string;
    sheetName: string;
}

// get-drive-folder-ids-by-name
export interface IFolderMetadata {
    folderId: string;
    folderName: string;
}

// get-drive-folder-content-by-id
export interface IFolderItem {
    fileId: string;
    mimeType: string;
    fileName: string;
}

// read-drive-file:: has either a text or an image
export interface IDriveFileContent {
    name: string;
    mimeType: string;
    text?: string;
    image?: { data: string; mimeType: string; isSmallerCopy: boolean; };
}

// update-drive-file:: only the given fields change
export interface IDriveFileUpdate {
    name?: string;
    starred?: boolean;
    locked?: boolean;
    lockReason?: string;
}

// add-comment:: words in a Google Doc or on a slide, a cell in a Google Sheet, or a slide or an object on it. without a place the comment is on the whole file
export interface ICommentPlace {
    searchText?: string;
    occurrence: number;
    tabId?: string;
    cell?: string;
    objectId?: string;
}

// copy-drive-folder:: everything inside a folder
export interface IFolderTree {
    files: { id: string; name: string }[];
    folders: { name: string; content: IFolderTree }[];
}

// copy-drive-folder
export interface ICopyCount {
    files: number;
    folders: number;
    failedFiles: string[];
}
