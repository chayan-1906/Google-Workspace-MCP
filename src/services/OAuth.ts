import os from "os";
import path from "path";
import fs from "fs/promises";
import {v4 as uuidv4} from "uuid";
import {Auth, google} from "googleapis";
import {transport} from "../server";
import {constants} from "../utils/constants";
import {CLIENT_SECRET} from "../config/clientSecret";
import {printInConsole, sendError} from "mcp-utils/utils";
import {CLIENT_ID, PORT, REDIRECT_URI} from "../config/config";
import {IGetOAuthClientResult, ILoginAttempt, ISavedLogin} from "../types/auth";

const loginFilePath: string = path.join(os.homedir(), constants.loginFolder, constants.loginFile);

// only the latest login page counts. opening a new one replaces the older one
let currentLogin: ILoginAttempt | null = null;

// kept between tool calls, so Google is asked for a new access token only when the old one has expired
let cachedClient: Auth.OAuth2Client | null = null;

const createOAuth2Client = (): Auth.OAuth2Client => new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

const saveLogin = async (savedLogin: ISavedLogin): Promise<void> => {
    // only the user of this computer can open the folder and the file
    await fs.mkdir(path.dirname(loginFilePath), {recursive: true, mode: 0o700});
    await fs.writeFile(loginFilePath, JSON.stringify(savedLogin, null, 2), {encoding: 'utf8', mode: 0o600});
    await printInConsole(transport, 'Google login saved');
}

const getSavedLogin = async (): Promise<ISavedLogin | null> => {
    try {
        return JSON.parse(await fs.readFile(loginFilePath, 'utf8')) as ISavedLogin;
    } catch (error: any) {
        // no file means the user has not logged in yet
        if (error.code !== 'ENOENT') {
            sendError(transport, new Error(`Failed to read the saved login: ${error.message}`), 'read-login');
        }
        return null;
    }
}

const getAuthUrl = async (): Promise<string> => {
    const oauth2Client: Auth.OAuth2Client = createOAuth2Client();
    const {codeVerifier, codeChallenge} = await oauth2Client.generateCodeVerifierAsync();
    const login: ILoginAttempt = {state: uuidv4(), codeVerifier};
    currentLogin = login;

    return oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: constants.googlePermissions,
        state: login.state,
        code_challenge: codeChallenge,
        code_challenge_method: Auth.CodeChallengeMethod.S256,
    });
}

const finishLogin = async (code: string, state: string): Promise<string> => {
    if (!currentLogin || currentLogin.state !== state) {
        throw new Error('This login page is no longer active');
    }
    const {codeVerifier}: ILoginAttempt = currentLogin;
    currentLogin = null;

    const oauth2Client: Auth.OAuth2Client = createOAuth2Client();
    const {tokens} = await oauth2Client.getToken({code, codeVerifier});

    // Google lets the user untick a permission on its page
    const allowedPermissions: string[] = tokens.scope?.split(' ') ?? [];
    if (!constants.googlePermissions.every((permission: string) => allowedPermissions.includes(permission))) {
        throw new Error('Please allow all the permissions on the Google page');
    }
    if (!tokens.refresh_token) {
        throw new Error('Google did not send a refresh token');
    }

    oauth2Client.setCredentials(tokens);
    const {data} = await google.oauth2({version: 'v2', auth: oauth2Client}).userinfo.get();
    if (!data.email) {
        throw new Error('Google did not send the email address');
    }

    await saveLogin({refreshToken: tokens.refresh_token, email: data.email});
    return data.email;
}

const getOAuthClientForUser = async (): Promise<Auth.OAuth2Client | null> => {
    const savedLogin: ISavedLogin | null = await getSavedLogin();
    if (!savedLogin?.refreshToken) {
        return null;
    }

    // the user may have logged in again, maybe through another copy of the app
    if (cachedClient?.credentials.refresh_token !== savedLogin.refreshToken) {
        cachedClient = createOAuth2Client();
        cachedClient.setCredentials({refresh_token: savedLogin.refreshToken});
    }
    const oauth2Client: Auth.OAuth2Client = cachedClient!;

    try {
        await oauth2Client.getAccessToken();
        return oauth2Client;
    } catch (error: any) {
        // invalid_grant means Google no longer accepts this login, so the user has to log in again
        if (error.response?.data?.error !== 'invalid_grant') {
            throw error;
        }
        sendError(transport, new Error('Google no longer accepts the saved login'), 'refresh-token');
        return null;
    }
}

const getOAuth2ClientFromEmail = async (getOAuthClientForUser: (email: string) => Promise<Auth.OAuth2Client | null>): Promise<IGetOAuthClientResult> => {
    const savedLogin: ISavedLogin | null = await getSavedLogin();
    const oauth2Client: Auth.OAuth2Client | null = savedLogin ? await getOAuthClientForUser(savedLogin.email) : null;

    if (!oauth2Client) {
        return {
            oauth2Client: null,
            response: {
                content: [
                    {
                        type: 'text',
                        text: `Please authenticate first in this link "http://localhost:${PORT}/auth". 🔑`,
                    },
                ],
            },
        };
    }

    return {oauth2Client};
}

export {getAuthUrl, finishLogin, getSavedLogin, getOAuthClientForUser, getOAuth2ClientFromEmail};
