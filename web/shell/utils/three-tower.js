/**
 * AcharyLab Floor — Realistic 3D Office Floor
 * Single roofless floor with rooms, shared services alcove, Narad butler
 * Based on proven "office floor" design from narad/41b58aef-cf9d-office-floor branch
 * Three.js + vanilla ES modules via importmap
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* ---------- color helpers ---------- */
function C(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
function std(o) { return new THREE.MeshStandardMaterial(o); }

/* ---------- data model ---------- */
const FLOOR_ROOMS = [
  // Row 1: Data Society services
  { name: 'pg', label: 'PostgreSQL 16', desk: 'Primary Database', url: 'https://oradb.vayalabs.in/' },
  { name: 'replica', label: 'PG Replica', desk: 'Hot Standby', url: 'https://oradb.vayalabs.in/' },
  { name: 'pgpool', label: 'PgBouncer', desk: 'Connection Pool', url: 'https://oradb.vayalabs.in/' },
  { name: 'redis', label: 'Redis Cluster', desk: 'Cache Layer', url: 'https://oradb.vayalabs.in/' },
  { name: 'postgrest', label: 'PostgREST', desk: 'Auto REST API', url: 'https://oradb.vayalabs.in/' },
  // Row 2: Data Society + Auth
  { name: 'auth', label: 'Better-Auth', desk: 'OIDC + Passkeys', url: 'https://oradb.vayalabs.in/' },
  { name: 'mail', label: 'Mail Relay', desk: 'Postfix + DKIM', url: 'https://oradb.vayalabs.in/' },
  { name: 'sampada', label: 'Sampada API', desk: 'Inventory System', url: 'https://sampada.vayalabs.in/' },
  { name: 'bepara', label: 'Bepara API', desk: 'Payments API', url: 'https://bepara.vayalabs.in/' },
  { name: 'sadhan', label: 'Sadhan Server', desk: 'Workflows', url: 'https://sadhan.vayalabs.in/' },
  // Row 3: AI Society
  { name: 'mcp', label: 'MCP Hub', desk: 'Model Context', url: 'https://oradev.vayalabs.in/' },
  { name: 'ttyd', label: 'ttyd Terminal', desk: 'Web SSH', url: 'https://oradev.vayalabs.in/' },
  { name: 'pihole', label: 'Pi-hole', desk: 'DNS Ad Block', url: 'https://oradev.vayalabs.in/' },
  { name: 'unbound', label: 'Unbound DNS', desk: 'Recursive DNS', url: 'https://oradev.vayalabs.in/' },
  { name: 'tailscale', label: 'Tailscale', desk: 'Mesh VPN', url: 'https://oradev.vayalabs.in/' },
  // Row 4: AI Society + Security
  { name: 'fail2ban', label: 'fail2ban', desk: 'IDPS', url: 'https://oradev.vayalabs.in/' },
  { name: 'stepca', label: 'step-ca', desk: 'PKI + ACME', url: 'https://oradev.vayalabs.in/' },
  { name: 'coturn', label: 'coturn', desk: 'STUN/TURN', url: 'https://oradev.vayalabs.in/' },
  { name: 'ollama', label: 'Ollama', desk: 'Local LLM', url: 'https://oradev.vayalabs.in/' },
  { name: 'vllm', label: 'vLLM', desk: 'OpenAI API', url: 'https://oradev.vayalabs.in/' },
  // Row 5: Edge Society
  { name: 'chitra', label: 'Chitragupta', desk: 'GST Ledger', url: 'https://chitragupta.vayalabs.in/' },
  { name: 'bepara', label: 'Bepara', desk: 'Billing', url: 'https://bepara.vayalabs.in/' },
  { name: 'udhyam', label: 'Udhyam', desk: 'MSME Platform', url: 'https://udhyam.vayalabs.in/' },
  { name: 'sampada', label: 'Sampada', desk: 'Inventory', url: 'https://sampada.vayalabs.in/' },
  { name: 'sadhan', label: 'Sadhan', desk: 'Workflows', url: 'https://sadhan.vayalabs.in/' },
  // Row 6: Edge Society
  { name: 'vishwa', label: 'Vishwakarma', desk: 'Projects', url: 'https://vishwakarma.vayalabs.in/' },
  { name: 'darpan', label: 'Darpan', desk: 'DPDP Console', url: 'https://darpan.vayalabs.in/' },
  { name: 'prayog', label: 'Prayog', desk: 'Experiments', url: 'https://prayog.vayalabs.in/' },
  { name: 'portfolio', label: 'Portfolio', desk: 'Showcase', url: 'https://portfolio.vayalabs.in/' },
  { name: 'narad', label: 'Narad Shell', desk: 'Ops Interface', url: 'https://narad.vayalabs.in/' },
];

const SHARED_SERVICES = [
  { name: 'AUTH / DATA', color: 0x3d6b4f, desc: 'Better-Auth + PostgREST' },
  { name: 'POSTGRES', color: 0x3d6b4f, desc: 'Primary Database' },
  { name: 'REDIS', color: 0xdc2626, desc: 'Cache Cluster' },
  { name: 'TUNNEL', color: 0xf97316, desc: 'Tailscale + coturn' },
  { name: 'MONITOR', color: 0xeab308, desc: 'Gatus Health' },
];

const EXTERNAL_DEPS = [
  { name: 'GITHUB', color: 0x181717, desc: 'Source + CI' },
  { name: 'NOTION', color: 0x000000, desc: 'Wiki + Tasks' },
  { name: 'CLOUDFLARE', color: 0xf38020, desc: 'DNS + Pages' },
  { name: 'DOCKER HUB', color: 0x2496ed, desc: 'Container Registry' },
  { name: 'PYPI', color: 0x3775a9, desc: 'Python Packages' },
  { name: 'NPM', color: 0xcb3837, desc: 'Node Packages' },
];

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
function carpetTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#7f8691';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 110 + Math.random() * 70 | 0;
    g.fillStyle = 'rgba(' + v + ',' + (v + 4) + ',' + (v + 12) + ',' + (.05 + Math.random() * .12) + ')';
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(24, 18);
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

function paintLabel(r) {
  const g = r.cv.getContext('2d');
  const s = r.status;
  g.clearRect(0, 0, 512, 128);
  g.fillStyle = 'rgba(255,255,255,.95)';
  g.strokeStyle = r.status === 'ok' ? '#3d6b4f' : r.status === 'warn' ? '#a2682a' : r.status === 'bad' ? '#8f3b2e' : '#b9b6ad';
  g.lineWidth = 3;
  if (g.roundRect) {
    g.beginPath();
    g.roundRect(8, 8, 496, 112, 14);
    g.fill();
    g.stroke();
  } else {
    g.fillRect(8, 8, 496, 112);
  }
  g.fillStyle = r.status === 'ok' ? '#3d6b4f' : r.status === 'warn' ? '#a2682a' : r.status === 'bad' ? '#8f3b2e' : '#b9b6ad';
  g.beginPath();
  g.arc(48, 64, 14, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1a1a14';
  g.font = '600 40px Sora, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(r.def.label, 76, 54);
  g.fillStyle = r.status === 'ok' ? '#3d6b4f' : r.status === 'warn' ? '#a2682a' : r.status === 'bad' ? '#8f3b2e' : '#b9b6ad';
  g.font = '400 20px "JetBrains Mono", monospace';
  g.fillText(LIGHT_TEXT[s], 76, 96);
  r.tex.needsUpdate = true;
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
    this.serviceNodes = [];
    this.roomsByName = new Map();
    
    this.selected = null;
    this.hovered = null;
    this.snapshot = null;
    this.offline = false;
    
    this.flowGroup = null;
    this.flows = [];
    this.flowVisible = false;
    this.gridVisible = false;
    
    this.tierKey = 'auto';
    this.curTier = 'high';
    this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    this.naradButler = null;
    this.naradPos = new THREE.Vector3(0, 2.0, 28.5);
    
    this.clock = new THREE.Clock();
    this.animationId = null;
    this.tw = null;
    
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
    this.createNaradButler();
    this.createFlowLines();
    this.setupUI();
    this.setupEventListeners();
    this.animate();
    
    window.addEventListener('resize', () => this.onResize());
    
    // Initial poll
    await this.poll();
    setInterval(() => this.poll(), 15000);
    
    // SSE for real-time updates
    try {
      const es = new EventSource('/api/stream', { withCredentials: true });
      es.addEventListener('state', () => this.poll());
    } catch (e) {
      // SSE not available, polling only
    }
  }
  
  createRenderer() {
    const canvas = document.createElement('canvas');
    canvas.id = 'gl';
    canvas.style.cssText = 'width:100%;height:100%;display:block;position:absolute;top:0;left:0;touch-action:none;';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Interactive 3D office floor. Drag to orbit, scroll to zoom, click a room to inspect.');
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
    this.renderer.toneMappingExposure = 1.1;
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
    this.scene.fog = new THREE.Fog(C('#e8e6df'), 210, 380);
  }
  
  createCamera() {
    this.camera = new THREE.PerspectiveCamera(38, this.width / this.height, 0.5, 700);
    this.camera.position.set(104, 90, 120);
  }
  
  createControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 30;
    this.controls.maxDistance = 360;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.target.set(0, 2, 0);
    this.controls.autoRotate = !this.reduce;
    this.controls.autoRotateSpeed = 0.25;
  }
  
  createLighting() {
    this.scene.add(new THREE.HemisphereLight(C('#ffffff'), C('#b8b3a6'), 0.55));
    
    const key = new THREE.DirectionalLight(C('#fffaf0'), 1.25);
    key.position.set(-70, 110, 60);
    key.castShadow = true;
    key.shadow.camera.left = -95;
    key.shadow.camera.right = 95;
    key.shadow.camera.top = 95;
    key.shadow.camera.bottom = -95;
    key.shadow.camera.near = 10;
    key.shadow.camera.far = 320;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.04;
    this.scene.add(key);
    this.keyLight = key;
    
    const fill = new THREE.DirectionalLight(C('#dce8ff'), 0.3);
    fill.position.set(80, 50, -50);
    this.scene.add(fill);
  }
  
  buildFloor() {
    // Materials
    const mCarpet = std({ color: C('#ffffff'), map: carpetTexture(), roughness: 1, metalness: 0 });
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
    const gnd = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), std({ color: C('#dddcd6'), roughness: 1 }));
    gnd.position.y = -0.6;
    gnd.receiveShadow = true;
    this.scene.add(gnd);
    
    box(124, 1, 96, std({ color: C('#c9c3b5'), roughness: 0.95 }), 0, -0.1, 0, false);
    
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(120, 92).rotateX(-Math.PI / 2), 
      std({ color: C('#ffffff'), map: carpetTexture(), roughness: 1, metalness: 0 }));
    carpet.position.y = 0.41;
    carpet.receiveShadow = true;
    this.scene.add(carpet);
    
    // Walls
    [[0, -47.5, 124, 1], [0, 47.5, 124, 1]].forEach(p => 
      box(p[2], 3.4, p[3], std({ color: C('#eeeae0'), roughness: 0.85 }), p[0], 1.7, p[1]));
    [[-61.5, 0], [61.5, 0]].forEach(p => 
      box(1, 3.4, 96, std({ color: C('#d5cfc2'), roughness: 0.9 }), p[0], 1.7, p[1]));
    [[-60, -45], [60, -45], [-60, 45], [60, 45]].forEach(p => 
      box(1.8, 5.2, 1.8, std({ color: C('#eeeae0'), roughness: 0.85 }), p[0], 2.6, p[1]));
    
    // Corridor and grid (for flow toggle)
    this.corridor = box(110, 0.18, 12, std({ color: C('#c8c2b5'), roughness: 1 }), 0, 0.52, -6, false);
    for (let x = -50; x <= 50; x += 7) {
      box(0.35, 0.12, 11, std({ color: C('#a89f90') }), x, 0.63, -6, false);
    }
    
    this.grid = new THREE.GridHelper(120, 40, C('#9aa3ab'), C('#b8bec4'));
    this.grid.position.y = 0.68;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.22;
    this.grid.visible = false;
    this.scene.add(this.grid);
    
    // Rows of rooms
    const rows = [
      { z: -26, list: FLOOR_ROOMS.slice(0, 5) },
      { z: 6, list: FLOOR_ROOMS.slice(5, 10) },
      { z: 38, list: FLOOR_ROOMS.slice(10, 15) },
      { z: 70, list: FLOOR_ROOMS.slice(15, 20) },
      { z: 102, list: FLOOR_ROOMS.slice(20, 25) },
      { z: 134, list: FLOOR_ROOMS.slice(25) },
    ];
    
    const roomW = 19, roomD = 22, gap = 1.6;
    
    function ledMat() {
      return new THREE.MeshStandardMaterial({
        color: C('#b9b6ad'),
        emissive: C('#000'),
        emissiveIntensity: 0,
        roughness: 0.3,
        metalness: 0.1,
      });
    }
    
    rows.forEach(row => {
      const w = row.list.length * roomW + (row.list.length - 1) * gap;
      const beam = box(w + 2, 0.45, 1, std({ color: C('#7d8892'), roughness: 0.6, metalness: 0.3 }), 0, 7.4, row.z, false);
      
      row.list.forEach((def, i) => {
        const x = -w / 2 + roomW / 2 + i * (roomW + gap);
        const g = new THREE.Group();
        g.position.set(x, 0, row.z);
        this.scene.add(g);
        
        const tile = inBox(g, roomW - 0.5, 0.25, roomD - 0.5, 
          std({ color: C('#d9d4c8'), roughness: 1 }), 0, 0.48, 0);
        tile.userData.roomRef = null; // will set after room object created
        
        const frontZ = row.z < 0 ? roomD / 2 : -roomD / 2;
        
        // Taller partitions
        inBox(g, roomW, 4.2, 0.6, std({ color: C('#b8c0c7'), roughness: 0.82 }), 0, 2.6, -frontZ);
        [-1, 1].forEach(s => inBox(g, 0.6, 3.4, roomD, std({ color: C('#b8c0c7'), roughness: 0.82 }), s * roomW / 2, 2.2, 0));
        inBox(g, roomW, 1.3, 0.6, std({ color: C('#b8c0c7'), roughness: 0.82 }), 0, 1.1, frontZ);
        inBox(g, roomW + 0.2, 0.28, 0.85, std({ color: C('#7d8892'), roughness: 0.6, metalness: 0.3 }), 0, 4.75, -frontZ);
        
        // Desk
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
        
        // Mug
        inBox(g, 4.4, 0.14, 1.25, std({ color: C('#4a4f56'), roughness: 0.8 }), 0, 2.44, 1.35);
        const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.32, 0.55, 14), std({ color: C('#a9603f'), roughness: 0.8 }));
        mug.position.set(2.9, 2.62, 0.9);
        g.add(mug);
        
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
        const lamp = new THREE.PointLight(C('#fff0d6'), 0.55, 24, 2);
        lamp.position.set(0, 5.7, 0);
        g.add(lamp);
        
        // Status LED
        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 0.5, 18), std({ color: C('#7d8892'), roughness: 0.6, metalness: 0.3 }));
        ped.position.set(-roomW / 2 + 2.6, 0.72, roomD / 2 - 2.6);
        g.add(ped);
        const lm = ledMat();
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.7, 18, 14), lm);
        led.position.set(-roomW / 2 + 2.6, 1.5, roomD / 2 - 2.6);
        g.add(led);
        
        const gm = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color('#b9b6ad'), transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
        const glow = new THREE.Sprite(gm);
        glow.scale.set(4, 4, 1);
        glow.position.copy(led.position);
        glow.renderOrder = 9;
        g.add(glow);
        
        // Nameplate
        inBox(g, 4, 0.7, 0.18, std({ color: C('#eeeae0'), roughness: 0.85 }), 0, 2.1, -frontZ + 0.42);
        
        // Label sprite
        const cv = document.createElement('canvas');
        cv.width = 512;
        cv.height = 128;
        const tex = new THREE.CanvasTexture(cv);
        tex.encoding = THREE.sRGBEncoding;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
        sp.scale.set(11.5, 2.9, 1);
        sp.position.set(0, 8.2, 0);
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
          screenMat: sm,
          tex,
          cv,
          sp,
          helper,
          status: 'dark',
          info: null,
          front: row.z + (row.z < 0 ? roomD / 2 : -roomD / 2),
        };
        
        this.rooms.push(r);
        this.roomsByName.set(def.name, r);
        tile.userData.roomRef = r;
        paintLabel(r);
      });
    });
    
    // Shared services alcove
    SHARED_SERVICES.forEach((svc, i) => {
      const x = -40 + i * 20;
      inBox(this.scene, 6, 0.8, 5, std({ color: C('#8a6247'), roughness: 0.62, metalness: 0.05 }), x, 1.0, 38);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.35, 20), 
        std({ color: C(svc.color), emissive: C(svc.color), emissiveIntensity: 0.45, roughness: 0.5 }));
      top.position.set(x, 1.6, 38);
      this.scene.add(top);
      
      const cv = document.createElement('canvas');
      cv.width = 384;
      cv.height = 96;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = 'rgba(255,255,255,.94)';
      ctx.fillRect(4, 4, 376, 88);
      ctx.strokeStyle = '#3d6b4f';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, 376, 88);
      ctx.fillStyle = '#1a1a14';
      ctx.font = '500 34px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(svc.name, 192, 50);
      const tex = new THREE.CanvasTexture(cv);
      tex.encoding = THREE.sRGBEncoding;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      sp.scale.set(9, 2.25, 1);
      sp.position.set(x, 3.6, 38);
      sp.renderOrder = 10;
      this.scene.add(sp);
      
      this.serviceNodes.push({ x, pos: new THREE.Vector3(x, 1.2, 35.5) });
    });
    
    // Reception desk + Narad
    inBox(this.scene, 8, 1.2, 3, std({ color: C('#8a6247'), roughness: 0.62, metalness: 0.05 }), 0, 1.1, 29);
    inBox(this.scene, 8.3, 0.22, 3.3, std({ color: C('#6a4833'), roughness: 0.7 }), 0, 1.78, 29);
    const np = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), new THREE.MeshBasicMaterial({ color: C('#2b3442'), transparent: true, opacity: 0.9 }));
    np.position.set(0, 1.2, 27.45);
    this.scene.add(np);
    
    this.naradButler = new THREE.Group();
    this.naradButler.position.set(0, 1.8, 27.8);
    this.naradButler.rotation.y = Math.PI;
    this.scene.add(this.naradButler);
    
    this.createButler();
    
    // Flow lines group
    this.flowGroup = new THREE.Group();
    this.flowGroup.visible = false;
    this.scene.add(this.flowGroup);
  }
  
  createButler() {
    const jacket = std({ color: C('#2b3442'), roughness: 0.9 });
    const skin = std({ color: C('#d6b096'), roughness: 0.9 });
    const trim = std({ color: C('#c17f59'), roughness: 0.7 });
    
    inBox(this.naradButler, 2.4, 3, 1.2, jacket, 0, 1.7, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.82, 20, 16), skin);
    head.position.set(0, 3.8, 0);
    head.castShadow = true;
    this.naradButler.add(head);
    
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.45), 
      std({ color: C('#2a2724'), roughness: 1 }));
    hair.position.set(0, 3.95, 0);
    this.naradButler.add(hair);
    
    inBox(this.naradButler, 0.95, 0.3, 0.2, trim, 0, 2.95, 0.62);
    inBox(this.naradButler, 0.12, 0.5, 0.18, trim, 0, 2.92, 0.72);
    inBox(this.naradButler, 0.55, 2.1, 0.55, jacket, -1.45, 1.8, 0);
    inBox(this.naradButler, 0.55, 2.1, 0.55, jacket, 1.45, 1.8, 0);
    inBox(this.naradButler, 0.55, 1.7, 0.6, jacket, -0.6, 0.35, 0);
    inBox(this.naradButler, 0.55, 1.7, 0.6, jacket, 0.6, 0.35, 0);
    
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.9, 0.12, 18), 
      std({ color: C('#b9a06f'), metalness: 0.6, roughness: 0.4 }));
    tray.position.set(1.7, 1.05, 0.5);
    this.naradButler.add(tray);
  }
  
  createFlowLines() {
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
    
    this.rooms.forEach(r => {
      addFlow.call(this, 
        new THREE.Vector3(r.g.position.x, 1.1, r.front), 
        this.naradPos, 
        '#c17f59'
      );
    });
    
    this.serviceNodes.forEach(s => {
      addFlow.call(this, this.naradPos, s.pos, '#3d6b4f');
    });
  }
  
  createNaradButler() {
    // Already created in buildFloor
  }
  
  setupUI() {
    // Quality tier buttons
    const tiersContainer = document.getElementById('tiers');
    if (tiersContainer) {
      tiersContainer.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;
        this.tierKey = btn.dataset.q;
        this.applyTier(this.tierKey === 'auto' ? 'high' : this.tierKey);
      });
    }
    
    // Camera modes
    const camsContainer = document.getElementById('cams');
    if (camsContainer) {
      camsContainer.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (btn) this.setMode(btn.dataset.m);
      });
    }
    
    // Flow toggle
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
    
    // Apply initial tier
    this.applyTier('high');
  }
  
  setupEventListeners() {
    const canvas = this.renderer.domElement;
    
    canvas.addEventListener('pointermove', e => this.onPointerMove(e));
    canvas.addEventListener('pointerleave', () => this.onPointerLeave());
    canvas.addEventListener('pointerdown', e => this.onPointerDown(e));
    canvas.addEventListener('pointerup', e => this.onPointerUp(e));
    
    // Controls events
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
  
  select(room) {
    if (this.selected) this.selected.helper.visible = false;
    this.selected = room;
    if (room) room.helper.visible = true;
    this.renderDetail();
  }
  
  renderDetail() {
    const detailEl = document.getElementById('detail');
    if (!detailEl) return;
    
    if (!this.selected) {
      detailEl.innerHTML = '<p style="margin:0 0 8px;font:400 20px/1.2 var(--font-display)">Pick a room</p>' +
        '<p style="margin:0;font:400 12px/1.5 var(--font-body);color:var(--ink-muted)">' +
        (this.offline ? 'Daemon offline. Rooms show no live data.' : 
         'Every light reads from the daemon\'s latest health check. Drag to orbit, then click a room.') + '</p>';
      return;
    }
    
    const r = this.selected;
    const i = r.info;
    const s = r.status;
    const runs = (this.snapshot && this.snapshot.runs || [])
      .filter(x => (x.plugin_results && JSON.stringify(x.plugin_results).includes(r.def.name)) || x.app_name === r.def.name)
      .slice(0, 4);
    
    const esc = str => String(str || '').replace(/[&<>"']/g, c => {
  if (c === '&') return '&';
  if (c === '<') return '<';
  if (c === '>') return '>';
  if (c === '"') return '"';
  if (c === "'") return '\'';
  return c;
});
    
    detailEl.innerHTML = '<h2><i class="dot dot--' + (s === 'ok' ? 'ok' : s === 'warn' ? 'warn' : s === 'bad' ? 'bad' : 'dark') + '"></i>' + esc(r.def.label) + '</h2>' +
      '<p class="desk">' + esc(r.def.desk) + '</p>' +
      (this.offline ? '<p style="margin:0 0 10px;padding:8px;border-radius:4px;background:rgba(143,59,46,.08);color:var(--danger);font:400 11px/1.5 var(--font-body)">Daemon offline — last known state.</p>' : '') +
      '<dl class="kv">' +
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
      paintLabel(r);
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
      paintLabel(r);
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
  
  /* ---------- quality tiers ---------- */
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
  
  /* ---------- camera modes ---------- */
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
    const target = m === 'top' ? new THREE.Vector3(0, 0, 0) : (r ? r.g.position.clone() : new THREE.Vector3(0, 0, 0));
    const pos = m === 'top' ? new THREE.Vector3(0.01, 190, 0.01) : 
      (r ? new THREE.Vector3(r.g.position.x + 34, 38, r.g.position.z + 38) : new THREE.Vector3(104, 90, 120));
    
    this.controls.autoRotate = false;
    this.controls.enabled = false;
    this.tw = { t: 0, dur: this.reduce ? 0.01 : 1.3, 
      fp: this.camera.position.clone(), ft: this.controls.target.clone(), tp: pos, tt: target };
  }
  
  /* ---------- animation ---------- */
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
      
      // LED breathing for warn/bad
      this.rooms.forEach(r => {
        if (r.status === 'warn' || r.status === 'bad') {
          r.ledMat.emissiveIntensity = (r.status === 'bad' ? 2.7 : 2.1) + 0.6 * (0.5 + 0.5 * Math.sin(t * 3 + r.g.position.x));
        }
      });
      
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
    
    // Stats readout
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