/**
 * AcharyLab Floor — Realistic 3D Office Floor with Typed Rooms & Underground Utilities
 * Data-driven: room types define appearance, underground corridors show pipes/wiring
 * Based on Naksha principles (github.com/P4R1H/naksha) + proven office floor design
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* ---------- color helpers ---------- */
function C(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
function std(o) { return new THREE.MeshStandardMaterial(o); }

/* ---------- ROOM TYPE DEFINITIONS ---------- */
const ROOM_TYPES = {
  compute: {
    label: 'COMPUTE',
    color: 0x3b82f6,
    emoji: '🖥️',
    floorColor: 0x1e3a5f,
    wallColor: 0x2d4a7a,
    furniture: ['server-rack', 'server-rack', 'server-rack', 'switch', 'pdu'],
    ceiling: 'cable-tray',
    description: 'Compute nodes, hypervisors, orchestration',
  },
  storage: {
    label: 'STORAGE',
    color: 0x8b5cf6,
    emoji: '💾',
    floorColor: 0x3a1e5f,
    wallColor: 0x4a2a6a,
    furniture: ['storage-array', 'storage-array', 'tape-library', 'backup-server'],
    ceiling: 'fiber-tray',
    description: 'Block, file, object storage + backups',
  },
  database: {
    label: 'DATABASE',
    color: 0x059669,
    emoji: '🗄️',
    floorColor: 0x1e4a2e,
    wallColor: 0x2a5a3a,
    furniture: ['db-primary', 'db-replica', 'proxy', 'monitor'],
    ceiling: 'data-tray',
    description: 'Primary, replicas, connection pools',
  },
  network: {
    label: 'NETWORK',
    color: 0xf97316,
    emoji: '🌐',
    floorColor: 0x5f3a1e,
    wallColor: 0x7a4a2a,
    furniture: ['core-switch', 'edge-router', 'firewall', 'load-balancer'],
    ceiling: 'fiber-tray',
    description: 'Core switching, routing, edge termination',
  },
  security: {
    label: 'SECURITY',
    color: 0xdc2626,
    emoji: '🛡️',
    floorColor: 0x5f1e1e,
    wallColor: 0x7a2a2a,
    furniture: ['hsm', 'pki-ca', 'ids', 'vault'],
    ceiling: 'secure-tray',
    description: 'HSM, PKI, IDS/IPS, secrets vault',
  },
  ai: {
    label: 'AI/ML',
    color: 0xa855f7,
    emoji: '🧠',
    floorColor: 0x3e1e5f,
    wallColor: 0x5a2a7a,
    furniture: ['gpu-node', 'gpu-node', 'inference', 'training'],
    ceiling: 'power-tray',
    description: 'Training, inference, embeddings',
  },
  edge: {
    label: 'EDGE',
    color: 0xf38020,
    emoji: '☁️',
    floorColor: 0x5f4a1e,
    wallColor: 0x7a6a2a,
    furniture: ['edge-cache', 'edge-func', 'cdn-node', 'dns'],
    ceiling: 'fiber-tray',
    description: 'CDN, edge functions, DNS',
  },
  monitoring: {
    label: 'OBSERVABILITY',
    color: 0xeab308,
    emoji: '📊',
    floorColor: 0x5f5a1e,
    wallColor: 0x7a722a,
    furniture: ['metrics', 'logs', 'traces', 'alerts'],
    ceiling: 'data-tray',
    description: 'Metrics, logs, traces, alerting',
  },
  external: {
    label: 'EXTERNAL',
    color: 0x64748b,
    emoji: '🌐',
    floorColor: 0x2a3a4a,
    wallColor: 0x3a4a5a,
    furniture: ['github', 'notion', 'cloudflare', 'dockerhub', 'pypi', 'npm'],
    ceiling: 'fiber-tray',
    description: 'Internet-facing dependencies',
  },
};

/* ---------- FLOOR DATA - rooms grouped by type ---------- */
const FLOOR_PLAN = {
  gridSize: 20, // feet per grid unit
  wallThickness: 0.8, // feet
  corridorWidth: 12, // feet
  rows: [
    {
      id: 'row-database',
      z: -30,
      type: 'database',
      rooms: [
        { id: 'pg-primary', name: 'PostgreSQL 16', desk: 'Primary DB', url: 'https://oradb.vayalabs.in/' },
        { id: 'pg-replica', name: 'PG Replica', desk: 'Hot Standby', url: 'https://oradb.vayalabs.in/' },
        { id: 'pgpool', name: 'PgBouncer', desk: 'Conn Pool', url: 'https://oradb.vayalabs.in/' },
        { id: 'redis', name: 'Redis Cluster', desk: 'Cache Layer', url: 'https://oradb.vayalabs.in/' },
        { id: 'postgrest', name: 'PostgREST', desk: 'Auto REST', url: 'https://oradb.vayalabs.in/' },
      ],
    },
    {
      id: 'row-compute-auth',
      z: 0,
      type: 'compute',
      rooms: [
        { id: 'auth', name: 'Better-Auth', desk: 'OIDC + Passkeys', url: 'https://oradb.vayalabs.in/' },
        { id: 'mail', name: 'Mail Relay', desk: 'Postfix + DKIM', url: 'https://oradb.vayalabs.in/' },
        { id: 'sampada', name: 'Sampada API', desk: 'Inventory', url: 'https://sampada.vayalabs.in/' },
        { id: 'bepara', name: 'Bepara API', desk: 'Payments', url: 'https://bepara.vayalabs.in/' },
        { id: 'sadhan', name: 'Sadhan Server', desk: 'Workflows', url: 'https://sadhan.vayalabs.in/' },
      ],
    },
    {
      id: 'row-ai',
      z: 30,
      type: 'ai',
      rooms: [
        { id: 'mcp', name: 'MCP Hub', desk: 'Model Context', url: 'https://oradev.vayalabs.in/' },
        { id: 'ttyd', name: 'ttyd Terminal', desk: 'Web SSH', url: 'https://oradev.vayalabs.in/' },
        { id: 'pihole', name: 'Pi-hole', desk: 'DNS Ad Block', url: 'https://oradev.vayalabs.in/' },
        { id: 'unbound', name: 'Unbound DNS', desk: 'Recursive DNS', url: 'https://oradev.vayalabs.in/' },
        { id: 'tailscale', name: 'Tailscale', desk: 'Mesh VPN', url: 'https://oradev.vayalabs.in/' },
      ],
    },
    {
      id: 'row-ai-gpu',
      z: 60,
      type: 'ai',
      rooms: [
        { id: 'fail2ban', name: 'fail2ban', desk: 'IDPS', url: 'https://oradev.vayalabs.in/' },
        { id: 'stepca', name: 'step-ca', desk: 'PKI + ACME', url: 'https://oradev.vayalabs.in/' },
        { id: 'coturn', name: 'coturn', desk: 'STUN/TURN', url: 'https://oradev.vayalabs.in/' },
        { id: 'ollama', name: 'Ollama', desk: 'Local LLM 70B', url: 'https://oradev.vayalabs.in/' },
        { id: 'vllm', name: 'vLLM', desk: 'OpenAI API 2×A100', url: 'https://oradev.vayalabs.in/' },
      ],
    },
    {
      id: 'row-edge',
      z: 90,
      type: 'edge',
      rooms: [
        { id: 'whisper', name: 'Whisper API', desk: 'STT large-v3', url: 'https://oradev.vayalabs.in/' },
        { id: 'embedding', name: 'Embeddings', desk: 'BGE-M3 1024d', url: 'https://oradev.vayalabs.in/' },
        { id: 'chitra', name: 'Chitragupta', desk: 'GST Ledger', url: 'https://chitragupta.vayalabs.in/' },
        { id: 'bepara', name: 'Bepara', desk: 'Billing', url: 'https://bepara.vayalabs.in/' },
        { id: 'udhyam', name: 'Udhyam', desk: 'MSME Platform', url: 'https://udhyam.vayalabs.in/' },
      ],
    },
    {
      id: 'row-edge-apps',
      z: 120,
      type: 'edge',
      rooms: [
        { id: 'sampada', name: 'Sampada', desk: 'Inventory', url: 'https://sampada.vayalabs.in/' },
        { id: 'sadhan', name: 'Sadhan', desk: 'Workflows', url: 'https://sadhan.vayalabs.in/' },
        { id: 'vishwa', name: 'Vishwakarma', desk: 'Projects', url: 'https://vishwakarma.vayalabs.in/' },
        { id: 'darpan', name: 'Darpan', desk: 'DPDP Console', url: 'https://darpan.vayalabs.in/' },
        { id: 'prayog', name: 'Prayog', desk: 'Experiments', url: 'https://prayog.vayalabs.in/' },
      ],
    },
    {
      id: 'row-edge-ops',
      z: 150,
      type: 'edge',
      rooms: [
        { id: 'portfolio', name: 'Portfolio', desk: 'Showcase', url: 'https://portfolio.vayalabs.in/' },
        { id: 'narad', name: 'Narad Shell', desk: 'Ops Interface', url: 'https://narad.vayalabs.in/' },
        { id: 'gatus', name: 'Gatus Monitor', desk: 'Health Checks', url: 'https://gatus.vayalabs.in/' },
        { id: 'backup', name: 'Barman Backup', desk: 'WAL-G S3', url: 'https://oradb.vayalabs.in/' },
        { id: 'external', name: 'External Deps', desk: 'GitHub/Notion/CF', url: '' },
      ],
    },
  ],
};

/* ---------- light semantics ---------- */
const LIGHT_COLOR = {
  ok: C('#3d6b4f'),
  warn: C('#a2682a'),
  bad: C('#8f3b2e'),
  dark: C('#b9b6ad'),
};
const LIGHT_TEXT = {
  ok: 'OK',
  warn: 'MAINTENANCE',
  bad: 'ERROR',
  dark: 'NO RECENT CHECK',
};

function lightFor(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'ok' || s === 'healthy' || s === 'pass') return 'ok';
  if (s === 'degraded' || s === 'warning' || s === 'maintenance' || s === 'skipped') return 'warn';
  if (s === 'error' || s === 'fail' || s === 'failed' || s === 'down') return 'bad';
  return 'dark';
}

function healthOf(state) {
  const out = new Map();
  for (const run of (state && state.runs) || []) {
    for (const c of ((run.plugin_results && run.plugin_results.health) || [])) {
      const name = (c.details && c.details.endpoint) || String(c.check || '').replace(/^health:/, '');
      if (name && !out.has(name)) {
        out.set(name, {
          status: lightFor(c.status),
          raw: c.status,
          latency: c.details && c.details.response_time_ms,
          at: c.timestamp,
          url: c.details && c.details.url,
          check: c.check,
        });
      }
    }
  }
  return out;
}

/* ---------- quality tiers ---------- */
const TIERS = {
  low: { label: 'LOW', pr: () => 1, shadow: 0 },
  medium: { label: 'MED', pr: (w, h, d) => Math.min(d, 1.5), shadow: 1024 },
  high: { label: 'HIGH', pr: (w, h, d) => Math.min(d, 2), shadow: 2048 },
  ultra: { label: 'ULTRA', pr: (w, h, d) => Math.min(d * 1.5, 3), shadow: 4096 },
  '8k': { label: '8K', pr: (w, h) => Math.min(7680 / w, 4320 / h), shadow: 4096 },
};

/* ---------- renderer helpers ---------- */
function carpetTexture(baseColor) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const [r, gr, b] = [baseColor >> 16, (baseColor >> 8) & 0xff, baseColor & 0xff];
  g.fillStyle = `rgb(${r},${gr},${b})`;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = Math.max(0, Math.min(255, (r + gr + b) / 3 + (Math.random() - 0.5) * 60));
    g.fillStyle = `rgba(${v},${v+4},${v+12},${0.03 + Math.random() * 0.08})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(20, 16);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.95)');
  gr.addColorStop(.35, 'rgba(255,255,255,.4)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function pipeTexture(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const [r, gr, b] = [color >> 16, (color >> 8) & 0xff, color & 0xff];
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const noise = (Math.sin(x * 0.5) + Math.cos(y * 0.5)) * 8;
      const v = Math.max(0, Math.min(255, 120 + noise));
      g.fillStyle = `rgb(${Math.min(255, r + v)},${Math.min(255, gr + v)},${Math.min(255, b + v)})`;
      g.fillRect(x, y, 1, 1);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 10);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function box(w, h, d, m, x, y, z, cast) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  o.castShadow = cast !== false;
  o.receiveShadow = true;
  return o;
}

function inBox(parent, w, h, d, m, x, y, z) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  parent.add(o);
  return o;
}

function cylinder(r, h, rs, m, x, y, z) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, rs), m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

/* ---------- main class ---------- */
export class ThreeTower {
  constructor(options = {}) {
    this.container = options.container;
    this.onFloorSelect = options.onFloorSelect || (() => {});
    this.onReadoutUpdate = options.onReadoutUpdate || (() => {});
    
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    
    this.rooms = [];
    this.roomsByName = new Map();
    this.rowGroups = [];
    this.underground = null;
    
    this.selected = null;
    this.hovered = null;
    this.snapshot = null;
    this.offline = false;
    
    this.flowGroup = null;
    this.flows = [];
    this.flowVisible = false;
    this.undergroundVisible = false;
    
    this.tierKey = 'auto';
    this.curTier = 'high';
    this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    this.naradButler = null;
    this.naradPos = new THREE.Vector3(0, 2.0, 28.5);
    
    this.clock = new THREE.Clock();
    this.animationId = null;
    this.tw = null;
    this.mode = 'orbit';
    
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.down = { x: 0, y: 0 };
    
    this.init();
  }
  
  async init() {
    this.createRenderer();
    this.createScene();
    this.createCamera();
    this.createControls();
    this.createLighting();
    this.buildFloor();
    this.buildUnderground();
    this.createNaradButler();
    this.createFlowLines();
    this.setupUI();
    this.setupEventListeners();
    this.animate();
    
    window.addEventListener('resize', () => this.onResize());
    
    await this.poll();
    setInterval(() => this.poll(), 15000);
    
    try {
      const es = new EventSource('/api/stream', { withCredentials: true });
      es.addEventListener('state', () => this.poll());
    } catch (e) {}
  }
  
  createRenderer() {
    const canvas = document.createElement('canvas');
    canvas.id = 'gl';
    canvas.style.cssText = 'width:100%;height:100%;display:block;position:absolute;top:0;left:0;touch-action:none;';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Interactive 3D office floor. Drag to orbit, scroll to zoom, click a room to inspect. U: underground, F: flow');
    this.container.appendChild(canvas);
    
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (e) {
      this.showError('WebGL 2 with hardware acceleration is required.');
      return;
    }
    
    if (!this.renderer.capabilities.isWebGL2) {
      this.showError('WebGL 2 with hardware acceleration is required.');
      return;
    }
    
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  }
  
  showError(message) {
    const div = document.createElement('div');
    div.id = 'nogl';
    div.style.cssText = `position:fixed;inset:0;z-index:9;display:grid;place-items:center;padding:24px;text-align:center;background:#e8e6df;font:400 14px/1.6 var(--font-body);color:var(--ink);`;
    div.textContent = message;
    this.container.appendChild(div);
  }
  
  createScene() {
    this.scene = new THREE.Scene();
    this.scene.background = C('#e8e6df');
    this.scene.fog = new THREE.Fog(C('#e8e6df'), 220, 400);
  }
  
  createCamera() {
    this.camera = new THREE.PerspectiveCamera(38, this.width / this.height, 0.5, 800);
    this.camera.position.set(104, 90, 120);
  }
  
  createControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 400;
    this.controls.minPolarAngle = 0.1;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.target.set(0, 2, 60);
    this.controls.autoRotate = !this.reduce;
    this.controls.autoRotateSpeed = 0.2;
  }
  
  createLighting() {
    this.scene.add(new THREE.HemisphereLight(C('#fffef5'), C('#e8dcc8'), 0.8));
    
    const key = new THREE.DirectionalLight(C('#fff8f0'), 1.5);
    key.position.set(-80, 130, 70);
    key.castShadow = true;
    key.shadow.camera.left = -110;
    key.shadow.camera.right = 110;
    key.shadow.camera.top = 110;
    key.shadow.camera.bottom = -110;
    key.shadow.camera.near = 10;
    key.shadow.camera.far = 380;
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.03;
    this.scene.add(key);
    this.keyLight = key;
    
    const fill = new THREE.DirectionalLight(C('#f5f0e8'), 0.5);
    fill.position.set(90, 60, -60);
    this.scene.add(fill);
    
    const ambient = new THREE.AmbientLight(C('#fffef5'), 0.3);
    this.scene.add(ambient);
    
    // Accent lights per row type
    this.rowGroups.forEach(row => {
      const type = ROOM_TYPES[row.type];
      if (type) {
        const accent = new THREE.PointLight(type.color, 80, 50, 2);
        accent.position.set(0, 20, row.z);
        this.scene.add(accent);
      }
    });
  }
  
  buildFloor() {
    // Materials
    const mGround = std({ color: C('#dddcd6'), roughness: 1 });
    const mSlab = std({ color: C('#c9c3b5'), roughness: 0.95 });
    const mWall = std({ color: C('#eeeae0'), roughness: 0.85 });
    const mWallSide = std({ color: C('#d5cfc2'), roughness: 0.9 });
    const mPartition = std({ color: C('#b8c0c7'), roughness: 0.82 });
    const mPartitionTrim = std({ color: C('#7d8892'), roughness: 0.6, metalness: 0.3 });
    const mDesk = std({ color: C('#8a6247'), roughness: 0.62, metalness: 0.05 });
    const mDeskEdge = std({ color: C('#6a4833'), roughness: 0.7 });
    const mMetal = std({ color: C('#4e545c'), roughness: 0.45, metalness: 0.6 });
    const mFabric = std({ color: C('#46525f'), roughness: 0.95 });
    const mPlant = std({ color: C('#5f7d52'), roughness: 1 });
    const mPot = std({ color: C('#a9603f'), roughness: 0.8 });
    const mScreen = std({ color: C('#20252c'), emissive: C('#3d6b4f'), emissiveIntensity: 0.3, roughness: 0.35 });
    const mMetalTrim = std({ color: C('#7d8892'), roughness: 0.6, metalness: 0.3 });
    
    function ledMat() {
      return new THREE.MeshStandardMaterial({
        color: C('#b9b6ad'),
        emissive: C('#000'),
        emissiveIntensity: 0,
        roughness: 0.3,
        metalness: 0.1,
      });
    }
    
    const glowTex = glowTexture();
    
    // Building shell
    const gnd = new THREE.Mesh(new THREE.PlaneGeometry(800, 800).rotateX(-Math.PI / 2), mGround);
    gnd.position.y = -0.6;
    gnd.receiveShadow = true;
    this.scene.add(gnd);
    
    box(200, 1, 200, mSlab, 0, -0.1, 60, false);
    
    // Corridor carpet (runs full length)
    const corridorCarpet = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 180).rotateX(-Math.PI / 2),
      std({ color: C('#ffffff'), map: carpetTexture(0x7f8691), roughness: 1, metalness: 0 })
    );
    corridorCarpet.position.set(0, 0.41, 60);
    corridorCarpet.receiveShadow = true;
    this.scene.add(corridorCarpet);
    
    // Perimeter walls
    [[0, -55, 200, 1], [0, 175, 200, 1]].forEach(p => 
      box(p[2], 4, p[3], std({ color: C('#eeeae0'), roughness: 0.85 }), p[0], 2, p[1]));
    [[-100, 0], [100, 0]].forEach(p => 
      box(1, 4, 200, std({ color: C('#d5cfc2'), roughness: 0.9 }), p[0], 2, p[1] + 60));
    [[-100, -55], [100, -55], [-100, 175], [100, 175]].forEach(p => 
      box(2, 5.5, 2, std({ color: C('#eeeae0'), roughness: 0.85 }), p[0], 2.75, p[1] + 60));
    
    // Central corridor walls (mitred corners like Naksha)
    this.buildCorridorWalls(mPartition, mPartitionTrim);
    
    // Grid for flow toggle
    this.grid = new THREE.GridHelper(180, 60, C('#9aa3ab'), C('#b8bec4'));
    this.grid.position.set(0, 0.68, 60);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.15;
    this.grid.visible = false;
    this.scene.add(this.grid);
    
    // Build each row
    FLOOR_PLAN.rows.forEach((row, rowIndex) => {
      const type = ROOM_TYPES[row.type];
      const rowGroup = new THREE.Group();
      rowGroup.name = row.id;
      this.scene.add(rowGroup);
      this.rowGroups.push({ ...row, group: rowGroup, type: row.type });
      
      // Row carpet with type color
      const rowCarpet = new THREE.Mesh(
        new THREE.PlaneGeometry(170, 28).rotateX(-Math.PI / 2),
        std({ color: C(type.floorColor), map: carpetTexture(type.floorColor), roughness: 0.98, metalness: 0 })
      );
      rowCarpet.position.set(0, 0.42, row.z);
      rowCarpet.receiveShadow = true;
      rowGroup.add(rowCarpet);
      
      // Row beam
      const roomW = 30, roomD = 22, gap = 4;
      const w = row.rooms.length * roomW + (row.rooms.length - 1) * gap;
      const beam = box(w + 4, 0.5, 1.2, 
        std({ color: type.wallColor, roughness: 0.6, metalness: 0.3 }), 
        0, 7.4, row.z, false);
      rowGroup.add(beam);
      
      row.rooms.forEach((def, i) => {
        const x = -w / 2 + roomW / 2 + i * (roomW + gap);
        this.buildRoom(rowGroup, def, row, type, x, roomW, roomD, row.z, i, type, mDesk, mDeskEdge, mMetal, mFabric, mPlant, mPot, mScreen, mMetalTrim, mPartition, mPartitionTrim, ledMat, glowTex);
      });
    });
  }
  
  buildCorridorWalls(mPartition, mPartitionTrim) {
    // Central corridor (14ft wide) running full length
    const corridorZ = 60; // center
    const corridorHalfWidth = 7;
    const corridorLength = 180;
    
    // Corridor side walls
    box(14, 4.2, 0.6, mPartition, 0, 2.1, corridorZ - corridorHalfWidth - 0.3, false);
    box(14, 4.2, 0.6, mPartition, 0, 2.1, corridorZ + corridorHalfWidth + 0.3, false);
    
    // Corridor end walls
    box(0.6, 4.2, 14, mPartition, -7.3, 2.1, corridorZ - corridorLength/2, false);
    box(0.6, 4.2, 14, mPartition, 7.3, 2.1, corridorZ - corridorLength/2, false);
    box(0.6, 4.2, 14, mPartition, -7.3, 2.1, corridorZ + corridorLength/2, false);
    box(0.6, 4.2, 14, mPartition, 7.3, 2.1, corridorZ + corridorLength/2, false);
    
    // Trim at ceiling
    box(14.6, 0.3, 0.8, mPartitionTrim, 0, 4.35, corridorZ - corridorHalfWidth - 0.3, false);
    box(14.6, 0.3, 0.8, mPartitionTrim, 0, 4.35, corridorZ + corridorHalfWidth + 0.3, false);
  }
  
  buildRoom(group, def, row, typeObj, x, roomW, roomD, z, i, typeDef, mDesk, mDeskEdge, mMetal, mFabric, mPlant, mPot, mScreen, mMetalTrim, mPartition, mPartitionTrim, ledMat, glowTex) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    group.add(g);
    
    const frontZ = z < 60 ? roomD / 2 : -roomD / 2;
    
    // Floor tile (raised floor)
    inBox(g, roomW - 1, 0.3, roomD - 1, std({ color: C('#d9d4c8'), roughness: 1 }), 0, 0.15, 0);
    
    // Partitions - taller for room separation
    inBox(g, roomW, 4.5, 0.7, mPartition, 0, 2.75, -frontZ);
    [-1, 1].forEach(s => inBox(g, 0.7, 4.5, roomD, mPartition, s * roomW / 2, 2.25, 0));
    inBox(g, roomW, 1.5, 0.7, mPartition, 0, 1.25, frontZ);
    inBox(g, roomW + 0.4, 0.35, 1.0, mPartitionTrim, 0, 5.2, -frontZ);
    
    // Type-specific furniture - pass the string key (row.type)
    this.buildRoomFurniture(g, row.type, roomW, roomD, frontZ, mDesk, mDeskEdge, mMetal, mFabric, mPlant, mPot, mScreen, mMetalTrim);
    
    // Status LED
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 0.5, 18), mPartitionTrim);
    ped.position.set(-roomW / 2 + 2.6, 0.72, roomD / 2 - 2.6);
    g.add(ped);
    const lm = ledMat();
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.7, 18, 14), lm);
    led.position.set(-roomW / 2 + 2.6, 1.5, roomD / 2 - 2.6);
    g.add(led);
    
    const gm = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color('#b9b6ad'), transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
    const glow = new THREE.Sprite(gm);
    glow.scale.set(4, 4, 1);
    glow.position.copy(led.position);
    glow.renderOrder = 9;
    g.add(glow);
    
    // Nameplate
    inBox(g, 5, 0.8, 0.2, std({ color: C('#eeeae0'), roughness: 0.85 }), 0, 2.1, -frontZ + 0.5);
    
    // Label sprite
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 128;
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(11.5, 2.9, 1);
    sp.position.set(0, 8.5, 0);
    sp.renderOrder = 10;
    g.add(sp);
    
    const helper = new THREE.BoxHelper(g, new THREE.Color('#c17f59'));
    helper.visible = false;
    this.scene.add(helper);
    
    const r = {
      def,
      tile: g,
      g,
      led,
      ledMat: lm,
      glowMat: gm,
      screenMat: mScreen,
      tex,
      cv,
      sp,
      helper,
      status: 'dark',
      info: null,
      front: z + (z < 60 ? roomD / 2 : -roomD / 2),
      type: row.type,
      rowZ: z,
    };
    
    this.rooms.push(r);
    this.roomsByName.set(def.name, r);
    g.userData.roomRef = r;
    this.paintLabel(r);
  }
  
  buildRoomFurniture(g, type, roomW, roomD, frontZ, mDesk, mDeskEdge, mMetal, mFabric, mPlant, mPot, mScreen, mMetalTrim) {
    const furniture = ROOM_TYPES[type].furniture;
    const fx = 0;
    const fy = 0;
    
    furniture.forEach((item, idx) => {
      const offsetX = (idx % 2 - 0.5) * 6;
      const offsetZ = Math.floor(idx / 2) * -8 + 4;
      
      switch (item) {
        case 'server-rack':
          // Tall server rack
          inBox(g, 2.5, 6.5, 3.5, std({ color: C('#1a1a2e'), roughness: 0.3, metalness: 0.7 }), offsetX, 3.25, offsetZ);
          // Blinkenlights
          for (let u = 0; u < 10; u++) {
            const light = new THREE.Mesh(
              new THREE.BoxGeometry(2.2, 0.15, 0.1),
              new THREE.MeshBasicMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 0.8 })
            );
            light.position.set(offsetX, 0.5 + u * 0.6, offsetZ + 1.8);
            g.add(light);
            light.userData = { blink: true, baseColor: 0x3b82f6, phase: u * 0.3 };
          }
          break;
          
        case 'storage-array':
          // Storage array - wider, shorter
          inBox(g, 4, 3.5, 4, std({ color: C('#2a1a3e'), roughness: 0.25, metalness: 0.6 }), offsetX, 1.75, offsetZ);
          // Drive LEDs
          for (let d = 0; d < 12; d++) {
            const light = new THREE.Mesh(
              new THREE.BoxGeometry(0.2, 0.15, 0.1),
              new THREE.MeshBasicMaterial({ color: 0xa855f7, emissive: 0xa855f7, emissiveIntensity: 1 })
            );
            light.position.set(offsetX - 1.5 + (d % 4) * 1.0, 0.6, offsetZ + 1.5 - Math.floor(d / 4) * 0.5);
            g.add(light);
            light.userData = { blink: true, baseColor: 0xa855f7, phase: d * 0.2 };
          }
          break;
          
        case 'db-primary':
        case 'db-replica':
        case 'proxy':
        case 'monitor':
          // Database servers
          inBox(g, 3, 4, 3, std({ color: C('#1e3a2e'), roughness: 0.3, metalness: 0.5 }), offsetX, 2, offsetZ);
          break;
          
        case 'gpu-node':
          // GPU server - taller with power
          inBox(g, 3, 7, 4, std({ color: C('#2e1a3e'), roughness: 0.25, metalness: 0.6 }), offsetX, 3.5, offsetZ);
          // Power connectors
          for (let p = 0; p < 4; p++) {
            const conn = new THREE.Mesh(
              new THREE.CylinderGeometry(0.15, 0.15, 0.5, 8),
              std({ color: C('#ff6b35'), roughness: 0.2, metalness: 0.8 })
            );
            conn.position.set(offsetX - 1.2 + p * 0.8, 7.2, offsetZ);
            conn.rotation.x = Math.PI / 2;
            g.add(conn);
          }
          break;
          
        case 'core-switch':
        case 'edge-router':
        case 'firewall':
        case 'load-balancer':
          // Network gear - horizontal with ports
          inBox(g, 5, 1.5, 3, std({ color: C('#2a3a4a'), roughness: 0.3, metalness: 0.5 }), offsetX, 0.75, offsetZ);
          // Port LEDs
          for (let p = 0; p < 24; p++) {
            const light = new THREE.Mesh(
              new THREE.BoxGeometry(0.12, 0.08, 0.05),
              new THREE.MeshBasicMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 1 })
            );
            light.position.set(offsetX - 2.2 + p * 0.18, 1.4, offsetZ + 1.52);
            g.add(light);
            light.userData = { blink: true, baseColor: 0xf97316, phase: p * 0.1 };
          }
          break;
          
        case 'hsm':
        case 'pki-ca':
        case 'vault':
          // Security appliances
          inBox(g, 2.5, 3, 2.5, std({ color: C('#3e1a1a'), roughness: 0.2, metalness: 0.7 }), offsetX, 1.5, offsetZ);
          break;
          
        case 'inference':
        case 'training':
          inBox(g, 3, 4, 3, std({ color: C('#3a1a4a'), roughness: 0.25, metalness: 0.5 }), offsetX, 2, offsetZ);
          break;
          
        case 'edge-cache':
        case 'edge-func':
        case 'cdn-node':
        case 'dns':
          inBox(g, 3, 2.5, 2.5, std({ color: C('#3a3a1a'), roughness: 0.3, metalness: 0.4 }), offsetX, 1.25, offsetZ);
          break;
          
        case 'metrics':
        case 'logs':
        case 'traces':
        case 'alerts':
          inBox(g, 2.5, 3, 2.5, std({ color: C('#3a3a1a'), roughness: 0.3, metalness: 0.3 }), offsetX, 1.5, offsetZ);
          break;
          
        case 'github':
        case 'notion':
        case 'cloudflare':
        case 'dockerhub':
        case 'pypi':
        case 'npm':
          // External deps - minimal representation
          inBox(g, 2.5, 2, 2, std({ color: C('#2a3a4a'), roughness: 0.4, metalness: 0.3 }), offsetX, 1, offsetZ);
          break;
          
        case 'tape-library':
        case 'backup-server':
          inBox(g, 3, 5, 3, std({ color: C('#2a1a3e'), roughness: 0.3, metalness: 0.4 }), offsetX, 2.5, offsetZ);
          break;
          
        default:
          // Generic desk
          inBox(g, 3, 2.5, 2.5, std({ color: C('#8a6247'), roughness: 0.62, metalness: 0.05 }), offsetX, 1.25, offsetZ);
      }
    });
    
    // Common elements for all rooms
    // Desk area (front)
    inBox(g, 7, 0.35, 2.8, std({ color: C('#8a6247'), roughness: 0.62, metalness: 0.05 }), 0, 2.2, 0);
    inBox(g, 7.2, 0.16, 3, std({ color: C('#6a4833'), roughness: 0.7 }), 0, 2.02, 0);
    [[-3, 1], [3, 1], [-3, -1], [3, -1]].forEach(p => 
      inBox(g, 0.38, 1.6, 0.38, std({ color: C('#4e545c'), roughness: 0.45, metalness: 0.6 }), p[0], 1.2, p[1]));
    
    // Monitor
    inBox(g, 3.4, 2, 0.22, std({ color: C('#4e545c'), roughness: 0.45, metalness: 0.6 }), 0, 3.5, -0.6);
    const sm = std({ color: C('#20252c'), emissive: C('#3d6b4f'), emissiveIntensity: 0.3, roughness: 0.35 });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 1.65), sm);
    scr.position.set(0, 3.5, -0.47);
    g.add(scr);
    
    // Keyboard
    inBox(g, 0.3, 0.75, 0.3, std({ color: C('#4e545c'), roughness: 0.45, metalness: 0.6 }), 0, 2.7, -0.6);
    
    // Chair
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.35, 18), std({ color: C('#46525f'), roughness: 0.95 }));
    seat.position.set(0, 1.05, 4);
    g.add(seat);
    inBox(g, 2, 1.7, 0.25, std({ color: C('#46525f'), roughness: 0.95 }), 0, 1.95, 4.9);
    
    // Plant
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.55, 0.85, 16), std({ color: C('#a9603f'), roughness: 0.8 }));
    pot.position.set(roomW / 2 - 2.4, 0.9, roomD / 2 - 2.4);
    g.add(pot);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), std({ color: C('#5f7d52'), roughness: 1 }));
    leaf.position.set(roomW / 2 - 2.4, 2.2, roomD / 2 - 2.4);
    g.add(leaf);
    
    // Pendant lamp
    inBox(g, 0.12, 1.3, 0.12, std({ color: C('#4e545c'), roughness: 0.45, metalness: 0.6 }), 0, 6.7, 0);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.6, 0.5, 18, 1, true), std({ color: C('#7d8892'), roughness: 0.6, metalness: 0.3 }));
    shade.position.set(0, 6, 0);
    g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), new THREE.MeshBasicMaterial({ color: C('#fff2d8') }));
    bulb.position.set(0, 5.75, 0);
    g.add(bulb);
    const lamp = new THREE.PointLight(C('#fff0d6'), 0.5, 20, 2);
    lamp.position.set(0, 5.7, 0);
    g.add(lamp);
  }
  
  buildUnderground() {
    // Underground utility level at y = -8
    this.underground = new THREE.Group();
    this.underground.name = 'Underground';
    this.underground.position.y = -8;
    this.underground.visible = false;
    this.scene.add(this.underground);
    
    const depth = -8;
    const corridorY = depth + 2;
    
    // Main utility corridor (runs parallel to surface corridor)
    const utilCorridor = box(16, 3, 190, std({ color: C('#1a1a1a'), roughness: 0.9, metalness: 0.1 }), 0, depth + 1.5, 60);
    this.underground.add(utilCorridor);
    
    // Utility pipes/conduits
    const UTILITIES = [
      { name: 'POWER', color: 0xff6b35, y: 0.5, radius: 0.3, desc: '3-phase 480V', texture: pipeTexture(0xff6b35) },
      { name: 'COOLING', color: 0x2196f3, y: 1.5, radius: 0.4, desc: 'Chilled water 18°C', texture: pipeTexture(0x2196f3) },
      { name: 'FIBER', color: 0xffeb3b, y: 2.5, radius: 0.2, desc: '100Gbps DWDM', texture: pipeTexture(0xffeb3b) },
      { name: 'DATA', color: 0x00e5ff, y: 3.5, radius: 0.25, desc: '10GbE mesh', texture: pipeTexture(0x00e5ff) },
    ];
    
    UTILITIES.forEach((util, i) => {
      // Main trunk
      const pipe = cylinder(util.radius, 190, 16, 
        std({ color: util.color, roughness: 0.25, metalness: 0.7, map: util.texture }), 
        0, corridorY + util.y, 60);
      pipe.rotation.x = Math.PI / 2;
      this.underground.add(pipe);
      pipe.userData = { utility: util.name, trunk: true };
      
      // Vertical risers to each row
      FLOOR_PLAN.rows.forEach((row, ri) => {
        const riser = cylinder(util.radius * 0.6, 10, 12, 
          std({ color: util.color, roughness: 0.25, metalness: 0.7 }),
          0, depth + 3 + 5, row.z);
        riser.rotation.x = Math.PI / 2;
        this.underground.add(riser);
        
        // Horizontal branch to row
        const branch = cylinder(util.radius * 0.5, 30, 12, 
          std({ color: util.color, roughness: 0.3, metalness: 0.6 }),
          0, depth + 8, row.z);
        branch.rotation.z = Math.PI / 2;
        this.underground.add(branch);
        
        // Valve/access point at each row
        const valve = new THREE.Mesh(
          new THREE.SphereGeometry(util.radius * 1.2, 16, 16),
          std({ color: util.color, roughness: 0.15, metalness: 0.8, emissive: util.color, emissiveIntensity: 0.3 })
        );
        valve.position.set(0, corridorY + util.y, row.z);
        this.underground.add(valve);
        valve.userData = { pulse: true, utility: util.name, row: row.id, phase: ri * 0.5 };
      });
    });
    
    // Cable trays (ladder style)
    for (let x = -6; x <= 6; x += 4) {
      const tray = box(0.3, 0.15, 190, std({ color: C('#2a2a2a'), roughness: 0.8, metalness: 0.5 }), x, depth + 4.5, 60);
      this.underground.add(tray);
      
      // Cables in tray
      for (let c = 0; c < 6; c++) {
        const cable = cylinder(0.08, 190, 6, std({ color: [0x3b82f6, 0xff6b35, 0x2196f3, 0xffeb3b, 0x00e5ff, 0x30a46c][c], roughness: 0.5 }), x, depth + 4.7, 60);
        cable.rotation.x = Math.PI / 2;
        cable.position.y += c * 0.03;
        this.underground.add(cable);
      }
    }
    
    // Access hatches at each row
    FLOOR_PLAN.rows.forEach(row => {
      const hatch = box(4, 0.2, 4, std({ color: C('#2a2a2a'), roughness: 0.7, metalness: 0.5 }), 0, depth + 0.1, row.z);
      this.underground.add(hatch);
      
      // Hatch label
      const label = document.createElement('div');
      label.className = 'underground-hatch-label';
      label.innerHTML = `🔽 ${row.id.toUpperCase()}`;
      label.style.cssText = `position:absolute;pointer-events:none;color:#fff;font:500 11px "JetBrains Mono",monospace;background:rgba(26,26,26,.9);padding:4px 8px;border-radius:4px;white-space:nowrap;opacity:0;z-index:10;`;
      this.underground.add(label);
      hatch.userData.label = label;
      hatch.userData.labelPos = new THREE.Vector3(0, 0.5, row.z);
    });
    
    // Lighting
    const underLight = new THREE.HemisphereLight(C('#3a3a3a'), C('#1a1a1a'), 0.8);
    this.underground.add(underLight);
  }
  
  createNaradButler() {
    this.naradButler = new THREE.Group();
    this.naradButler.name = 'NaradButler';
    
    const jacket = std({ color: C('#2b3442'), roughness: 0.9 });
    const skin = std({ color: C('#d6b096'), roughness: 0.9 });
    const trim = std({ color: C('#c17f59'), roughness: 0.7 });
    
    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3, 1.2), jacket);
    torso.position.set(0, 1.5, 0);
    torso.castShadow = true;
    this.naradButler.add(torso);
    
    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.82, 20, 16), skin);
    head.position.set(0, 3.8, 0);
    head.castShadow = true;
    this.naradButler.add(head);
    
    // Hair
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.45), 
      std({ color: C('#2a2724'), roughness: 1 }));
    hair.position.set(0, 3.95, 0);
    this.naradButler.add(hair);
    
    // Arms
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.1, 8), jacket);
      arm.position.set(side * 1.45, 1.8, 0);
      arm.rotation.z = side * 0.3;
      arm.castShadow = true;
      this.naradButler.add(arm);
    }
    
    // Tray
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.9, 0.12, 18), 
      std({ color: C('#b9a06f'), metalness: 0.6, roughness: 0.4 }));
    tray.position.set(1.7, 1.05, 0.5);
    this.naradButler.add(tray);
    
    this.naradButler.position.set(0, 1.8, 28.5);
    this.naradButler.rotation.y = Math.PI;
    this.scene.add(this.naradButler);
  }
  
  createFlowLines() {
    this.flowGroup = new THREE.Group();
    this.flowGroup.visible = false;
    this.scene.add(this.flowGroup);
    
    function addFlow(a, b, color) {
      const mid = new THREE.Vector3((a.x + b.x) / 2, 1.4, (a.z + b.z) / 2 + 2);
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),
        new THREE.LineBasicMaterial({ color: C(color), transparent: true, opacity: 0.42 })
      );
      this.flowGroup.add(line);
      const pkt = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 10, 8), 
        new THREE.MeshBasicMaterial({ color: C(color) })
      );
      this.flowGroup.add(pkt);
      this.flows.push({ curve, pkt, phase: Math.random() });
    }
    
    // Rooms → Narad
    this.rooms.forEach(r => {
      addFlow.call(this, 
        new THREE.Vector3(r.g.position.x, 1.1, r.front), 
        new THREE.Vector3(0, 1.5, 28.5), 
        '#c17f59'
      );
    });
    
    // Shared services → Narad
    const services = [
      { x: -40, z: 35.5, color: '#3d6b4f' },
      { x: -20, z: 35.5, color: '#3d6b4f' },
      { x: 0, z: 35.5, color: '#dc2626' },
      { x: 20, z: 35.5, color: '#f97316' },
      { x: 40, z: 35.5, color: '#eab308' },
    ];
    
    services.forEach(s => {
      addFlow.call(this, 
        new THREE.Vector3(0, 1.5, 28.5), 
        new THREE.Vector3(s.x, 1.2, s.z), 
        s.color
      );
    });
  }
  
  setupUI() {
    const tiersContainer = document.getElementById('tiers');
    if (tiersContainer) {
      tiersContainer.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;
        this.tierKey = btn.dataset.q;
        this.applyTier(this.tierKey === 'auto' ? 'high' : this.tierKey);
      });
    }
    
    const camsContainer = document.getElementById('cams');
    if (camsContainer) {
      camsContainer.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (btn) this.setMode(btn.dataset.m);
      });
    }
    
    const flowToggle = document.getElementById('flow-toggle');
    if (flowToggle) {
      flowToggle.addEventListener('click', e => {
        this.flowVisible = !this.flowVisible;
        this.flowGroup.visible = this.flowVisible;
        this.grid.visible = this.flowVisible;
        e.currentTarget.setAttribute('aria-pressed', String(this.flowVisible));
        e.currentTarget.textContent = 'Flow: ' + (this.flowVisible ? 'on' : 'off');
      });
    }
    
    // Underground toggle
    const underToggle = document.getElementById('underground-toggle');
    if (underToggle) {
      underToggle.addEventListener('click', e => {
        this.undergroundVisible = !this.undergroundVisible;
        this.underground.visible = this.undergroundVisible;
        e.currentTarget.setAttribute('aria-pressed', String(this.undergroundVisible));
        e.currentTarget.textContent = 'Underground: ' + (this.undergroundVisible ? 'on' : 'off');
      });
    }
    
    this.applyTier('high');
  }
  
  setupEventListeners() {
    const canvas = this.renderer.domElement;
    
    canvas.addEventListener('pointermove', e => this.onPointerMove(e));
    canvas.addEventListener('pointerleave', () => this.onPointerLeave());
    canvas.addEventListener('pointerdown', e => this.onPointerDown(e));
    canvas.addEventListener('pointerup', e => this.onPointerUp(e));
    canvas.addEventListener('keydown', e => this.onKeyDown(e));
    
    this.controls.addEventListener('start', () => {
      this.controls.autoRotate = false;
      if (this.mode !== 'orbit') {
        this.mode = 'orbit';
        document.querySelectorAll('#cams button').forEach(b => 
          b.setAttribute('aria-pressed', String(b.dataset.m === 'orbit')));
      }
    });
  }
  
  onPointerMove(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const intersects = this.raycaster.intersectObjects(this.rooms.map(r => r.tile), false);
    
    const hit = intersects[0] ? intersects[0].object.userData.roomRef : null;
    
    if (hit !== this.hovered) {
      this.hovered = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    }
  }
  
  onPointerLeave() {
    this.hovered = null;
    this.renderer.domElement.style.cursor = 'grab';
  }
  
  onPointerDown(e) {
    this.down = { x: e.clientX, y: e.clientY };
  }
  
  onPointerUp(e) {
    if (Math.abs(e.clientX - this.down.x) > 6 || Math.abs(e.clientY - this.down.y) > 6) return;
    
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const intersects = this.raycaster.intersectObjects(this.rooms.map(r => r.tile), false);
    
    if (intersects[0]) {
      const room = intersects[0].object.userData.roomRef;
      if (room) this.select(room);
    }
  }
  
  onKeyDown(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    
    if (e.key === 'u' || e.key === 'U') {
      const underToggle = document.getElementById('underground-toggle');
      if (underToggle) underToggle.click();
    }
    if (e.key === 'f' || e.key === 'F') {
      const flowToggle = document.getElementById('flow-toggle');
      if (flowToggle) flowToggle.click();
    }
    if (e.key === 'Escape') {
      this.select(null);
    }
  }
  
  select(room) {
    if (this.selected) this.selected.helper.visible = false;
    this.selected = room;
    if (room) room.helper.visible = true;
    this.renderDetail();
  }
  
  paintLabel(r) {
    const g = r.cv.getContext('2d');
    const s = r.status;
    g.clearRect(0, 0, 512, 128);
    g.fillStyle = 'rgba(255,255,255,.95)';
    const strokeColors = { ok: '#3d6b4f', warn: '#a2682a', bad: '#8f3b2e', dark: '#b9b6ad' };
    g.strokeStyle = strokeColors[s];
    g.lineWidth = 3;
    if (g.roundRect) {
      g.beginPath(); g.roundRect(8, 8, 496, 112, 14); g.fill(); g.stroke();
    } else {
      g.fillRect(8, 8, 496, 112);
    }
    g.fillStyle = strokeColors[s];
    g.beginPath(); g.arc(48, 64, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1a1a14';
    g.font = '600 40px Sora, sans-serif';
    g.textBaseline = 'middle';
    const typeInfo = ROOM_TYPES[r.type] || {};
    g.fillText(typeInfo.label || r.def.name || 'Room', 76, 54);
    g.fillStyle = strokeColors[s];
    g.font = '400 20px "JetBrains Mono", monospace';
    g.fillText(LIGHT_TEXT[s], 76, 96);
    r.tex.needsUpdate = true;
  }
  
  renderDetail() {
    const detailEl = document.getElementById('detail');
    if (!detailEl) return;
    
    if (!this.selected) {
      detailEl.innerHTML = '<p style="margin:0 0 8px;font:400 20px/1.2 var(--font-display)">Pick a room</p>' +
        '<p style="margin:0;font:400 12px/1.5 var(--font-body);color:var(--ink-muted)">' +
        (this.offline ? 'Daemon offline. Rooms show no live data.' : 
         'Every light reads from the daemon\'s latest health check. Drag to orbit, click a room. U: underground, F: flow') + '</p>';
      return;
    }
    
    const r = this.selected;
    const i = r.info;
    const s = r.status;
    const runs = (this.snapshot && this.snapshot.runs || [])
      .filter(x => (x.plugin_results && JSON.stringify(x.plugin_results).includes(r.def.name)) || x.app_name === r.def.name)
      .slice(0, 4);
    
    const esc = str => String(str || '').replace(/[&<>"']/g, c => {
      if (c === '&') return '&'; if (c === '<') return '<'; if (c === '>') return '>'; if (c === '"') return '"'; if (c === "'") return '\''; return c;
    });
    
    const typeInfo = ROOM_TYPES[r.type] || {};
    const roomLabel = r.def.name || 'Room';
    const typeLabel = typeInfo.label || r.type;
    
    detailEl.innerHTML = '<h2><i class="dot dot--' + (s === 'ok' ? 'ok' : s === 'warn' ? 'warn' : s === 'bad' ? 'bad' : 'dark') + '"></i>' + esc(roomLabel) + '</h2>' +
      '<p class="desk">' + (typeInfo.emoji || '') + ' ' + esc(r.def.desk) + ' · ' + esc(typeLabel) + '</p>' +
      (this.offline ? '<p style="margin:0 0 10px;padding:8px;border-radius:4px;background:rgba(143,59,46,.08);color:var(--danger);font:400 11px/1.5 var(--font-body)">Daemon offline — last known state.</p>' : '') +
      '<dl class="kv">' +
      '<div><dt>Type</dt><dd>' + (typeInfo.emoji || '') + ' ' + esc(typeLabel) + '</dd></div>' +
      '<div><dt>Description</dt><dd>' + (typeInfo.description || '') + '</dd></div>' +
      '<div><dt>Light</dt><dd>' + (i ? esc(String(i.raw || s)) : s === 'dark' ? 'no recent check' : esc(s)) + '</dd></div>' +
      '<div><dt>Endpoint</dt><dd><a href="' + esc((i && i.url) || r.def.url) + '" target="_blank" rel="noopener">' + esc((i && i.url) || r.def.url) + '</a></dd></div>' +
      '<div><dt>Last check</dt><dd class="mono">' + (i && i.at ? esc(new Date(i.at).toLocaleString()) : '—') + '</dd></div>' +
      '<div><dt>Response</dt><dd class="mono">' + (i && i.latency != null ? esc(Math.round(i.latency)) + ' ms' : '—') + '</dd></div>' +
      '<div><dt>Plugin check</dt><dd class="mono">' + (i ? esc(i.check || '—') : '—') + '</dd></div>' +
      '</dl>' +
      '<p class="section">Recent runs touching this room</p>' +
      (runs.length ? runs.map(x => '<div class="run"><span class="mono">#' + esc(x.id) + '</span><span>' + esc(x.status) + (x.outcome ? ' · ' + esc(x.outcome) : '') + '</span></div>').join('') :
        '<p style="margin:0;font:400 12px/1.5 var(--font-body);color:var(--ink-muted)">No runs in the current snapshot.</p>');
  }
  
  applyState(state) {
    this.snapshot = state;
    const h = healthOf(state);
    
    this.rooms.forEach(r => {
      const v = h.get(r.def.name);
      r.info = v || null;
      r.status = v ? v.status : 'dark';
      
      const col = LIGHT_COLOR[r.status];
      r.ledMat.color.set(col);
      r.ledMat.emissive.set(col);
      r.ledMat.emissiveIntensity = r.status === 'dark' ? 0.05 : (r.status === 'ok' ? 2.2 : 3.2);
      r.glowMat.color.set(col);
      r.glowMat.opacity = r.status === 'dark' ? 0 : (r.status === 'ok' ? 0.5 : 0.72);
      r.screenMat.emissive.set(col);
      r.screenMat.emissiveIntensity = 0.3;
      this.paintLabel(r);
    });
    
    this.offline = false;
    this.renderDetail();
    
    const c = document.getElementById('conn');
    const t = document.getElementById('conntxt');
    if (c && t) {
      c.className = 'dot dot--live';
      t.textContent = 'daemon live · ' + new Date(state.ts * 1000).toLocaleTimeString();
    }
  }
  
  goOffline() {
    this.offline = true;
    this.rooms.forEach(r => {
      r.status = 'dark';
      r.info = null;
      r.ledMat.color.set(LIGHT_COLOR.dark);
      r.ledMat.emissive.set('#000');
      r.ledMat.emissiveIntensity = 0;
      r.glowMat.opacity = 0;
      this.paintLabel(r);
    });
    this.renderDetail();
    
    const c = document.getElementById('conn');
    const t = document.getElementById('conntxt');
    if (c && t) {
      c.className = 'dot dot--offline';
      t.textContent = 'daemon offline · retrying';
    }
  }
  
  async poll() {
    try {
      const res = await fetch('/api/collider/state', { credentials: 'same-origin' });
      if (!res.ok) throw new Error(String(res.status));
      this.applyState(await res.json());
    } catch (e) {
      this.goOffline();
    }
  }
  
  applyTier(name) {
    const T = TIERS[name];
    if (!T) return;
    this.curTier = name;
    
    const cssW = Math.max(1, innerWidth);
    const cssH = Math.max(1, innerHeight);
    const dpr = devicePixelRatio || 1;
    let pr = T.pr(cssW, cssH, dpr);
    const lim = Math.min(this.renderer.capabilities.maxTextureSize, 16384) / Math.max(cssW, cssH);
    pr = Math.max(0.5, Math.min(pr, lim));
    
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();
    
    const sh = T.shadow > 0;
    this.renderer.shadowMap.enabled = sh;
    this.keyLight.castShadow = sh;
    if (sh) {
      this.keyLight.shadow.mapSize.set(T.shadow, T.shadow);
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
    }
    
    this.scene.traverse(o => {
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.needsUpdate = true);
      }
    });
    
    document.querySelectorAll('#tiers button').forEach(b => 
      b.setAttribute('aria-pressed', String(b.dataset.q === this.tierKey)));
  }
  
  setMode(m) {
    this.mode = m;
    document.querySelectorAll('#cams button').forEach(b => 
      b.setAttribute('aria-pressed', String(b.dataset.m === m)));
    
    if (m === 'orbit') {
      this.controls.enabled = true;
      this.controls.autoRotate = !this.reduce;
      this.tw = null;
      return;
    }
    
    const r = this.selected ? this.selected.g : null;
    const target = m === 'top' ? new THREE.Vector3(0, 0, 60) : (r ? r.g.position.clone() : new THREE.Vector3(0, 0, 60));
    const pos = m === 'top' ? new THREE.Vector3(0.01, 200, 0.01) : 
      (r ? new THREE.Vector3(r.g.position.x + 34, 38, r.g.position.z + 38) : new THREE.Vector3(104, 90, 120));
    
    this.controls.autoRotate = false;
    this.controls.enabled = false;
    this.tw = { t: 0, dur: this.reduce ? 0.01 : 1.3, 
      fp: this.camera.position.clone(), ft: this.controls.target.clone(), tp: pos, tt: target };
  }
  
  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());
    
    const dt = Math.min(0.05, this.clock.getDelta());
    
    if (this.tw) {
      this.tw.t += dt;
      const k = this.tw.t < this.tw.dur ? (this.tw.t < this.tw.dur * 0.5 ? 
        4 * Math.pow(this.tw.t / this.tw.dur, 3) : 1 - Math.pow(-2 * this.tw.t / this.tw.dur + 2, 3) / 2) : 1;
      this.camera.position.lerpVectors(this.tw.fp, this.tw.tp, k);
      this.controls.target.lerpVectors(this.tw.ft, this.tw.tt, k);
      this.camera.lookAt(this.controls.target);
      if (this.tw.t >= this.tw.dur) {
        this.tw = null;
        this.controls.enabled = true;
      }
    } else {
      this.controls.update();
    }
    
    if (!this.reduce && this.snapshot) {
      const t = performance.now() / 1000;
      
      this.rooms.forEach(r => {
        if (r.status === 'warn' || r.status === 'bad') {
          r.ledMat.emissiveIntensity = (r.status === 'bad' ? 2.7 : 2.1) + 0.6 * (0.5 + 0.5 * Math.sin(t * 3 + r.g.position.x));
        }
      });
      
      // Underground valve pulses
      if (this.underground) {
        this.underground.traverse(child => {
          if (child.userData?.pulse) {
            const pulse = Math.sin(t * 2 + child.userData.phase) * 0.5 + 0.5;
            if (child.material.emissive) {
              child.material.emissiveIntensity = 0.15 + pulse * 0.3;
            }
          }
        });
      }
      
      // Narad bob
      if (this.naradButler) {
        this.naradButler.rotation.y = Math.PI + Math.sin(t * 0.5) * 0.09;
        this.naradButler.position.y = 1.8 + Math.sin(t * 1.6) * 0.035;
      }
      
      // Flow packets
      if (this.flowVisible) {
        this.flows.forEach(f => {
          f.phase = (f.phase + dt * 0.16) % 1;
          f.pkt.position.copy(f.curve.getPoint(f.phase));
        });
      }
    }
    
    this.renderer.render(this.scene, this.camera);
    
    const ro = document.getElementById('ro');
    if (ro) {
      const v = new THREE.Vector2();
      this.renderer.getDrawingBufferSize(v);
      ro.innerHTML = 'render <b>' + v.x + ' × ' + v.y + '</b> · tier <b>' + TIERS[this.curTier].label + '</b>' + 
        (this.tierKey === 'auto' ? ' (auto)' : '');
    }
  }
  
  onResize() {
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    
    this.applyTier(this.curTier);
  }
  
  // Public API
  setFloor(floorKey) { /* no-op for single floor */ }
  getActiveFloor() { return null; }
  onFloorSelect(callback) { this.onFloorSelect = callback; }
  onReadoutUpdate(callback) { this.onReadoutUpdate = callback; }
  
  dispose() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    
    this.renderer.dispose();
    this.scene.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}

export default ThreeTower;