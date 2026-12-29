import {z} from "zod";
import type {Auth} from 'googleapis';
import {OAuth2Client} from 'googleapis-common';
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {sendError} from "mcp-utils/utils";
import {transport} from "../../server";
import {tools} from "../../utils/constants";
import {getOAuth2ClientFromEmail} from "../../services/OAuth";
import {getWriteControl, SUGGEST_DESCRIPTION} from "../../utils/docs";
import {GoogleApiClientFactory} from "../../services/GoogleApiClients";

const insertTable = async (documentId: string, index: number, rows: number, columns: number, data: string[][], tabId: string | undefined, suggest: boolean, auth: Auth.OAuth2Client) => {
    const docs = GoogleApiClientFactory.createDocsClient(auth);

    const location: any = {
        index: index,
    };

    if (tabId) {
        location.tabId = tabId;
    }

    // in a new table the text of the first cell is 4 places after the index. each cell takes 2 places, and each row 1 more
    const cellTexts = data.flatMap((row: string[], rowIndex: number) => row.map((text: string, columnIndex: number) => ({
        insertText: {
            location: {...location, index: index + 4 + rowIndex * (columns * 2 + 1) + columnIndex * 2},
            text,
        },
    }))).filter(({insertText}) => insertText.text);

    await docs.documents.batchUpdate({
        documentId,
        requestBody: {
            writeControl: getWriteControl(suggest),
            requests: [
                {
                    insertTable: {
                        location: location,
                        rows: rows,
                        columns: columns,
                    },
                },
                // from the last cell to the first, so that a new text does not move the cells that still have to be filled
                ...cellTexts.reverse(),
            ],
        },
    });
}

export const registerTool = (server: McpServer, getOAuthClientForUser: (email: string) => Promise<OAuth2Client | null>) => {
    server.registerTool(
        tools.insertTable,
        {
            description: 'Inserts a table at a given position in a Google Docs document, filled with data or empty. Give either data, or rows and columns',
            inputSchema: {
                documentId: z.string().describe('The ID of the Google Doc'),
                index: z.number().describe('The position index where the table should be inserted (0-based)'),
                data: z.array(z.array(z.string())).optional().describe('The text of all cells, row by row, for example [["Name", "Marks"], ["Asha", "81"]]. The table gets the size of the data'),
                rows: z.number().min(1).max(20).optional().describe('Number of rows for an empty table (1-20)'),
                columns: z.number().min(1).max(20).optional().describe('Number of columns for an empty table (1-20)'),
                tabId: z.string().optional().describe('Tab ID if document has multiple tabs'),
                suggest: z.boolean().optional().default(false).describe(SUGGEST_DESCRIPTION),
            },
            annotations: {destructiveHint: false},
        },
        async ({documentId, index, data = [], rows: emptyRows = 0, columns: emptyColumns = 0, tabId, suggest}) => {
            const {oauth2Client, response} = await getOAuth2ClientFromEmail(getOAuthClientForUser);
            if (!oauth2Client) return response;

            try {
                // rows and columns can also be bigger than the data, then the other cells stay empty
                const rows: number = Math.max(emptyRows, data.length);
                const columns: number = Math.max(emptyColumns, ...data.map((row: string[]) => row.length));
                if (!rows || !columns) throw new Error('Give either data, or rows and columns');

                await insertTable(documentId, index, rows, columns, data, tabId, suggest, oauth2Client);

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Table inserted${suggest ? ' as a suggestion' : ' successfully'}! ✅\n\n📄 Document: \`${documentId}\`\n📍 Position: ${index}\n📊 Size: ${rows} rows × ${columns} columns${tabId ? `\n📑 Tab: ${tabId}` : ''}`,
                        },
                    ],
                };
            } catch (error: any) {
                sendError(transport, new Error(`Failed to insert table: ${error}`), tools.insertTable);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Failed to insert table ❌: ${error.message}`,
                        },
                    ],
                };
            }
        },
    );
}
