import {sendError} from "mcp-utils/utils";
import {Request, Response, Router} from "express";
import {transport} from "../server";
import {successHtml} from "../templates/successHTML";
import {finishLogin, getAuthUrl} from "../services/OAuth";

const router = Router();

router.get('/auth', async (_req: Request, res: Response): Promise<void> => {
    res.redirect(await getAuthUrl());
});

// Google sends the user back here after the login
router.get('/oauth2callback', async (req: Request, res: Response): Promise<void> => {
    const {code, state, error} = req.query;
    if (error === 'access_denied') {
        res.status(400).send('You cancelled the login on Google. <a href="/auth">Try again</a>');
        return;
    }
    if (typeof code !== 'string' || typeof state !== 'string') {
        res.status(400).send('Google did not send a login code. <a href="/auth">Try again</a>');
        return;
    }

    try {
        const email: string = await finishLogin(code, state);
        res.send(successHtml.replace('{{email}}', email));
    } catch (error: any) {
        sendError(transport, new Error(`Google login error: ${error.message}`), 'google-login');
        res.status(500).send(`Google login failed: ${error.message}. <a href="/auth">Try again</a>`);
    }
});

export default router;
