export type AgentActivity =
  | 'typing'
  | 'terminal'
  | 'reading'
  | 'thinking'
  | 'delegating'
  | 'coffee'
  | 'newspaper';

export interface AgentSnapshot {
  id: string;
  label: string;
  model?: string;
  project?: string;
  color: string;
  deskIndex: number;
  activity: AgentActivity;
  effectiveActivity?: AgentActivity;
  isSubagent?: boolean;
  lastTool?: string | null;
}

interface TilePos {
  tx: number;
  ty: number;
}

interface SpriteAgent {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  tx: number;
  ty: number;
  path: TilePos[];
  dir: 'down' | 'up' | 'left' | 'right';
  activity: AgentActivity;
  deskIndex: number;
  isSubagent: boolean;
  walkPhase: number;
}

const TILE = 16;
const COLS = 20;
const ROWS = 13;

// Desk top-left tiles (each desk is 2 tiles wide x 1 tile tall; chair is 1 tile below)
const DESK_TILES: TilePos[] = [
  { tx: 2, ty: 3 },
  { tx: 6, ty: 3 },
  { tx: 10, ty: 3 },
  { tx: 2, ty: 7 },
  { tx: 6, ty: 7 },
  { tx: 10, ty: 7 },
];

const BOOKSHELF_SPOTS: TilePos[] = [
  { tx: 4, ty: 2 },
  { tx: 8, ty: 2 },
  { tx: 12, ty: 2 },
];

const COFFEE_SPOTS: TilePos[] = [
  { tx: 15, ty: 3 },
  { tx: 16, ty: 3 },
  { tx: 17, ty: 3 },
  { tx: 14, ty: 4 },
];

const NEWSPAPER_SPOTS: TilePos[] = [
  { tx: 15, ty: 8 },
  { tx: 16, ty: 8 },
  { tx: 17, ty: 8 },
  { tx: 14, ty: 9 },
];

const ENTRANCE: TilePos = { tx: 1, ty: 10 };

function buildCollisionGrid(): boolean[][] {
  const blocked = Array.from({ length: ROWS }, () => Array(COLS).fill(false));

  // Walls (top 2 rows, outer border)
  for (let x = 0; x < COLS; x++) {
    blocked[0][x] = true;
    blocked[1][x] = true;
    blocked[ROWS - 1][x] = true;
  }
  for (let y = 0; y < ROWS; y++) {
    blocked[y][0] = true;
    blocked[y][COLS - 1] = true;
  }

  // Desks (2x1 each)
  for (const d of DESK_TILES) {
    blocked[d.ty][d.tx] = true;
    blocked[d.ty][d.tx + 1] = true;
  }

  // Coffee counter (row 2, cols 15..17)
  blocked[2][15] = true;
  blocked[2][16] = true;
  blocked[2][17] = true;

  // Coffee table in lounge (row 10, cols 15..17)
  blocked[10][15] = true;
  blocked[10][16] = true;
  blocked[10][17] = true;

  // Plants
  blocked[11][1] = true;
  blocked[2][18] = true;
  blocked[11][18] = true;

  return blocked;
}

const COLLISION = buildCollisionGrid();

function findPath(start: TilePos, goal: TilePos): TilePos[] {
  if (start.tx === goal.tx && start.ty === goal.ty) return [];
  const queue: TilePos[] = [start];
  const visited = new Set<string>([`${start.tx},${start.ty}`]);
  const parent = new Map<string, TilePos>();
  const dirs = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.tx === goal.tx && curr.ty === goal.ty) {
      const path: TilePos[] = [];
      let step: TilePos | undefined = curr;
      while (step && !(step.tx === start.tx && step.ty === start.ty)) {
        path.unshift(step);
        step = parent.get(`${step.tx},${step.ty}`);
      }
      return path;
    }

    for (const { dx, dy } of dirs) {
      const nx = curr.tx + dx;
      const ny = curr.ty + dy;
      if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
      if (COLLISION[ny][nx] && !(nx === goal.tx && ny === goal.ty)) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      visited.add(key);
      parent.set(key, curr);
      queue.push({ tx: nx, ty: ny });
    }
  }
  return [goal];
}

function hashIdx(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function targetForActivity(agent: AgentSnapshot): TilePos {
  const act = agent.effectiveActivity || agent.activity;
  const idx = Math.abs(agent.deskIndex || 0) % DESK_TILES.length;
  const seed = hashIdx(agent.id);

  if (act === 'coffee') {
    return COFFEE_SPOTS[seed % COFFEE_SPOTS.length];
  }
  if (act === 'newspaper') {
    return NEWSPAPER_SPOTS[seed % NEWSPAPER_SPOTS.length];
  }
  if (act === 'reading') {
    return BOOKSHELF_SPOTS[seed % BOOKSHELF_SPOTS.length];
  }
  const desk = DESK_TILES[idx];
  return { tx: desk.tx, ty: desk.ty + 1 };
}

export class OfficeRenderer {
  private ctx: CanvasRenderingContext2D;
  private sprites = new Map<string, SpriteAgent>();
  private lastFrameTime = performance.now();

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
  }

  syncAgents(agents: AgentSnapshot[]) {
    const activeIds = new Set(agents.map((a) => a.id));
    for (const id of this.sprites.keys()) {
      if (!activeIds.has(id)) {
        this.sprites.delete(id);
      }
    }

    for (const snap of agents) {
      const target = targetForActivity(snap);
      const act = snap.effectiveActivity || snap.activity;
      const existing = this.sprites.get(snap.id);

      if (!existing) {
        const start = { ...ENTRANCE };
        this.sprites.set(snap.id, {
          id: snap.id,
          label: snap.label,
          color: snap.color || '#3B82F6',
          x: start.tx * TILE,
          y: start.ty * TILE,
          tx: target.tx,
          ty: target.ty,
          path: findPath(start, target),
          dir: 'up',
          activity: act,
          deskIndex: snap.deskIndex,
          isSubagent: Boolean(snap.isSubagent),
          walkPhase: 0,
        });
      } else {
        existing.label = snap.label;
        existing.color = snap.color || existing.color;
        existing.activity = act;
        if (existing.tx !== target.tx || existing.ty !== target.ty) {
          existing.tx = target.tx;
          existing.ty = target.ty;
          const curTile = {
            tx: Math.round(existing.x / TILE),
            ty: Math.round(existing.y / TILE),
          };
          existing.path = findPath(curTile, target);
        }
      }
    }
  }

  renderFrame = (now: number) => {
    const dt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.updateSprites(dt);
    this.drawRoom(now);
    this.drawAllSprites(now);

    requestAnimationFrame(this.renderFrame);
  };

  start() {
    requestAnimationFrame(this.renderFrame);
  }

  private updateSprites(dt: number) {
    const speed = 38; // pixels per second
    for (const sp of this.sprites.values()) {
      if (sp.path.length === 0) {
        if (sp.activity === 'newspaper') sp.dir = 'down';
        else sp.dir = 'up';
        continue;
      }

      const next = sp.path[0];
      const targetX = next.tx * TILE;
      const targetY = next.ty * TILE;
      const dx = targetX - sp.x;
      const dy = targetY - sp.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= speed * dt) {
        sp.x = targetX;
        sp.y = targetY;
        sp.path.shift();
      } else {
        sp.x += (dx / dist) * speed * dt;
        sp.y += (dy / dist) * speed * dt;
        if (Math.abs(dx) > Math.abs(dy)) {
          sp.dir = dx > 0 ? 'right' : 'left';
        } else {
          sp.dir = dy > 0 ? 'down' : 'up';
        }
      }
      sp.walkPhase += dt * 10;
    }
  }

  private px(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  private drawRoom(now: number) {
    const W = COLS * TILE;
    const H = ROWS * TILE;

    // 1. Warm wooden plank floor
    this.px(0, 0, W, H, '#C89B6E');
    for (let y = 32; y < H - 16; y += 8) {
      this.px(16, y, W - 32, 1, '#B58558');
      for (let x = 16 + ((y % 16) === 0 ? 0 : 12); x < W - 16; x += 24) {
        this.px(x, y, 1, 8, '#B58558');
      }
    }

    // 2. Coffee corner checkerboard tile (cols 14..18, rows 2..5)
    for (let ty = 2; ty <= 5; ty++) {
      for (let tx = 14; tx <= 18; tx++) {
        const light = (tx + ty) % 2 === 0;
        this.px(tx * TILE, ty * TILE, TILE, TILE, light ? '#E7DFD3' : '#CFC3B4');
      }
    }

    // 3. Lounge woven rug (cols 14..18, rows 7..11)
    this.px(14 * TILE - 2, 7 * TILE + 2, 5 * TILE + 2, 5 * TILE - 4, '#7E3F3F');
    this.px(14 * TILE, 7 * TILE + 4, 5 * TILE - 2, 5 * TILE - 8, '#984C4C');
    this.px(14 * TILE + 3, 7 * TILE + 7, 5 * TILE - 8, 5 * TILE - 14, '#A95C5C');

    // 4. Walls & baseboards
    this.px(0, 0, W, 28, '#2E2B3B');
    this.px(0, 28, W, 4, '#4B445C');
    this.px(0, 0, 16, H, '#272433');
    this.px(W - 16, 0, 16, H, '#272433');
    this.px(0, H - 16, W, 16, '#272433');

    // Window with soft daylight on back wall
    this.px(96, 5, 40, 18, '#1D1B26');
    this.px(98, 7, 17, 14, '#7DD3FC');
    this.px(117, 7, 17, 14, '#7DD3FC');
    this.px(100, 9, 5, 4, '#BAE6FD');
    this.px(119, 9, 5, 4, '#BAE6FD');

    // Framed poster + Wall clock
    this.px(24, 6, 16, 14, '#D97706');
    this.px(26, 8, 12, 10, '#FEF3C7');
    this.px(28, 10, 8, 3, '#F59E0B');

    this.px(198, 6, 14, 14, '#E5E7EB');
    this.px(200, 8, 10, 10, '#FFFFFF');
    this.px(204, 10, 2, 4, '#1F2937');
    this.px(204, 13, 4, 1, '#EF4444');

    // 5. Bookshelves along top wall (cols 4, 8, 12 at row 1)
    for (const bx of [4, 8, 12]) {
      const x = bx * TILE;
      this.px(x, 10, 16, 20, '#5C3A21');
      this.px(x + 2, 12, 12, 6, '#3F2715');
      this.px(x + 2, 20, 12, 6, '#3F2715');
      const books = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#A855F7'];
      for (let i = 0; i < 4; i++) {
        this.px(x + 3 + i * 3, 13, 2, 5, books[(bx + i) % books.length]);
        this.px(x + 3 + i * 3, 21, 2, 5, books[(bx + i + 2) % books.length]);
      }
    }

    // 6. Coffee Counter + Espresso Machine (cols 15..17, row 2)
    const cx = 15 * TILE;
    const cy = 2 * TILE;
    this.px(cx, cy, 48, 14, '#5A3B28');
    this.px(cx + 1, cy + 1, 46, 8, '#7A543B');
    // Espresso machine
    this.px(cx + 6, cy - 4, 14, 12, '#374151');
    this.px(cx + 8, cy - 2, 10, 5, '#9CA3AF');
    const blink = Math.floor(now / 500) % 2 === 0;
    this.px(cx + 15, cy + 4, 2, 2, blink ? '#EF4444' : '#22C55E');
    // Cups stack
    this.px(cx + 28, cy + 2, 4, 4, '#F9FAFB');
    this.px(cx + 34, cy + 2, 4, 4, '#F9FAFB');
    // Animated machine steam
    const steamOffset = Math.floor(now / 260) % 4;
    this.px(cx + 11, cy - 6 - steamOffset, 2, 2, 'rgba(255,255,255,0.65)');
    this.px(cx + 13, cy - 9 - steamOffset, 2, 2, 'rgba(255,255,255,0.4)');

    // 7. Newspaper Lounge Sofa & Coffee Table
    const sx = 15 * TILE;
    const sy = 8 * TILE;
    // Sofa (cols 15..17, row 8)
    this.px(sx - 2, sy - 2, 52, 15, '#334155');
    this.px(sx, sy + 2, 48, 11, '#475569');
    this.px(sx + 2, sy + 4, 14, 8, '#64748B');
    this.px(sx + 17, sy + 4, 14, 8, '#64748B');
    this.px(sx + 32, sy + 4, 14, 8, '#64748B');
    // Armchair at (14, 9)
    this.px(14 * TILE, 9 * TILE, 14, 14, '#334155');
    this.px(14 * TILE + 2, 9 * TILE + 3, 10, 9, '#64748B');

    // Coffee table with newspapers (cols 15..17, row 10)
    const tx = 15 * TILE + 4;
    const ty = 10 * TILE + 2;
    this.px(tx, ty, 40, 12, '#6B4226');
    this.px(tx + 2, ty + 2, 36, 8, '#855331');
    // Newspaper stack on table
    this.px(tx + 8, ty + 3, 10, 6, '#F3F4F6');
    this.px(tx + 10, ty + 4, 6, 1, '#4B5563');
    this.px(tx + 10, ty + 6, 5, 1, '#9CA3AF');
    // Coffee mug on table
    this.px(tx + 26, ty + 4, 4, 4, '#FDE68A');

    // 8. Six Workstations (Desks + Chairs + Monitors)
    const spriteByDesk = new Map<number, SpriteAgent>();
    for (const sp of this.sprites.values()) {
      if (sp.path.length === 0 && !['coffee', 'newspaper', 'reading'].includes(sp.activity)) {
        spriteByDesk.set(sp.deskIndex, sp);
      }
    }

    DESK_TILES.forEach((d, i) => {
      const dx = d.tx * TILE;
      const dy = d.ty * TILE;
      // Chair behind desk
      this.px(dx + 3, dy + 17, 10, 9, '#1F2937');
      this.px(dx + 4, dy + 18, 8, 6, '#374151');

      // Wooden Desk (32x14)
      this.px(dx, dy + 1, 32, 14, '#6B4423');
      this.px(dx + 1, dy + 2, 30, 11, '#8C5A32');

      // Monitor
      const activeSprite = spriteByDesk.get(i);
      let screenColor = '#1E293B';
      if (activeSprite) {
        if (activeSprite.activity === 'terminal') {
          screenColor = Math.floor(now / 220) % 2 === 0 ? '#16A34A' : '#22C55E';
        } else if (activeSprite.activity === 'typing' || activeSprite.activity === 'delegating') {
          screenColor = Math.floor(now / 280) % 2 === 0 ? '#38BDF8' : '#60A5FA';
        } else {
          screenColor = '#FBBF24';
        }
      }
      this.px(dx + 5, dy - 2, 14, 9, '#111827');
      this.px(dx + 6, dy - 1, 12, 7, screenColor);
      // Tiny keyboard & mug on desk
      this.px(dx + 6, dy + 9, 12, 3, '#D1D5DB');
      this.px(dx + 23, dy + 6, 4, 4, '#F8FAFC');
    });

    // 9. Potted Plants
    for (const [px, py] of [
      [1 * TILE + 2, 11 * TILE + 2],
      [18 * TILE + 2, 2 * TILE + 2],
      [18 * TILE + 2, 11 * TILE + 2],
    ]) {
      this.px(px + 2, py + 7, 8, 5, '#9A3412');
      this.px(px + 1, py + 2, 10, 6, '#15803D');
      this.px(px + 3, py, 6, 5, '#22C55E');
    }

    // 10. Subtle room labels
    this.ctx.font = 'bold 6px monospace';
    this.ctx.fillStyle = 'rgba(255,255,255,0.65)';
    this.ctx.fillText('WORKSTATIONS', 22, 41);
    this.ctx.fillText('CAFE', 15 * TILE + 12, 2 * TILE - 6);
    this.ctx.fillStyle = 'rgba(255,255,255,0.85)';
    this.ctx.fillText('NEWS', 15 * TILE + 12, 7 * TILE + 10);
  }

  private drawAllSprites(now: number) {
    const sorted = [...this.sprites.values()].sort((a, b) => a.y - b.y);
    for (const sp of sorted) {
      this.drawCharacter(sp, now);
    }
  }

  private drawCharacter(sp: SpriteAgent, now: number) {
    const isMoving = sp.path.length > 0;
    const bob = isMoving
      ? Math.round(Math.sin(sp.walkPhase) * 1.2)
      : sp.activity === 'typing'
        ? Math.floor(now / 140) % 2
        : 0;

    const x = Math.round(sp.x) + 2;
    const y = Math.round(sp.y) + bob;

    // Ground shadow
    this.px(x + 2, Math.round(sp.y) + 13, 8, 3, 'rgba(0,0,0,0.28)');

    // Legs (animated when walking)
    const legShift = isMoving ? (Math.floor(sp.walkPhase) % 2 === 0 ? 1 : -1) : 0;
    this.px(x + 3, y + 10 + legShift, 2, 3, '#1E293B');
    this.px(x + 7, y + 10 - legShift, 2, 3, '#1E293B');

    // Torso / shirt
    this.px(x + 2, y + 5, 8, 6, sp.color);
    // Arms
    this.px(x + 1, y + 6, 1, 4, sp.color);
    this.px(x + 10, y + 6, 1, 4, sp.color);

    // Head + hair
    this.px(x + 2, y, 8, 6, '#FDBA74');
    this.px(x + 2, y - 1, 8, 3, sp.isSubagent ? '#FDE047' : '#27272A');

    // Eyes (facing down or side)
    if (sp.dir !== 'up') {
      this.px(x + 4, y + 3, 1, 1, '#111827');
      this.px(x + 7, y + 3, 1, 1, '#111827');
    }

    // Activity props when arrived
    if (!isMoving) {
      if (sp.activity === 'coffee') {
        // Holding steaming mug
        this.px(x + 10, y + 6, 3, 3, '#F8FAFC');
        const steam = Math.floor(now / 300) % 3;
        this.px(x + 11, y + 3 - steam, 1, 2, 'rgba(255,255,255,0.85)');
      } else if (sp.activity === 'newspaper') {
        // Holding open pixel newspaper with flipping line
        this.px(x + 1, y + 6, 10, 5, '#F8FAFC');
        this.px(x + 5, y + 6, 1, 5, '#CBD5E1');
        this.px(x + 2, y + 8, 2, 1, '#475569');
        const flip = Math.floor(now / 900) % 2 === 0;
        this.px(x + 7, y + (flip ? 8 : 9), 3, 1, '#64748B');
      }
    }

    // Floating status badge & name above character
    const badge = this.activityBadge(sp.activity, isMoving);
    this.ctx.font = 'bold 5px monospace';
    const text = `${sp.label.slice(0, 9)} ${badge}`;
    const tw = Math.ceil(this.ctx.measureText(text).width) + 4;
    const bx = Math.max(2, Math.min(COLS * TILE - tw - 2, x + 6 - Math.floor(tw / 2)));
    const by = Math.max(2, y - 10);

    this.px(bx, by, tw, 7, 'rgba(17, 24, 39, 0.86)');
    this.ctx.fillStyle = '#F9FAFB';
    this.ctx.fillText(text, bx + 2, by + 5);
  }

  private activityBadge(act: AgentActivity, walking: boolean): string {
    if (walking) return '->';
    switch (act) {
      case 'typing':
        return '[CODE]';
      case 'terminal':
        return '[>_]';
      case 'reading':
        return '[DOC]';
      case 'delegating':
        return '[TEAM]';
      case 'coffee':
        return '[CAFE]';
      case 'newspaper':
        return '[NEWS]';
      default:
        return '[...]';
    }
  }
}
