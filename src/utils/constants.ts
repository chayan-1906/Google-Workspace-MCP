const tools = {
    myGoogleAccount: 'my-google-account',

    /** google drive */
    getDriveFolderIdsByName: 'get-drive-folder-ids-by-name',
    getDriveFolderContentById: 'get-drive-folder-content-by-id',
    createDriveFolder: 'create-drive-folder',
    copyDriveFolder: 'copy-drive-folder',
    moveDriveFolder: 'move-drive-folder',
    deleteDriveFolder: 'delete-drive-folder',
    getDriveStorageQuota: 'get-drive-storage-quota',
    getDriveSharedWithMe: 'get-drive-shared-with-me',

    createDriveFile: 'create-drive-file',
    readDriveFile: 'read-drive-file',
    updateDriveFile: 'update-drive-file',
    listFileVersions: 'list-file-versions',
    listSharedDrives: 'list-shared-drives',

    listComments: 'list-comments',
    addComment: 'add-comment',
    replyToComment: 'reply-to-comment',
    deleteComment: 'delete-comment',

    getDriveFileMetadata: 'get-drive-file-metadata',
    getDriveFilePermissions: 'get-drive-file-permissions',
    updateDriveFilePermissions: 'update-drive-file-permissions',
    copyDriveFile: 'copy-drive-file',
    moveDriveFile: 'move-drive-file',
    deleteDriveFile: 'delete-drive-file',
    searchDriveFiles: 'search-drive-files',
    removeDriveFileAccess: 'remove-drive-file-access',
    setDriveLinkPermission: 'set-drive-link-permission',
    duplicateDriveFile: 'duplicate-drive-file',

    getSheetIdsByName: 'get-sheet-ids-by-name',
    createSpreadsheet: 'create-spreadsheet',
    deleteSpreadsheet: 'delete-spreadsheet',
    renameSpreadsheet: 'rename-spreadsheet',
    shareSpreadsheet: 'share-spreadsheet',
    unshareSpreadsheet: 'unshare-spreadsheet',

    getDocIdsByName: 'doc-ids-by-name',
    getDocMetadata: 'get-doc-metadata',
    createDoc: 'create-doc',
    deleteDoc: 'delete-doc',
    renameDoc: 'rename-doc',

    /** google sheets */
    appendSheetTabRow: 'append-sheet-tab-row',
    deleteRow: 'delete-row',
    clearRanges: 'clear-ranges',    // batchClear in remix
    updateRanges: 'update-ranges',  // update in remix
    getSpreadsheetInfo: 'get-spreadsheet-info',
    getSheetTabContent: 'get-sheet-tab-content',
    addSheetTab: 'add-sheet-tab',
    renameSheetTab: 'rename-sheet-tab',
    deleteSheetTab: 'delete-sheet-tab',
    addSheetTabContent: 'add-sheet-tab-content',
    updateSheetTabContent: 'update-sheet-tab-content',
    insertColumn: 'insert-column',
    deleteColumn: 'delete-column',
    addChart: 'add-chart',
    sortSheet: 'sort-sheet',
    filterSheet: 'filter-sheet',
    functions: 'functions',
    addConditionalFormatting: 'add-conditional-formatting',
    // getAllConditionalFormatting: 'get-all-conditional-formatting',
    clearAllConditionalFormatting: 'clear-all-conditional-formatting',
    freezeRowsColumns: 'freeze-rows-columns',
    unfreezeRowsColumns: 'unfreeze-rows-columns',
    customCellFormatting: 'custom-cell-formatting',
    clearAllCustomCellFormattingSheet: 'clear-all-custom-cell-formatting-sheet',
    duplicateSheetTab: 'duplicate-sheet-tab',     // copySheet in remix
    copySheetTab: 'copy-sheet-tab',
    mergeCells: 'merge-cells',
    unmergeCells: 'unmerge-cells',
    setHeightWidth: 'set-height-width',
    protectCells: 'protect-cells',
    getProtectedRanges: 'get-protected-ranges',
    updateProtectedRanges: 'update-protected-ranges',
    removeProtectedRanges: 'remove-protected-ranges',
    insertLinkSheetTab: 'insert-link-sheet-tab',
    batchUpdateSheet: 'batch-update-sheet',

    /** google docs */
    getDocContent: 'get-doc-content',
    appendDocText: 'append-doc-text',
    addDocTab: 'add-doc-tab',
    renameDocTab: 'rename-doc-tab',
    deleteDocTab: 'delete-doc-tab',
    findTextIndices: 'find-text-indices',
    insertTextAtPosition: 'insert-text-at-position',
    findAndReplaceTextDoc:'find-and-replace-text-doc',
    deleteTextRange: 'delete-text-range',
    getParagraphRanges: 'get-paragraph-ranges',

    insertDocHyperlink: 'insert-doc-hyperlink',
    removeDocHyperlinks: 'remove-doc-hyperlinks',

    exportDoc: 'export-doc',

    applyTextStyle: 'apply-text-style',
    applyParagraphStyle: 'apply-paragraph-style',
    setListStyle: 'set-list-style',
    removeAllFormattingDoc: 'remove-all-formatting-doc',
    getAllCustomFormattingDoc: 'get-all-custom-formatting-doc',

    insertTable: 'insert-table',
    updateTable: 'update-table',
    deleteTable: 'delete-table',
    insertImage: 'insert-image',
    insertPageBreak: 'insert-page-break',
    setDocHeaderFooter: 'set-doc-header-footer',
    resolveDocSuggestions: 'resolve-doc-suggestions',

    /** google slides */
    createPresentation: 'create-presentation',
    getPresentationContent: 'get-presentation-content',
    getSlideImage: 'get-slide-image',
    addSlides: 'add-slides',
    duplicateSlide: 'duplicate-slide',
    moveSlides: 'move-slides',
    deleteSlides: 'delete-slides',
    setSlideText: 'set-slide-text',
    styleSlideText: 'style-slide-text',
    findAndReplaceSlides: 'find-and-replace-slides',
    addSlideObjects: 'add-slide-objects',
    updateSlideObject: 'update-slide-object',
    deleteSlideObjects: 'delete-slide-objects',
    setSlideAnimations: 'set-slide-animations',
    getSlideAnimations: 'get-slide-animations',
    setSlidesTheme: 'set-slides-theme',
    batchUpdateSlides: 'batch-update-slides',
}

const constants = {
    loginFolder: '.google-workspace-mcp',
    loginFile: 'auth.json',
    // full Drive access also covers Docs and Sheets. a new permission here means every user has to log in again
    googlePermissions: [
        'https://www.googleapis.com/auth/drive',
        'https://www.googleapis.com/auth/userinfo.email',
    ],
}

export {tools, constants};
