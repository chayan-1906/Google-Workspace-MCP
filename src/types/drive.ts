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
