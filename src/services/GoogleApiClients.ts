import type {Auth} from 'googleapis';

class GoogleApiClientFactory {
    static createDriveClient(auth: Auth.OAuth2Client) {
        const {google} = require('googleapis');
        // these params are added to every Drive request. without them Google leaves out the files in shared drives
        return google.drive({version: 'v3', auth, params: {supportsAllDrives: true, includeItemsFromAllDrives: true}});
    }

    static createSheetsClient(auth: Auth.OAuth2Client) {
        const {google} = require('googleapis');
        return google.sheets({version: 'v4', auth});
    }

    static createDocsClient(auth: Auth.OAuth2Client) {
        const {google} = require('googleapis');
        return google.docs({version: 'v1', auth});
    }

    static createSlidesClient(auth: Auth.OAuth2Client) {
        const {google} = require('googleapis');
        return google.slides({version: 'v1', auth});
    }
}

export {GoogleApiClientFactory};
