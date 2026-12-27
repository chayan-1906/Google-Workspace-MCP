import type {Auth} from "googleapis";

// one try to log in, from opening /auth until Google sends the user back
export interface ILoginAttempt {
    state: string;
    codeVerifier: string;
}

// saved in ~/.google-workspace-mcp/auth.json
export interface ISavedLogin {
    refreshToken: string;
    email: string;
}

// oauth2Client is null when the user has to log in, and response tells them how
export interface IGetOAuthClientResult {
    oauth2Client: Auth.OAuth2Client | null;
    response?: any;
}
