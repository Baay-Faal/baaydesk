import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  type AgentSnapshot,
  OfficeRenderer,
} from './officeRenderer';

interface DeskEvent {
  id: string;
  timestamp: number;
  summary: string;
}

interface DeskState {
  enabled?: boolean;
  agents: AgentSnapshot[];
  events: DeskEvent[];
}

const canvas = document.getElementById('office-canvas') as HTMLCanvasElement;
const liveDot = document.getElementById('live-dot') as HTMLElement;
const statsBar = document.getElementById('stats-bar') as HTMLElement;
const logDrawer = document.getElementById('log-drawer') as HTMLElement;
const btnPower = document.getElementById('btn-power') as HTMLButtonElement;
const btnDemo = document.getElementById('btn-demo') as HTMLButtonElement;
const btnLog = document.getElementById('btn-log') as HTMLButtonElement;

const renderer = new OfficeRenderer(canvas);
renderer.start();

let demoMode = false;
let latestRealState: DeskState = { enabled: true, agents: [], events: [] };
let demoTick = 0;
let mcpApp: App | null = null;

function getDemoState(): DeskState {
  const phase = Math.floor(demoTick / 6) % 4;
  const now = Date.now();
  const agents: AgentSnapshot[] = [
    {
      id: 'demo-gemini',
      label: 'Gemini',
      color: '#3B82F6',
      deskIndex: 0,
      activity: phase === 0 ? 'typing' : phase === 1 ? 'terminal' : phase === 2 ? 'coffee' : 'newspaper',
    },
    {
      id: 'demo-front',
      label: 'UI_Lead',
      color: '#10B981',
      deskIndex: 1,
      activity: phase === 1 ? 'coffee' : phase === 2 ? 'reading' : 'typing',
      isSubagent: true,
    },
    {
      id: 'demo-qa',
      label: 'SeniorQA',
      color: '#F59E0B',
      deskIndex: 3,
      activity: phase === 0 ? 'newspaper' : phase === 3 ? 'coffee' : 'terminal',
      isSubagent: true,
    },
  ];
  return {
    enabled: true,
    agents,
    events: [
      { id: 'd1', timestamp: now - 1500, summary: 'Gemini: edit_file (Mode Démo)' },
      { id: 'd2', timestamp: now - 4500, summary: 'UI_Lead went for a coffee' },
      { id: 'd3', timestamp: now - 9000, summary: 'SeniorQA is reading the newspaper' },
    ],
  };
}

function renderState(state: DeskState) {
  const isEnabled = state.enabled !== false;
  btnPower.dataset.enabled = String(isEnabled);
  btnPower.textContent = isEnabled ? 'ON' : 'OFF';
  liveDot.dataset.enabled = String(demoMode || isEnabled);

  const effective = demoMode ? getDemoState() : state;
  const agents = effective.agents || [];

  renderer.syncAgents(agents);

  if (!demoMode && !isEnabled) {
    statsBar.textContent = 'Suivi en pause (OFF)';
  } else {
    const breaking = agents.filter((a) => {
      const act = a.effectiveActivity || a.activity;
      return act === 'coffee' || act === 'newspaper';
    }).length;
    const working = agents.length - breaking;
    statsBar.textContent = `${working} au travail · ${breaking} en pause${demoMode ? ' (Démo)' : ''}`;
  }

  const events = effective.events || [];
  if (events.length === 0) {
    logDrawer.innerHTML = isEnabled
      ? '<div class="log-row"><span>En attente d’activité Gemini… (cliquez sur Démo pour tester l’animation)</span></div>'
      : '<div class="log-row"><span>Baay_Desk est sur OFF — cliquez sur ON pour reprendre le suivi.</span></div>';
    return;
  }

  logDrawer.innerHTML = events
    .slice(0, 12)
    .map((ev) => {
      const time = new Date(ev.timestamp).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      return `<div class="log-row"><span>${escapeHtml(ev.summary)}</span><span class="log-time">${time}</span></div>`;
    })
    .join('');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

btnPower.addEventListener('click', async () => {
  const nextEnabled = latestRealState.enabled === false;
  btnPower.disabled = true;
  try {
    if (mcpApp) {
      const res = await mcpApp.callServerTool({
        name: 'set_desk_enabled',
        arguments: { enabled: nextEnabled },
      });
      if (res?.structuredContent) {
        latestRealState = res.structuredContent as unknown as DeskState;
      }
    } else {
      const resp = await fetch('/api/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (resp.ok) {
        latestRealState = (await resp.json()) as DeskState;
      }
    }
  } catch {
    latestRealState = { ...latestRealState, enabled: nextEnabled };
  } finally {
    btnPower.disabled = false;
    renderState(latestRealState);
  }
});

btnDemo.addEventListener('click', () => {
  demoMode = !demoMode;
  btnDemo.dataset.active = String(demoMode);
  renderState(latestRealState);
});

btnLog.addEventListener('click', () => {
  const nextHidden = !logDrawer.hidden;
  logDrawer.hidden = nextHidden;
  btnLog.dataset.active = String(!nextHidden);
});

async function bootstrap() {
  const isEmbedded = window.parent !== window;

  if (isEmbedded) {
    const app = new App({ name: 'Baay_Desk', version: '1.0.0' }, {});
    app.ontoolinput = () => {};
    app.ontoolresult = (result) => {
      if (result?.structuredContent) {
        latestRealState = result.structuredContent as unknown as DeskState;
        renderState(latestRealState);
      }
    };
    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    try {
      await app.connect();
      mcpApp = app;
      const ctx = app.getHostContext();
      if (ctx?.theme) applyDocumentTheme(ctx.theme);
      if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

      setInterval(async () => {
        demoTick++;
        if (demoMode) {
          renderState(latestRealState);
          return;
        }
        try {
          const res = await app.callServerTool({ name: 'get_desk_state', arguments: {} });
          if (res?.structuredContent) {
            latestRealState = res.structuredContent as unknown as DeskState;
            renderState(latestRealState);
          }
        } catch {
          // Ignore transient polling errors when view closes/reloads
        }
      }, 900);
      return;
    } catch {
      mcpApp = null;
      // Fallback to HTTP polling if opened inside a non-MCP iframe (e.g. Simple Browser)
    }
  }

  // Standalone browser / IDE Simple Browser mode
  const pollHttp = async () => {
    demoTick++;
    if (demoMode) {
      renderState(latestRealState);
      return;
    }
    try {
      const resp = await fetch('/api/state', { cache: 'no-store' });
      if (resp.ok) {
        latestRealState = (await resp.json()) as DeskState;
        renderState(latestRealState);
      }
    } catch {
      renderState(latestRealState);
    }
  };
  await pollHttp();
  setInterval(pollHttp, 800);
}

bootstrap();
