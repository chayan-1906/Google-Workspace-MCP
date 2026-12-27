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
