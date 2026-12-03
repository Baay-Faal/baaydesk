import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {
  buildViewState,
  getStateFilePath,
  loadState,
  saveStateAtomic,
  setTrackingEnabled,
} from '../scripts/state.mjs';

const APP_URI = 'ui://baay-desk/office.html';
const DEFAULT_PORT = 4242;

function parseArgs(argv) {
  let dataDir = '';
  for (const arg of argv) {
    if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    }
  }
  return { dataDir };
}

const { dataDir: cliDataDir } = parseArgs(process.argv.slice(2));
const stateFilePath = getStateFilePath(cliDataDir);

function getHtmlPath() {
  if (process.env.BAAY_DESK_HTML) {
    return process.env.BAAY_DESK_HTML;
  }
  return path.resolve(import.meta.dirname, '..', 'dist', 'index.html');
}

async function readOfficeHtml() {
  try {
    return await fs.readFile(getHtmlPath(), 'utf-8');
  } catch {
    return '<!doctype html><html><body><h1>Baay_Desk UI not built yet</h1></body></html>';
  }
}

let httpServer = null;
let httpUrl = null;

async function startHttpServer(preferredPort = DEFAULT_PORT) {
  if (httpServer && httpUrl) {
    return httpUrl;
  }

  const server = http.createServer(async (req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/api/state') {
      const raw = await loadState(stateFilePath);
      const view = buildViewState(raw);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(view));
      return;
    }

    if (reqPath === '/api/toggle' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');
      } catch {
        body = {};
      }
      const raw = await loadState(stateFilePath);
      const nextEnabled =
        typeof body.enabled === 'boolean' ? body.enabled : raw.enabled === false;
      const updated = setTrackingEnabled(raw, nextEnabled);
      await saveStateAtomic(stateFilePath, updated);
      const view = buildViewState(updated);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(view));
      return;
    }

    if (reqPath === '/' || reqPath === '/index.html') {
      const html = await readOfficeHtml();
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  const listenOnPort = (port) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListen);
        reject(err);
      };
      const onListen = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        resolve(`http://127.0.0.1:${addr.port}`);
      };
      server.once('error', onError);
      server.once('listening', onListen);
      server.listen(port, '127.0.0.1');
    });

  try {
    httpUrl = await listenOnPort(preferredPort);
  } catch {
    httpUrl = await listenOnPort(0);
  }
  httpServer = server;
  return httpUrl;
}

const TOOLS = [
  {
    name: 'open_baay_desk',
    title: 'Baay_Desk',
    description:
      'Open the Baay_Desk top-down pixel art virtual office to watch active Gemini agents work, drink coffee, and read the newspaper.',
    inputSchema: {
      type: 'object',
      properties: {
        previewUrl: {
          type: 'boolean',
          description: 'Also start the local HTTP preview server for browser / IDE Simple Browser',
        },
      },
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Baay_Desk' },
          { type: 'global', title: 'Baay_Desk' },
        ],
      },
    },
  },
  {
    name: 'get_desk_state',
    title: 'Get Baay_Desk State',
    description: 'Return current agent activity states and recent events for the Baay_Desk UI.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'set_desk_enabled',
    title: 'Toggle Baay_Desk Tracking',
    description: 'Enable or pause Baay_Desk hook tracking.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: {
          type: 'boolean',
          description: 'True to enable tracking, false to pause.',
        },
      },
      required: ['enabled'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'start_web_preview',
    title: 'Start Baay_Desk Web Preview',
    description:
      'Start (or return) the local HTTP URL for opening Baay_Desk in Antigravity IDE Simple Browser or a web browser.',
    inputSchema: {
      type: 'object',
      properties: {
        port: {
          type: 'integer',
          description: 'Preferred localhost port (defaults to 4242)',
        },
      },
    },
  },
];

async function handleRequest(msg) {
  const { id, method, params } = msg;

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2025-03-26',
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: 'baay-desk',
            version: '1.0.0',
          },
        },
      };

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'resources/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: APP_URI,
              name: 'Baay_Desk Virtual Office',
              description: 'Top-down 2D pixel art virtual office for Antigravity agents',
              mimeType: 'text/html;profile=mcp-app',
            },
          ],
        },
      };

    case 'resources/read': {
      const uri = params?.uri;
      if (uri !== APP_URI) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }
      const html = await readOfficeHtml();
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: APP_URI,
              mimeType: 'text/html;profile=mcp-app',
              text: html,
              _meta: {
                ui: {
                  prefersBorder: false,
                },
              },
            },
          ],
        },
      };
    }

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: TOOLS },
      };

    case 'tools/call': {
      const toolName = params?.name;
      const args = params?.arguments || {};

      if (toolName === 'get_desk_state') {
        const raw = await loadState(stateFilePath);
        const view = buildViewState(raw);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: `${view.agents.length} agent(s) tracked in Baay_Desk.`,
              },
            ],
            structuredContent: view,
          },
        };
      }

      if (toolName === 'set_desk_enabled') {
        const raw = await loadState(stateFilePath);
        const nextEnabled =
          typeof args.enabled === 'boolean' ? args.enabled : raw.enabled === false;
        const updated = setTrackingEnabled(raw, nextEnabled);
        await saveStateAtomic(stateFilePath, updated);
        const view = buildViewState(updated);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: `Baay_Desk tracking is now ${view.enabled ? 'ON' : 'OFF'}.`,
              },
            ],
            structuredContent: view,
          },
        };
      }

      if (toolName === 'start_web_preview') {
        const port = Number.isInteger(args.port) && args.port >= 0 ? args.port : DEFAULT_PORT;
        const url = await startHttpServer(port);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: `Baay_Desk preview server running at ${url}`,
              },
            ],
            structuredContent: { url },
          },
        };
      }

      if (toolName === 'open_baay_desk') {
        const raw = await loadState(stateFilePath);
        const view = buildViewState(raw);
        let url = httpUrl;
        if (args.previewUrl) {
          url = await startHttpServer(DEFAULT_PORT);
        }
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: url
                  ? `Baay_Desk opened (${view.agents.length} active agent(s)). Local preview: ${url}`
                  : `Baay_Desk opened (${view.agents.length} active agent(s)).`,
              },
            ],
            structuredContent: {
              ...view,
              ...(url ? { previewUrl: url } : {}),
            },
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      };
    }

    default:
      if (id === undefined) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
  }
}

let stdinBuffer = '';
process.stdin.setEncoding('utf-8');
process.stdin.on('data', async (chunk) => {
  stdinBuffer += chunk;
  let newlineIdx;
  while ((newlineIdx = stdinBuffer.indexOf('\n')) !== -1) {
    const line = stdinBuffer.slice(0, newlineIdx).trim();
    stdinBuffer = stdinBuffer.slice(newlineIdx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id === undefined) {
        // Notification — no response
        continue;
      }
      const reply = await handleRequest(msg);
      if (reply) {
        process.stdout.write(`${JSON.stringify(reply)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: err?.message || 'Parse error' },
        })}\n`
      );
    }
  }
});

process.on('SIGTERM', () => {
  if (httpServer) httpServer.close();
  process.exit(0);
});
process.on('SIGINT', () => {
  if (httpServer) httpServer.close();
  process.exit(0);
});
