/**
 * AcharyLab Campus — Premium Miniature Architectural Model
 * Single Three.js scene: floors + underground + pipeline (Collider stations)
 * Butler design system: warm light, cream/wood/grey-blue, terracotta accent
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ───────────────────────── Color & Material System ───────────────────────── */

const C = (hex, a = 1) => new THREE.Color(hex).convertSRGBToLinear().multiplyScalar(a);
const LIN = (hex) => new THREE.Color(hex).convertSRGBToLinear();

/* Butler palette (warm light theme) */
const PALETTE = {
  // Surfaces
  paper: 0xffffff,
  cream: 0xfaf8f4,
  creamWarm: 0xf5f0e8,
  ink: 0x1a1a14,
  inkMuted: 0x5a534d,
  inkSoft: 0x8b8278,
  // Wood
  woodLight: 0xd4b896,
  woodMid: 0xc19a6b,
  woodDark: 0x8b6d45,
  woodVeryDark: 0x5d432a,
  // Partition grey-blue
  partition: 0xb8c0c7,
  partitionDark: 0x9aa3ab,
  partitionTrim: 0x7d8892,
  // Metal
  steel: 0x4e545c,
  steelLight: 0x7d8892,
  steelDark: 0x2d333b,
  brass: 0xb9a06f,
  brassDark: 0x9d8458,
  // Status
  green: 0x3d6b4f,
  greenLight: 0x6b8f5e,
  greenPale: 0x8ba975,
  terracotta: 0xc17f59,
  terracottaLight: 0xd49a7a,
  amber: 0xa2682a,
  danger: 0x8f3b2e,
  // Glass
  glassClear: 0xf0f4f8,
  glassTint: 0xe8edf2,
  // Floor
  concrete: 0xdddcd6,
  concreteDark: 0xc9c3b5,
  raisedFloor: 0xd9d4c8,
  carpet: 0x7f8691,
};

/* Material factory with consistent PBR settings */
const M = {
  // Walls - matte plaster with subtle texture
  wall: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.creamWarm),
    roughness: 0.92,
    metalness: 0.0,
  }),

  wallPartition: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.partition),
    roughness: 0.82,
    metalness: 0.03,
  }),

  wallTrim: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.partitionTrim),
    roughness: 0.55,
    metalness: 0.25,
  }),

  // Floor - polished concrete / raised floor
  floorSlab: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.concrete),
    roughness: 0.85,
    metalness: 0.02,
  }),

  raisedFloorTile: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.raisedFloor),
    roughness: 0.95,
    metalness: 0.0,
  }),

  carpet: (color = PALETTE.carpet) => new THREE.MeshStandardMaterial({
    color: LIN(color),
    roughness: 0.98,
    metalness: 0.0,
  }),

  // Wood - warm, slightly glossy
  wood: (shade = 'mid') => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE[`wood${shade.charAt(0).toUpperCase() + shade.slice(1)}`]),
    roughness: 0.62,
    metalness: 0.05,
  }),

  woodEdge: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.woodVeryDark),
    roughness: 0.7,
    metalness: 0.03,
  }),

  // Metal - brushed steel / brass
  steel: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.steel),
    roughness: 0.45,
    metalness: 0.65,
  }),

  steelLight: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.steelLight),
    roughness: 0.5,
    metalness: 0.55,
  }),

  brass: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.brass),
    roughness: 0.35,
    metalness: 0.75,
  }),

  // Glass - clear with subtle tint
  glass: () => new THREE.MeshPhysicalMaterial({
    color: LIN(PALETTE.glassClear),
    transmission: 0.92,
    thickness: 0.6,
    roughness: 0.02,
    metalness: 0.0,
    ior: 1.5,
    clearcoat: 0.3,
    clearcoatRoughness: 0.1,
    side: THREE.DoubleSide,
  }),

  glassTint: () => new THREE.MeshPhysicalMaterial({
    color: LIN(PALETTE.glassTint),
    transmission: 0.85,
    thickness: 0.8,
    roughness: 0.03,
    metalness: 0.0,
    ior: 1.5,
  }),

  // Screen - emissive green
  screen: () => new THREE.MeshStandardMaterial({
    color: LIN(0x1a1f26),
    emissive: LIN(PALETTE.green),
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.1,
  }),

  screenOff: () => new THREE.MeshStandardMaterial({
    color: LIN(0x1a1f26),
    roughness: 0.25,
    metalness: 0.1,
  }),

  // LED indicator
  ledBase: () => new THREE.MeshStandardMaterial({
    color: LIN(0xb9b6ad),
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    roughness: 0.3,
    metalness: 0.1,
  }),

  // Glow sprite
  glow: () => new THREE.SpriteMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
  }),

  // Underground utilities
  pipe: (color) => new THREE.MeshStandardMaterial({
    color: LIN(color),
    roughness: 0.22,
    metalness: 0.78,
  }),

  pipeGlow: (color) => new THREE.MeshStandardMaterial({
    color: LIN(color),
    emissive: LIN(color),
    emissiveIntensity: 0.4,
    roughness: 0.15,
    metalness: 0.85,
  }),

  cableTray: () => new THREE.MeshStandardMaterial({
    color: LIN(0x2a2a2a),
    roughness: 0.75,
    metalness: 0.45,
  }),

  cable: (color) => new THREE.MeshStandardMaterial({
    color: LIN(color),
    roughness: 0.45,
    metalness: 0.3,
  }),

  // Narad butler
  jacket: () => new THREE.MeshStandardMaterial({
    color: LIN(0x2b3442),
    roughness: 0.9,
    metalness: 0.0,
  }),

  skin: () => new THREE.MeshStandardMaterial({
    color: LIN(0xd6b096),
    roughness: 0.85,
    metalness: 0.0,
  }),

  hair: () => new THREE.MeshStandardMaterial({
    color: LIN(0x2a2724),
    roughness: 0.95,
    metalness: 0.0,
  }),

  tray: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.brass),
    roughness: 0.35,
    metalness: 0.75,
  }),

  // Pipeline (Collider stations)
  pipelineTube: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.partition),
    roughness: 0.65,
    metalness: 0.2,
  }),

  pipelineTubeInner: () => new THREE.MeshStandardMaterial({
    color: LIN(0x1a1a1a),
    roughness: 0.2,
    metalness: 0.8,
  }),

  stationBody: () => new THREE.MeshStandardMaterial({
    color: LIN(PALETTE.steelLight),
    roughness: 0.4,
    metalness: 0.6,
  }),

  stationLight: (color) => new THREE.MeshStandardMaterial({
    color: LIN(color),
    emissive: LIN(color),
    emissiveIntensity: 2.5,
    roughness: 0.1,
    metalness: 0.9,
  }),

  // Particle
  particle: (color) => new THREE.MeshBasicMaterial({
    color: LIN(color),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  }),
};

/* ───────────────────────── Geometry Helpers ───────────────────────── */

const box = (w, h, d, mat, x, y, z, cast = true, recv = true) => {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = recv;
  return m;
};

const cyl = (r, h, segs, mat, x, y, z, cast = true, recv = true) => {
  const g = new THREE.CylinderGeometry(r, r, h, segs);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = recv;
  return m;
};

const roundedBox = (w, h, d, radius, mat, x, y, z) => {
  const g = new THREE.BoxGeometry(w, h, d);
  // Note: Three.js r165+ has RoundedBoxGeometry
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

const plane = (w, h, mat, x, y, z, rotX = -Math.PI / 2) => {
  const g = new THREE.PlaneGeometry(w, h);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.rotation.x = rotX;
  m.receiveShadow = true;
  return m;
};

/* ───────────────────────── Label System (Single Source of Truth) ───────────────────────── */

class LabelManager {
  constructor(scene, camera, renderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.labels = new Map(); // roomId -> { sprite, canvas, ctx, text, type, distance }
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.hovered = null;
    this.maxDistance = 180; // labels fade beyond this
    this.minDistance = 8;   // labels hide when too close
  }

  createRoomLabel(room) {
    const { def, typeInfo, g, front } = room;
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');

    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });

    const sprite = new THREE.Sprite(material);
    sprite.scale.set(8.5, 2.1, 1);
    sprite.position.set(0, 7.2, 0);
    sprite.renderOrder = 10;
    sprite.visible = false;
    g.add(sprite);

    this.labels.set(def.id, {
      sprite,
      canvas,
      ctx,
      texture,
      def,
      typeInfo,
      front,
      visible: false,
      alpha: 0,
      targetAlpha: 0,
    });

    this._drawLabel(def.id);
    return sprite;
  }

  _drawLabel(id) {
    const L = this.labels.get(id);
    if (!L) return;

    const { ctx, canvas, def, typeInfo, front } = L;
    const status = L.def?.status || 'dark';
    const strokeColors = {
      ok: PALETTE.green,
      warn: PALETTE.amber,
      bad: PALETTE.danger,
      dark: 0xb9b6ad,
    };
    const c = strokeColors[status];

    ctx.clearRect(0, 0, 384, 96);

    // Background - rounded rect with subtle gradient
    const grad = ctx.createLinearGradient(0, 0, 0, 96);
    grad.addColorStop(0, 'rgba(255,255,255,0.98)');
    grad.addColorStop(1, 'rgba(250,248,244,0.95)');
    ctx.fillStyle = grad;

    const r = 12;
    ctx.beginPath();
    ctx.roundRect(4, 4, 376, 88, r);
    ctx.fill();

    // Status stripe on left
    ctx.fillStyle = `#${c.toString(16).padStart(6, '0')}`;
    ctx.beginPath();
    ctx.roundRect(4, 4, 6, 88, { tl: r, bl: r, tr: 0, br: 0 });
    ctx.fill();

    // Status dot
    ctx.beginPath();
    ctx.arc(30, 48, 10, 0, Math.PI * 2);
    ctx.fill();

    // Type label (COMPUTE, STORAGE, etc.)
    ctx.fillStyle = '#1a1a14';
    ctx.font = '600 28px "Sora", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(typeInfo.label || def.name, 56, 38);

    // Status text
    const statusText = {
      ok: 'OPERATIONAL',
      warn: 'DEGRADED',
      bad: 'OUTAGE',
      dark: 'NO DATA',
    }[status];
    ctx.fillStyle = `#${c.toString(16).padStart(6, '0')}`;
    ctx.font = '400 16px "JetBrains Mono", monospace';
    ctx.fillText(statusText, 56, 70);

    L.texture.needsUpdate = true;
  }

  updateLabel(id, status) {
    const L = this.labels.get(id);
    if (L) {
      L.def.status = status;
      this._drawLabel(id);
    }
  }

  update(delta) {
    // Smooth fade in/out based on distance and hover
    this.labels.forEach((L, id) => {
      const dist = L.sprite.getWorldPosition(new THREE.Vector3()).distanceTo(this.camera.position);
      const isHovered = this.hovered === id;

      if (dist < this.minDistance || dist > this.maxDistance) {
        L.targetAlpha = 0;
      } else if (isHovered) {
        L.targetAlpha = 1;
      } else {
        // Fade based on distance
        const t = 1 - (dist - this.minDistance) / (this.maxDistance - this.minDistance);
        L.targetAlpha = Math.max(0, Math.min(1, t * 0.85)); // max 85% when not hovered
      }

      L.alpha += (L.targetAlpha - L.alpha) * Math.min(1, delta * 8);
      L.sprite.material.opacity = L.alpha;
      L.sprite.visible = L.alpha > 0.02;
    });
  }

  setHovered(id) {
    this.hovered = id;
  }

  clearHover() {
    this.hovered = null;
  }

  raycast(pointer, camera) {
    this.mouse.copy(pointer);
    this.raycaster.setFromCamera(this.mouse, camera);

    const sprites = Array.from(this.labels.values()).map(L => L.sprite);
    const hits = this.raycaster.intersectObjects(sprites, false);

    if (hits.length > 0) {
      const hitSprite = hits[0].object;
      for (const [id, L] of this.labels) {
        if (L.sprite === hitSprite) return id;
      }
    }
    return null;
  }

  dispose() {
    this.stream?.close();
    this.stream = null;
    clearTimeout(this.streamRetry);
    this.labels.forEach(L => {
      L.sprite.removeFromParent();
      L.texture.dispose();
      L.canvas = null;
    });
    this.labels.clear();
  }
}

/* ───────────────────────── Floor Data ───────────────────────── */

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

const FLOOR_PLAN = {
  gridSize: 20,
  wallThickness: 0.8,
  corridorWidth: 12,
  rows: [
    { id: 'row-database', z: -30, type: 'database', rooms: [
      { id: 'pg-primary', name: 'PostgreSQL 16', desk: 'Primary DB', url: 'https://oradb.vayalabs.in/' },
      { id: 'pg-replica', name: 'PG Replica', desk: 'Hot Standby', url: 'https://oradb.vayalabs.in/' },
      { id: 'pgpool', name: 'PgBouncer', desk: 'Conn Pool', url: 'https://oradb.vayalabs.in/' },
      { id: 'redis', name: 'Redis Cluster', desk: 'Cache Layer', url: 'https://oradb.vayalabs.in/' },
      { id: 'postgrest', name: 'PostgREST', desk: 'Auto REST', url: 'https://oradb.vayalabs.in/' },
    ]},
    { id: 'row-compute-auth', z: 0, type: 'compute', rooms: [
      { id: 'auth', name: 'Better-Auth', desk: 'OIDC + Passkeys', url: 'https://oradb.vayalabs.in/' },
      { id: 'mail', name: 'Mail Relay', desk: 'Postfix + DKIM', url: 'https://oradb.vayalabs.in/' },
      { id: 'sampada', name: 'Sampada API', desk: 'Inventory', url: 'https://sampada.vayalabs.in/' },
      { id: 'bepara', name: 'Bepara API', desk: 'Payments', url: 'https://bepara.vayalabs.in/' },
      { id: 'sadhan', name: 'Sadhan Server', desk: 'Workflows', url: 'https://sadhan.vayalabs.in/' },
    ]},
    { id: 'row-ai', z: 30, type: 'ai', rooms: [
      { id: 'mcp', name: 'MCP Hub', desk: 'Model Context', url: 'https://oradev.vayalabs.in/' },
      { id: 'ttyd', name: 'ttyd Terminal', desk: 'Web SSH', url: 'https://oradev.vayalabs.in/' },
      { id: 'pihole', name: 'Pi-hole', desk: 'DNS Ad Block', url: 'https://oradev.vayalabs.in/' },
      { id: 'unbound', name: 'Unbound DNS', desk: 'Recursive DNS', url: 'https://oradev.vayalabs.in/' },
      { id: 'tailscale', name: 'Tailscale', desk: 'Mesh VPN', url: 'https://oradev.vayalabs.in/' },
    ]},
    { id: 'row-ai-gpu', z: 60, type: 'ai', rooms: [
      { id: 'fail2ban', name: 'fail2ban', desk: 'IDPS', url: 'https://oradev.vayalabs.in/' },
      { id: 'stepca', name: 'step-ca', desk: 'PKI + ACME', url: 'https://oradev.vayalabs.in/' },
      { id: 'coturn', name: 'coturn', desk: 'STUN/TURN', url: 'https://oradev.vayalabs.in/' },
      { id: 'ollama', name: 'Ollama', desk: 'Local LLM 70B', url: 'https://oradev.vayalabs.in/' },
      { id: 'vllm', name: 'vLLM', desk: 'OpenAI API 2×A100', url: 'https://oradev.vayalabs.in/' },
    ]},
    { id: 'row-edge', z: 90, type: 'edge', rooms: [
      { id: 'whisper', name: 'Whisper API', desk: 'STT large-v3', url: 'https://oradev.vayalabs.in/' },
      { id: 'embedding', name: 'Embeddings', desk: 'BGE-M3 1024d', url: 'https://oradev.vayalabs.in/' },
      { id: 'chitra', name: 'Chitragupta', desk: 'GST Ledger', url: 'https://chitragupta.vayalabs.in/' },
      { id: 'bepara', name: 'Bepara', desk: 'Billing', url: 'https://bepara.vayalabs.in/' },
      { id: 'udhyam', name: 'Udhyam', desk: 'MSME Platform', url: 'https://udhyam.vayalabs.in/' },
    ]},
    { id: 'row-edge-apps', z: 120, type: 'edge', rooms: [
      { id: 'sampada', name: 'Sampada', desk: 'Inventory', url: 'https://sampada.vayalabs.in/' },
      { id: 'sadhan', name: 'Sadhan', desk: 'Workflows', url: 'https://sadhan.vayalabs.in/' },
      { id: 'vishwa', name: 'Vishwakarma', desk: 'Projects', url: 'https://vishwakarma.vayalabs.in/' },
      { id: 'darpan', name: 'Darpan', desk: 'DPDP Console', url: 'https://darpan.vayalabs.in/' },
      { id: 'prayog', name: 'Prayog', desk: 'Experiments', url: 'https://prayog.vayalabs.in/' },
    ]},
    { id: 'row-edge-ops', z: 150, type: 'edge', rooms: [
      { id: 'portfolio', name: 'Portfolio', desk: 'Showcase', url: 'https://portfolio.vayalabs.in/' },
      { id: 'narad', name: 'Narad Shell', desk: 'Ops Interface', url: 'https://narad.vayalabs.in/' },
      { id: 'gatus', name: 'Gatus Monitor', desk: 'Health Checks', url: 'https://gatus.vayalabs.in/' },
      { id: 'backup', name: 'Barman Backup', desk: 'WAL-G S3', url: 'https://oradb.vayalabs.in/' },
      { id: 'external', name: 'External Deps', desk: 'GitHub/Notion/CF', url: '' },
    ]},
  ],
};

/* Pipeline stations (from Collider) */
const PIPELINE_STATIONS = [
  { id: 'poll', name: 'POLL', sub: 'Notion ACHA board · 60s', color: PALETTE.green },
  { id: 'pick', name: 'PICK', sub: 'pick_next · card check', color: PALETTE.terracotta },
  { id: 'execute', name: 'EXECUTE', sub: 'opencode · free models', color: PALETTE.amber },
  { id: 'verify', name: 'VERIFY', sub: 'tests and verify pass', color: PALETTE.green },
  { id: 'approve', name: 'APPROVE', sub: 'owner gate · /approve', color: PALETTE.terracotta },
  { id: 'push', name: 'PUSH', sub: 'branch narad/<card>', color: PALETTE.amber },
];

/* ───────────────────────── Main Class ───────────────────────── */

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
    this.composer = null;
    this.bloomPass = null;

    this.rooms = [];
    this.roomsByName = new Map();
    this.rowGroups = [];

    this.underground = null;
    this.pipeline = null;

    this.selected = null;
    this.hovered = null;
    this.snapshot = null;
    this.offline = false;

    this.flowGroup = null;
    this.flows = [];
    this.flowVisible = false;
    this.undergroundVisible = false;
    this.pipelineVisible = true;

    this.tierKey = 'auto';
    this.curTier = 'high';
    const savedMotion = localStorage.getItem('narad-reduce-motion');
    this.reduce = savedMotion === null
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : savedMotion === 'true';

    this.naradButler = null;
    this.naradPos = new THREE.Vector3(0, 2.0, 28.5);

    this.clock = new THREE.Clock();
    this.animationId = null;
    this.mode = 'orbit';

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.down = { x: 0, y: 0 };

    this.labelManager = null;

    this.stationCounts = [0, 0, 0, 0, 0, 0];
    this.pipelineParticles = [];
    this.frozen = false;

    this.init();
  }

  async init() {
    this.createRenderer();
    if (!this.renderer) return;
    this.createScene();
    this.createCamera();
    this.createComposer();
    this.createControls();
    this.createLighting();
    this.buildFloor();
    this.buildUnderground();
    this.buildPipeline();
    this.createNaradButler();
    this.createFlowLines();
    this.setupUI();
    this.setupEventListeners();
    this.animate();

    window.addEventListener('resize', () => this.onResize());

    await this.poll();
    setInterval(() => this.poll(), 15000);

    this.streamBackoff = 1000;
    this.connectStream();
  }

  setStreamStatus(state) {
    document.dispatchEvent(new CustomEvent('narad:stream-status', { detail: state }));
  }

  connectStream() {
    try {
      const es = new EventSource('/api/stream', { withCredentials: true });
      this.stream = es;
      es.onopen = () => { this.streamBackoff = 1000; this.setStreamStatus('live'); };
      es.onerror = () => {
        this.setStreamStatus('reconnecting');
        es.close();
        this.stream = null;
        const delay = this.streamBackoff;
        this.streamBackoff = Math.min(30000, delay * 2);
        clearTimeout(this.streamRetry);
        this.streamRetry = setTimeout(() => this.connectStream(), delay);
      };
      es.addEventListener('heartbeat', () => this.setStreamStatus('live'));
      es.addEventListener('state', () => this.poll());
      es.addEventListener('station_counts', (e) => {
        const data = JSON.parse(e.data);
        if (data.payload?.counts) this.stationCounts = data.payload.counts;
      });
      es.addEventListener('freeze', (e) => {
        const data = JSON.parse(e.data);
        this.frozen = !!data.payload?.frozen;
        this.updatePipelineFrozen();
      });
    } catch (e) {
      this.setStreamStatus('reconnecting');
    }
  }

  /* ───────────────────────── Renderer & Composer ───────────────────────── */

  createRenderer() {
    const canvas = document.createElement('canvas');
    canvas.id = 'gl';
    canvas.style.cssText = 'width:100%;height:100%;display:block;position:absolute;top:0;left:0;touch-action:none;';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Interactive 3D campus model. Drag to orbit, scroll to zoom, click a room to inspect. U: underground, P: pipeline');
    this.container.appendChild(canvas);

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch (e) {
      this.showError('WebGL 2 with hardware acceleration required.');
      return;
    }

    if (!this.renderer.capabilities.isWebGL2) {
      this.showError('WebGL 2 with hardware acceleration required.');
      return;
    }

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.physicallyCorrectLights = true;
  }

  createComposer() {
    if (!this.renderer) return;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // Subtle bloom for status LEDs and pipeline lights
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.35,  // strength
      0.6,   // radius
      0.85   // threshold
    );
    this.bloomPass.threshold = 0.85;
    this.bloomPass.strength = 0.35;
    this.bloomPass.radius = 0.6;
    this.composer.addPass(this.bloomPass);

    // Output pass for proper color space
    this.composer.addPass(new OutputPass());
  }

  showError(message) {
    document.getElementById('nogl')?.remove();
    const div = document.createElement('div');
    div.id = 'nogl';
    div.style.cssText = `position:absolute;inset:0;z-index:9;display:grid;place-items:center;padding:24px;text-align:center;background:var(--cream);font:400 14px/1.6 var(--font-body);color:var(--ink);`;
    div.innerHTML = `
      <div>
        <strong>3D view unavailable</strong>
        <p style="margin:8px 0 16px;color:var(--ink-muted)">${this.escapeHtml(message)}</p>
        <button id="nogl-retry" class="btn btn-primary" type="button">Retry</button>
      </div>`;
    this.container.appendChild(div);
    div.querySelector('#nogl-retry').addEventListener('click', () => {
      div.remove();
      this.dispose();
      this.renderer = null;
      this.init();
    });
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  /* ───────────────────────── Scene & Camera ───────────────────────── */

  createScene() {
    this.scene = new THREE.Scene();
    this.scene.background = LIN(PALETTE.cream);
    this.scene.fog = new THREE.Fog(LIN(PALETTE.cream), 200, 420);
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
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.target.set(0, 2, 60);
    this.controls.autoRotate = !this.reduce;
    this.controls.autoRotateSpeed = 0.15;
  }

  /* ───────────────────────── Lighting (Premium) ───────────────────────── */

  createLighting() {
    // Hemisphere - warm sky / cool ground
    this.scene.add(new THREE.HemisphereLight(LIN(PALETTE.paper), LIN(PALETTE.creamWarm), 0.7));

    // Key light - sun-like
    const key = new THREE.DirectionalLight(LIN(0xfff8f0), 1.6);
    key.position.set(-85, 140, 80);
    key.castShadow = true;
    key.shadow.camera.left = -120;
    key.shadow.camera.right = 120;
    key.shadow.camera.top = 120;
    key.shadow.camera.bottom = -120;
    key.shadow.camera.near = 5;
    key.shadow.camera.far = 420;
    key.shadow.bias = -0.00015;
    key.shadow.normalBias = 0.025;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    this.scene.add(key);
    this.keyLight = key;

    // Fill light - warm bounce
    const fill = new THREE.DirectionalLight(LIN(PALETTE.creamWarm), 0.45);
    fill.position.set(100, 70, -70);
    this.scene.add(fill);

    // Ambient - subtle
    const ambient = new THREE.AmbientLight(LIN(PALETTE.paper), 0.22);
    this.scene.add(ambient);

    // Accent lights per row (subtle, colored)
    this.rowGroups.forEach(row => {
      const type = ROOM_TYPES[row.type];
      if (type) {
        const accent = new THREE.PointLight(type.color, 50, 45, 2);
        accent.position.set(0, 18, row.z);
        accent.castShadow = false;
        this.scene.add(accent);
      }
    });

    // Pipeline accent lights
    PIPELINE_STATIONS.forEach((st, i) => {
      const z = 30 + i * 22;
      const light = new THREE.PointLight(st.color, 30, 18, 2);
      light.position.set(0, 14.5, z);
      light.castShadow = false;
      this.scene.add(light);
      st.light = light;
    });

    // Narad butler spotlight
    const butlerSpot = new THREE.SpotLight(LIN(PALETTE.terracotta), 80, 25, Math.PI / 6, 0.4, 1);
    butlerSpot.position.set(0, 12, 28.5);
    butlerSpot.target.position.set(0, 1.8, 28.5);
    butlerSpot.castShadow = true;
    butlerSpot.shadow.mapSize.set(512, 512);
    this.scene.add(butlerSpot);
    this.scene.add(butlerSpot.target);
    this.butlerSpot = butlerSpot;
  }

  /* ───────────────────────── Floor Building ───────────────────────── */

  buildFloor() {
    // Ground plane
    const ground = plane(800, 800, M.floorSlab(), 0, -0.6, 60);
    this.scene.add(ground);

    // Building slab
    box(200, 1.0, 200, M.floorSlab(), 0, -0.1, 60, false, true);

    // Central corridor carpet
    const corridorCarpet = plane(14, 180, M.carpet(PALETTE.carpet), 0, 0.41, 60);
    this.scene.add(corridorCarpet);

    // Perimeter walls
    [[0, -55, 200, 1], [0, 175, 200, 1]].forEach(p =>
      box(p[2], 4.2, p[3], M.wall(), p[0], 2.1, p[1]));
    [[-100, 0], [100, 0]].forEach(p =>
      box(1, 4.2, 200, M.wall(), p[0], 2.1, p[1] + 60));
    [[-100, -55], [100, -55], [-100, 175], [100, 175]].forEach(p =>
      box(2, 5.5, 2, M.wall(), p[0], 2.75, p[1] + 60));

    // Corridor walls (central)
    this.buildCorridorWalls();

    // Build each row
    FLOOR_PLAN.rows.forEach((row, rowIndex) => {
      const typeInfo = ROOM_TYPES[row.type];
      const rowGroup = new THREE.Group();
      rowGroup.name = row.id;
      this.scene.add(rowGroup);
      this.rowGroups.push({ ...row, group: rowGroup, typeInfo });

      // Row carpet with type color tint
      const rowCarpet = plane(170, 28, M.carpet(typeInfo.floorColor), 0, 0.42, row.z);
      rowGroup.add(rowCarpet);

      // Row beam (structural)
      const roomW = 30, roomD = 22, gap = 4;
      const w = row.rooms.length * roomW + (row.rooms.length - 1) * gap;
      const beam = box(w + 4, 0.5, 1.2, M.wallTrim(), 0, 7.4, row.z, false);
      rowGroup.add(beam);

      // Baseboard along row
      const baseboard = box(w + 2, 0.15, 0.08, M.wood('dark'), 0, 0.075, row.z - roomD/2 - 0.04);
      rowGroup.add(baseboard);
      const baseboard2 = box(w + 2, 0.15, 0.08, M.wood('dark'), 0, 0.075, row.z + roomD/2 + 0.04);
      rowGroup.add(baseboard2);

      row.rooms.forEach((def, i) => {
        const x = -w / 2 + roomW / 2 + i * (roomW + gap);
        this.buildRoom(rowGroup, def, row, typeInfo, x, roomW, roomD, row.z, i);
      });
    });
  }

  buildCorridorWalls() {
    const matWall = M.wallPartition();
    const matTrim = M.wallTrim();
    const cw = 14, ch = 4.2, ct = 0.6;
    const len = 180;

    // Side walls
    box(cw, ch, ct, matWall, 0, 2.1, 60 - 7 - 0.3, false);
    box(cw, ch, ct, matWall, 0, 2.1, 60 + 7 + 0.3, false);

    // End walls
    box(ct, ch, cw, matWall, -7.3, 2.1, 60 - len/2, false);
    box(ct, ch, cw, matWall, 7.3, 2.1, 60 - len/2, false);
    box(ct, ch, cw, matWall, -7.3, 2.1, 60 + len/2, false);
    box(ct, ch, cw, matWall, 7.3, 2.1, 60 + len/2, false);

    // Trim
    box(cw + 1.2, 0.3, 0.8, matTrim, 0, 4.35, 60 - 7 - 0.3, false);
    box(cw + 1.2, 0.3, 0.8, matTrim, 0, 4.35, 60 + 7 + 0.3, false);

    // Door frames at each row
    FLOOR_PLAN.rows.forEach(row => {
      [-7.3, 7.3].forEach(x => {
        const frame = new THREE.Group();
        frame.position.set(x, 0, row.z);
        this.scene.add(frame);

        // Vertical jambs
        box(0.12, 2.2, 0.12, M.wood('dark'), 0, 1.1, 0);
        box(0.12, 2.2, 0.12, M.wood('dark'), 0, 1.1, 0);
        // Header
        box(1.0, 0.12, 0.12, M.wood('dark'), 0, 2.2, 0);
      });
    });
  }

  buildRoom(group, def, row, typeInfo, x, roomW, roomD, z, i) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    group.add(g);

    const frontZ = z < 60 ? roomD / 2 : -roomD / 2;
    const isFront = z < 60;

    // Raised floor tile
    box(roomW - 1, 0.3, roomD - 1, M.raisedFloorTile(), 0, 0.15, 0, false, true);

    // Partitions (floor-to-ceiling)
    const ph = 4.5;
    box(roomW, ph, 0.7, M.wallPartition(), 0, ph/2, -frontZ);
    [-1, 1].forEach(s => box(0.7, ph, roomD, M.wallPartition(), s * roomW/2, ph/2, 0));
    box(roomW, 1.5, 0.7, M.wallPartition(), 0, 0.75, frontZ);
    box(roomW + 0.4, 0.35, 1.0, M.wallTrim(), 0, 5.2, -frontZ);

    // Door opening (front partition)
    const doorW = 1.4, doorH = 2.2;
    const doorGap = box(doorW, doorH, 0.7, M.wallPartition(), 0, doorH/2, frontZ - 0.35);
    doorGap.visible = false; // opening

    // Door frame
    const frameMat = M.wood('dark');
    box(0.1, doorH, 0.1, frameMat, -doorW/2, doorH/2, frontZ - 0.3);
    box(0.1, doorH, 0.1, frameMat, doorW/2, doorH/2, frontZ - 0.3);
    box(doorW + 0.2, 0.1, 0.1, frameMat, 0, doorH + 0.05, frontZ - 0.3);

    // Type-specific furniture
    this.buildRoomFurniture(g, row.type, roomW, roomD, frontZ);

    // Status LED pedestal
    const ped = cyl(0.7, 0.85, 0.5, 18, M.wallTrim(), -roomW/2 + 2.6, 0.72, roomD/2 - 2.6);
    g.add(ped);
    const ledMat = M.ledBase();
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.7, 18, 14), ledMat);
    led.position.set(-roomW/2 + 2.6, 1.5, roomD/2 - 2.6);
    g.add(led);

    // Glow sprite
    const glowMat = M.glow();
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(3.5, 3.5, 1);
    glow.position.copy(led.position);
    glow.renderOrder = 9;
    g.add(glow);

    // Nameplate on front wall
    box(5, 0.8, 0.2, M.wall(), 0, 2.1, -frontZ + 0.5);

    // Create label via LabelManager (after init)
    g.userData = { roomDef: def, typeInfo, front: z + (isFront ? roomD/2 : -roomD/2), isFront };

    const r = {
      def,
      g,
      led,
      ledMat,
      glowMat: glow.material,
      screenMat: M.screen(),
      status: 'dark',
      info: null,
      front: z + (isFront ? roomD/2 : -roomD/2),
      type: row.type,
      typeInfo,
      rowZ: z,
      isFront,
    };

    this.rooms.push(r);
    this.roomsByName.set(def.name, r);
  }

  buildRoomFurniture(g, type, roomW, roomD, frontZ) {
    const furniture = ROOM_TYPES[type].furniture;
    const matScreen = M.screen();
    const matScreenOff = M.screenOff();

    furniture.forEach((item, idx) => {
      const offsetX = (idx % 2 - 0.5) * 6;
      const offsetZ = Math.floor(idx / 2) * -8 + 4;

      switch (item) {
        case 'server-rack':
          // Tall rack - 42U
          const rack = box(2.5, 6.5, 3.5, M.steel(), offsetX, 3.25, offsetZ);
          g.add(rack);
          // Front door mesh
          const door = box(2.4, 6.3, 0.08, M.glassTint(), offsetX, 3.25, offsetZ + 1.79);
          g.add(door);
          // Blinkenlights strip
          for (let u = 0; u < 12; u++) {
            const light = new THREE.Mesh(
              new THREE.BoxGeometry(2.1, 0.12, 0.06),
              new THREE.MeshBasicMaterial({ color: 0x3b82f6, })
            );
            light.position.set(offsetX, 0.4 + u * 0.5, offsetZ + 1.82);
            light.userData = { blink: true, baseColor: 0x3b82f6, phase: u * 0.25 };
            g.add(light);
          }
          // Cable management arms
          [-1.3, 1.3].forEach(s => {
            box(0.15, 0.15, 3.0, M.steel(), offsetX + s, 3.25, offsetZ + 0.5);
          });
          break;

        case 'storage-array':
          const sa = box(4, 3.5, 4, M.steel(), offsetX, 1.75, offsetZ);
          g.add(sa);
          // Drive bays
          for (let d = 0; d < 16; d++) {
            const bay = box(0.18, 0.12, 0.06,
              new THREE.MeshBasicMaterial({ color: PALETTE.terracotta, }),
              offsetX - 1.5 + (d % 4) * 1.0, 0.55, offsetZ + 1.5 - Math.floor(d / 4) * 0.45);
            bay.userData = { blink: true, baseColor: PALETTE.terracotta, phase: d * 0.18 };
            g.add(bay);
          }
          // Controllers
          box(1.5, 0.6, 0.5, M.steel(), offsetX, 3.4, offsetZ + 1.8);
          break;

        case 'db-primary':
        case 'db-replica':
        case 'proxy':
        case 'monitor':
          box(3, 4, 3, M.steel(), offsetX, 2, offsetZ);
          break;

        case 'gpu-node':
          const gpu = box(3, 7, 4, M.steel(), offsetX, 3.5, offsetZ);
          g.add(gpu);
          // Power connectors (4x 8-pin)
          for (let p = 0; p < 4; p++) {
            const conn = cyl(0.15, 0.5, 8, M.brass(), offsetX - 1.2 + p * 0.8, 7.2, offsetZ);
            conn.rotation.x = Math.PI / 2;
            g.add(conn);
          }
          // NVLink bridge
          box(0.8, 0.15, 3.5, M.steel(), offsetX, 5.2, offsetZ);
          break;

        case 'core-switch':
        case 'edge-router':
        case 'firewall':
        case 'load-balancer':
          const net = box(5, 1.5, 3, M.steel(), offsetX, 0.75, offsetZ);
          g.add(net);
          // Port LEDs (48 ports)
          for (let p = 0; p < 48; p++) {
            const light = new THREE.Mesh(
              new THREE.BoxGeometry(0.07, 0.05, 0.03),
              new THREE.MeshBasicMaterial({ color: 0xf97316, })
            );
            light.position.set(offsetX - 2.3 + p * 0.095, 1.42, offsetZ + 1.52);
            light.userData = { blink: true, baseColor: 0xf97316, phase: p * 0.07 };
            g.add(light);
          }
          // Management display
          const mgmt = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), matScreen);
          mgmt.position.set(offsetX - 2.3, 1.1, offsetZ + 1.52);
          g.add(mgmt);
          break;

        case 'hsm':
        case 'pki-ca':
        case 'vault':
          box(2.5, 3, 2.5, M.steel(), offsetX, 1.5, offsetZ);
          // Tamper seal
          box(0.3, 0.3, 0.05, new THREE.MeshBasicMaterial({ color: PALETTE.danger, }), offsetX, 2.8, offsetZ + 1.28);
          break;

        case 'inference':
        case 'training':
          box(3, 4, 3, M.steel(), offsetX, 2, offsetZ);
          break;

        case 'edge-cache':
        case 'edge-func':
        case 'cdn-node':
        case 'dns':
          box(3, 2.5, 2.5, M.steel(), offsetX, 1.25, offsetZ);
          break;

        case 'metrics':
        case 'logs':
        case 'traces':
        case 'alerts':
          box(2.5, 3, 2.5, M.steel(), offsetX, 1.5, offsetZ);
          break;

        case 'github':
        case 'notion':
        case 'cloudflare':
        case 'dockerhub':
        case 'pypi':
        case 'npm':
          box(2.5, 2, 2, M.steel(), offsetX, 1, offsetZ);
          break;

        case 'tape-library':
        case 'backup-server':
          box(3, 5, 3, M.steel(), offsetX, 2.5, offsetZ);
          break;

        default:
          box(3, 2.5, 2.5, M.wood('mid'), offsetX, 1.25, offsetZ);
      }
    });

    // Common: Desk area (front)
    const deskTop = box(7, 0.35, 2.8, M.wood('mid'), 0, 2.2, 0);
    g.add(deskTop);
    box(7.2, 0.16, 3, M.woodEdge(), 0, 2.02, 0);
    [[-3, 1], [3, 1], [-3, -1], [3, -1]].forEach(p =>
      box(0.38, 1.6, 0.38, M.steel(), p[0], 1.2, p[1]));

    // Monitor
    const monStand = box(3.4, 2, 0.22, M.steel(), 0, 3.5, -0.6);
    g.add(monStand);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 1.65), matScreen);
    scr.position.set(0, 3.5, -0.47);
    scr.userData = { screen: true, matOn: matScreen, matOff: matScreenOff };
    g.add(scr);

    // Keyboard
    box(0.3, 0.75, 0.3, M.steel(), 0, 2.7, -0.6);

    // Chair
    const seat = cyl(1, 1, 0.35, 18, M.steel(), 0, 1.05, 4);
    g.add(seat);
    box(2, 1.7, 0.25, M.steel(), 0, 1.95, 4.9);
    // Chair base
    cyl(1.2, 0.08, 18, M.steel(), 0, 0.04, 4);

    // Plant
    const pot = cyl(0.7, 0.55, 0.85, 16, M.wood('veryDark'), roomW/2 - 2.4, 0.9, roomD/2 - 2.4);
    g.add(pot);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), new THREE.MeshStandardMaterial({ color: LIN(0x5f7d52), roughness: 0.95 }));
    leaf.position.set(roomW/2 - 2.4, 2.2, roomD/2 - 2.4);
    g.add(leaf);

    // Pendant lamp
    box(0.12, 1.3, 0.12, M.steel(), 0, 6.7, 0);
    const shade = cyl(1.1, 0.6, 0.5, 18, M.wallTrim(), 0, 6, 0);
    g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), new THREE.MeshBasicMaterial({ color: LIN(0xfff2d8) }));
    bulb.position.set(0, 5.75, 0);
    g.add(bulb);
    const lamp = new THREE.PointLight(LIN(0xfff0d6), 0.6, 18, 2);
    lamp.position.set(0, 5.7, 0);
    g.add(lamp);

    // Ceiling tile grid (subtle)
    for (let gx = -roomW/2 + 2; gx < roomW/2; gx += 4) {
      for (let gz = -roomD/2 + 2; gz < roomD/2; gz += 4) {
        box(3.6, 0.04, 3.6, M.wall(), gx, 7.96, gz, false);
      }
    }
  }

  /* ───────────────────────── Underground ───────────────────────── */

  buildUnderground() {
    this.underground = new THREE.Group();
    this.underground.name = 'Underground';
    this.underground.position.y = -8;
    this.underground.visible = false;
    this.scene.add(this.underground);

    const depth = -8;
    const corridorY = depth + 2;

    // Main utility corridor
    box(16, 3, 190, new THREE.MeshStandardMaterial({ color: LIN(0x1a1a1a), roughness: 0.9, metalness: 0.1 }), 0, depth + 1.5, 60);
    this.underground.add(box(16, 3, 190, new THREE.MeshStandardMaterial({ color: LIN(0x1a1a1a), roughness: 0.9, metalness: 0.1 }), 0, depth + 1.5, 60));

    // Cable trays (ladder style)
    for (let x = -6; x <= 6; x += 4) {
      const tray = box(0.3, 0.15, 190, M.cableTray(), x, depth + 4.5, 60);
      this.underground.add(tray);

      // Cables in tray
      [PALETTE.green, PALETTE.terracotta, PALETTE.amber, 0x00e5ff, PALETTE.danger, 0x30a46c].forEach((c, ci) => {
        const cable = cyl(0.08, 190, 6, M.cable(c), x, depth + 4.7, 60);
        cable.rotation.x = Math.PI / 2;
        cable.position.y += ci * 0.03;
        this.underground.add(cable);
      });
    }

    // Utility pipes
    const UTILITIES = [
      { name: 'POWER', color: PALETTE.terracotta, y: 0.5, radius: 0.3, desc: '3-phase 480V' },
      { name: 'COOLING', color: 0x2196f3, y: 1.5, radius: 0.4, desc: 'Chilled water 18°C' },
      { name: 'FIBER', color: PALETTE.amber, y: 2.5, radius: 0.2, desc: '100Gbps DWDM' },
      { name: 'DATA', color: 0x00e5ff, y: 3.5, radius: 0.25, desc: '10GbE mesh' },
    ];

    UTILITIES.forEach((util, ui) => {
      const pipeMat = M.pipe(util.color);
      // Main trunk
      const trunk = cyl(util.radius, 190, 16, pipeMat, 0, corridorY + util.y, 60);
      trunk.rotation.x = Math.PI / 2;
      this.underground.add(trunk);

      // Valves at each row
      FLOOR_PLAN.rows.forEach((row, ri) => {
        const valve = new THREE.Mesh(
          new THREE.SphereGeometry(util.radius * 1.3, 16, 16),
          M.pipeGlow(util.color)
        );
        valve.position.set(0, corridorY + util.y, row.z);
        valve.userData = { pulse: true, utility: util.name, row: row.id, phase: ri * 0.5 + ui * 0.3 };
        this.underground.add(valve);

        // Riser
        const riser = cyl(util.radius * 0.55, 10, 12, pipeMat, 0, depth + 3 + 5, row.z);
        riser.rotation.x = Math.PI / 2;
        this.underground.add(riser);

        // Branch
        const branch = cyl(util.radius * 0.45, 30, 12, pipeMat, 0, depth + 8, row.z);
        branch.rotation.z = Math.PI / 2;
        this.underground.add(branch);
      });
    });

    // Access hatches
    FLOOR_PLAN.rows.forEach(row => {
      const hatch = box(4, 0.2, 4, new THREE.MeshStandardMaterial({ color: LIN(0x2a2a2a), roughness: 0.7, metalness: 0.5 }), 0, depth + 0.1, row.z);
      this.underground.add(hatch);
    });

    // Lighting
    const underLight = new THREE.HemisphereLight(LIN(0x3a3a3a), LIN(0x1a1a1a), 0.7);
    this.underground.add(underLight);
  }

  /* ───────────────────────── Pipeline (Collider Stations) ───────────────────────── */

  buildPipeline() {
    this.pipeline = new THREE.Group();
    this.pipeline.name = 'Pipeline';
    this.scene.add(this.pipeline);

    // Main tube along corridor ceiling
    const tubeLen = 180;
    const tubeRadius = 0.55;
    const tubeGeom = new THREE.CylinderGeometry(tubeRadius, tubeRadius, tubeLen, 24, 1, true);
    const tube = new THREE.Mesh(tubeGeom, M.pipelineTube());
    tube.position.set(0, 8.5, 60);
    tube.rotation.x = Math.PI / 2;
    tube.castShadow = true;
    tube.receiveShadow = true;
    this.pipeline.add(tube);

    // Inner tube (glowing)
    const innerGeom = new THREE.CylinderGeometry(tubeRadius * 0.7, tubeRadius * 0.7, tubeLen, 24, 1, true);
    const inner = new THREE.Mesh(innerGeom, M.pipelineTubeInner());
    inner.position.set(0, 8.5, 60);
    inner.rotation.x = Math.PI / 2;
    this.pipeline.add(inner);

    // Station modules
    PIPELINE_STATIONS.forEach((st, i) => {
      const z = 30 + i * 22;
      const station = this.createStationModule(st, i, z);
      this.pipeline.add(station);
      st.stationGroup = station;
    });

    // Particle system for flow
    this.createPipelineParticles();

    // Support brackets
    for (let z = 20; z <= 160; z += 10) {
      const bracket = new THREE.Group();
      bracket.position.set(0, 8.5, z);
      this.pipeline.add(bracket);

      // Vertical support
      box(0.15, 4.5, 0.15, M.steel(), 0.7, 6.25, 0);
      box(0.15, 4.5, 0.15, M.steel(), -0.7, 6.25, 0);
      // Cross brace
      box(1.6, 0.1, 0.15, M.steel(), 0, 4.0, 0);
    }

    // End caps
    [-90, 90].forEach(z => {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(tubeRadius * 1.1, tubeRadius * 1.1, 0.4, 24),
        M.pipelineTube()
      );
      cap.position.set(0, 8.5, 60 + z);
      cap.rotation.x = Math.PI / 2;
      this.pipeline.add(cap);
    });
  }

  createStationModule(st, index, z) {
    const group = new THREE.Group();
    group.position.set(0, 8.5, z);
    group.userData = { station: st.id };

    // Main body
    const body = box(2.8, 1.8, 2.2, M.stationBody(), 0, 0, 0);
    group.add(body);

    // Status light ring
    const ringGeom = new THREE.TorusGeometry(0.65, 0.08, 8, 32);
    const ringMat = M.stationLight(st.color);
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 1.1, 0);
    ring.userData = { stationLight: true, baseColor: st.color };
    group.add(ring);
    st.ring = ring;

    // Label plaque
    const plaque = box(2.2, 0.5, 0.08, M.wallTrim(), 0, -1.15, 1.15);
    group.add(plaque);

    // In/Out arrows
    const arrowMat = M.stationLight(st.color);
    [-1, 1].forEach(dir => {
      const arrow = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.5, 8),
        arrowMat
      );
      arrow.position.set(0, 0, dir * 1.5);
      arrow.rotation.x = dir === 1 ? Math.PI : 0;
      group.add(arrow);
    });

    // Connector flanges
    [-1.1, 1.1].forEach(dir => {
      const flange = new THREE.Mesh(
        new THREE.CylinderGeometry(0.6, 0.6, 0.15, 24),
        M.steel()
      );
      flange.position.set(0, 0, dir * 1.15);
      flange.rotation.x = Math.PI / 2;
      group.add(flange);
    });

    return group;
  }

  createPipelineParticles() {
    // Create particle pool
    const particleCount = 120;
    const geom = new THREE.SphereGeometry(0.12, 8, 6);

    for (let i = 0; i < particleCount; i++) {
      const st = PIPELINE_STATIONS[i % PIPELINE_STATIONS.length];
      const mat = M.particle(st.color);
      const p = new THREE.Mesh(geom, mat);
      p.visible = false;
      p.userData = { phase: 0, stationIndex: i % PIPELINE_STATIONS.length, speed: 0.08 + Math.random() * 0.04 };
      this.pipeline.add(p);
      this.pipelineParticles.push(p);
    }
  }

  updatePipeline(dt) {
    if (!this.pipelineVisible) return;

    const t = performance.now() / 1000;

    // Animate station rings
    PIPELINE_STATIONS.forEach((st, i) => {
      if (st.ring) {
        const count = this.stationCounts[i] || 0;
        const active = count > 0;
        const pulse = Math.sin(t * 3 + i) * 0.5 + 0.5;
        st.ring.material.emissiveIntensity = active ? 2.5 + pulse * 0.8 : (this.frozen ? 0 : 0.3 + pulse * 0.2);
        st.ring.material.color.setLerp(LIN(0x333333), LIN(st.color), active ? 1 : 0.2);
        st.ring.material.emissive.setLerp(LIN(0x000000), LIN(st.color), active ? 1 : 0.15);
        st.ring.material.needsUpdate = true;

        // Station light
        if (st.light) {
          st.light.intensity = active ? 30 + pulse * 10 : 5;
        }
      }
    });

    // Animate particles
    const tubeLen = 180;
    const startZ = -30; // station 0 at z=30, tube center at 60, so start = 60 - 90 = -30
    const spacing = tubeLen / PIPELINE_STATIONS.length; // 30

    this.pipelineParticles.forEach((p, i) => {
      const st = PIPELINE_STATIONS[p.userData.stationIndex];
      const nextSt = PIPELINE_STATIONS[(p.userData.stationIndex + 1) % PIPELINE_STATIONS.length];
      const count = this.stationCounts[p.userData.stationIndex] || 0;
      const active = count > 0 && !this.frozen;

      if (active) {
        p.userData.phase += dt * p.userData.speed * (0.5 + count / 10);
        if (p.userData.phase > 1) {
          p.userData.phase -= 1;
          p.material.color.setLerp(p.material.color, LIN(nextSt.color), 0.1);
        }

        const z = startZ + p.userData.phase * tubeLen;
        p.position.set(0, 8.5, z + 60);
        p.scale.setScalar(0.8 + Math.sin(t * 15 + i) * 0.2);
        p.visible = true;
        p.material.opacity = 0.7 + Math.sin(t * 20 + i) * 0.2;
      } else {
        p.visible = false;
      }
    });
  }

  updatePipelineFrozen() {
    // Visual feedback for frozen state
    this.pipeline.traverse(obj => {
      if (obj.material && obj.userData?.stationLight) {
        obj.material.emissiveIntensity = this.frozen ? 0.1 : obj.material.emissiveIntensity;
      }
    });
  }

  /* ───────────────────────── Narad Butler ───────────────────────── */

  createNaradButler() {
    this.naradButler = new THREE.Group();
    this.naradButler.name = 'NaradButler';

    const matJacket = M.jacket();
    const matSkin = M.skin();
    const matHair = M.hair();
    const matTray = M.tray();

    // Torso
    const torso = box(2.4, 3.0, 1.2, matJacket, 0, 1.5, 0);
    this.naradButler.add(torso);

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.82, 24, 20), matSkin);
    head.position.set(0, 3.8, 0);
    head.castShadow = true;
    this.naradButler.add(head);

    // Hair
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 24, 20, 0, Math.PI * 2, 0, Math.PI * 0.45),
      matHair
    );
    hair.position.set(0, 3.95, 0);
    this.naradButler.add(hair);

    // Arms
    for (const side of [-1, 1]) {
      const arm = cyl(0.55, 0.55, 2.1, 8, matJacket, side * 1.45, 1.8, 0);
      arm.rotation.z = side * 0.3;
      arm.castShadow = true;
      this.naradButler.add(arm);
    }

    // Tray
    const tray = cyl(1.0, 0.9, 0.12, 18, matTray, 1.7, 1.05, 0.5);
    this.naradButler.add(tray);

    // Tray contents: small status cube
    const cube = box(0.35, 0.35, 0.35, M.steel(), 1.7, 1.3, 0.5);
    cube.userData = { butlerCube: true };
    this.naradButler.add(cube);

    this.naradButler.position.set(0, 1.8, 28.5);
    this.naradButler.rotation.y = Math.PI;
    this.scene.add(this.naradButler);
  }

  /* ───────────────────────── Flow Lines ───────────────────────── */

  createFlowLines() {
    this.flowGroup = new THREE.Group();
    this.flowGroup.visible = false;
    this.scene.add(this.flowGroup);

    const addFlow = (a, b, color) => {
      const mid = new THREE.Vector3((a.x + b.x) / 2, 1.4, (a.z + b.z) / 2 + 2);
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),
        new THREE.LineBasicMaterial({ color: LIN(color), transparent: true, opacity: 0.35 })
      );
      this.flowGroup.add(line);
      const pkt = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 10, 8),
        M.particle(color)
      );
      this.flowGroup.add(pkt);
      this.flows.push({ curve, pkt, phase: Math.random() });
    };

    this.rooms.forEach(r => {
      addFlow.call(this,
        new THREE.Vector3(r.g.position.x, 1.1, r.front),
        new THREE.Vector3(0, 1.5, 28.5),
        PALETTE.terracotta
      );
    });

    const services = [
      { x: -40, z: 35.5, color: PALETTE.green },
      { x: -20, z: 35.5, color: PALETTE.green },
      { x: 0, z: 35.5, color: PALETTE.danger },
      { x: 20, z: 35.5, color: 0xf97316 },
      { x: 40, z: 35.5, color: PALETTE.amber },
    ];
    services.forEach(s => addFlow.call(this, new THREE.Vector3(0, 1.5, 28.5), new THREE.Vector3(s.x, 1.2, s.z), s.color));
  }

  /* ───────────────────────── UI Setup ───────────────────────── */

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

    // Camera mode buttons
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

    // Pipeline toggle
    const pipeToggle = document.getElementById('pipeline-toggle');
    if (pipeToggle) {
      pipeToggle.addEventListener('click', e => {
        this.pipelineVisible = !this.pipelineVisible;
        this.pipeline.visible = this.pipelineVisible;
        e.currentTarget.setAttribute('aria-pressed', String(this.pipelineVisible));
        e.currentTarget.textContent = 'Pipeline: ' + (this.pipelineVisible ? 'on' : 'off');
      });
    }

    this.applyTier('high');
  }

  /* ───────────────────────── Event Listeners ───────────────────────── */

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

    // Room hover (via label manager)
    const hoveredId = this.labelManager?.raycast(this.pointer, this.camera);
    this.labelManager?.setHovered(hoveredId);

    // Room selection hover
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const intersects = this.raycaster.intersectObjects(this.rooms.map(r => r.g), false);
    const hit = intersects[0] ? intersects[0].object : null;

    if (hit !== this.hovered) {
      this.hovered = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    }
  }

  onPointerLeave() {
    this.hovered = null;
    this.labelManager?.clearHover();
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
    const intersects = this.raycaster.intersectObjects(this.rooms.map(r => r.g), false);

    if (intersects[0]) {
      const room = intersects[0].object.userData.roomRef;
      if (room) this.select(room);
      return;
    }

    // Pipeline station click
    const pipelineObjects = PIPELINE_STATIONS
      .filter(st => st.stationGroup)
      .flatMap(st => {
        const objs = [];
        st.stationGroup.traverse(obj => { if (obj.isMesh) objs.push(obj); });
        return objs.map(o => ({ mesh: o, station: st }));
      });
    const pipeIntersects = this.raycaster.intersectObjects(pipelineObjects.map(o => o.mesh), false);
    if (pipeIntersects[0]) {
      const hit = pipelineObjects.find(o => o.mesh === pipeIntersects[0].object);
      if (hit) this.showPipelineDetail(hit.station);
    }
  }

  onKeyDown(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === 'u' || e.key === 'U') {
      const btn = document.getElementById('underground-toggle');
      if (btn) btn.click();
    }
    if (e.key === 'f' || e.key === 'F') {
      const btn = document.getElementById('flow-toggle');
      if (btn) btn.click();
    }
    if (e.key === 'p' || e.key === 'P') {
      const btn = document.getElementById('pipeline-toggle');
      if (btn) btn.click();
    }
    if (e.key === 'Escape') {
      this.select(null);
    }
    // Number keys 1-6 for pipeline stations
    if (e.key >= '1' && e.key <= '6') {
      this.focusPipelineStation(parseInt(e.key) - 1);
    }
  }

  focusPipelineStation(index) {
    if (index < 0 || index >= PIPELINE_STATIONS.length) return;
    const st = PIPELINE_STATIONS[index];
    if (st.stationGroup) {
      const pos = new THREE.Vector3();
      st.stationGroup.getWorldPosition(pos);
      this.controls.enabled = false;
      this.animateCameraTo(pos.clone().add(new THREE.Vector3(0, 8, 15)), pos);
      this.mode = 'pipeline';
    }
  }

  showPipelineDetail(st) {
    const detailEl = document.getElementById('detail');
    if (!detailEl) return;

    const count = this.stationCounts[PIPELINE_STATIONS.indexOf(st)] || 0;
    const runs = (this.snapshot && this.snapshot.runs || []).slice(0, 10);

    const esc = str => String(str || '').replace(/[&<>"']/g, c => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' }[c]));

    const statusColors = {
      ok: { bg: 'var(--success-soft)', fg: 'var(--accent-success)', border: 'var(--success-border)', label: 'Active' },
      warn: { bg: 'var(--warning-soft)', fg: 'var(--accent-secondary)', border: 'var(--warning-border)', label: 'Degraded' },
      bad: { bg: 'var(--danger-soft)', fg: 'var(--accent-danger)', border: 'var(--danger-border)', label: 'Blocked' },
      dark: { bg: 'var(--bg-secondary)', fg: 'var(--fg-muted)', border: 'var(--border-secondary)', label: 'Idle' },
    };
    const active = count > 0 && !this.frozen;
    const sc = active ? statusColors.ok : (this.frozen ? statusColors.bad : statusColors.dark);

    detailEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
        <span style="width:10px;height:10px;border-radius:50%;background:${sc.fg};box-shadow:0 0 8px ${sc.fg}40;"></span>
        <h2 style="margin:0;font:600 22px/1.2 var(--font-display);color:var(--ink)">${esc(st.name)}</h2>
        <span style="margin-left:auto;padding:4px 10px;border-radius:999px;font:500 11px/1 var(--font-mono);background:${sc.bg};color:${sc.fg};border:1px solid ${sc.border};">${sc.label}</span>
      </div>
      <p style="margin:0 0 16px;font:400 13px/1.5 var(--font-body);color:var(--ink-secondary)">${esc(st.sub)}</p>
      ${this.frozen ? '<p style="margin:0 0 10px;padding:8px;border-radius:6px;background:rgba(143,59,46,.08);color:var(--danger);font:400 11px/1.5 var(--font-body)">⚠ Pipeline frozen — no runs advance.</p>' : ''}
      <dl style="display:grid;grid-template-columns:auto 1fr;gap:8px 16px;font-size:13px;">
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Station</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-body);color:var(--ink)">${esc(st.name)}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Runs in station</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-mono);color:var(--ink)">${count}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Pipeline state</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-body);color:var(--ink)">${this.frozen ? 'FROZEN' : 'Flowing'}</dd>
      </dl>
      <p style="margin:16px 0 8px;font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Recent runs</p>
      ${runs.length ? runs.map(x => `<div style="display:flex;gap:12px;padding:6px 0;border-bottom:1px solid var(--border-secondary);"><span style="font:400 12px/1.5 var(--font-mono);color:var(--ink-secondary)">#${esc(x.id)}</span><span style="font:400 12px/1.5 var(--font-body);color:var(--ink)">${esc(x.app_name || '?')}</span><span style="font:400 12px/1.5 var(--font-mono);color:var(--ink-secondary)">${esc(x.status)}${x.outcome ? ' · ' + esc(x.outcome) : ''}</span></div>`).join('') : '<p style="margin:0;font:400 12px/1.5 var(--font-body);color:var(--ink-muted)">No runs in current snapshot.</p>'}
    `;
  }

  animateCameraTo(pos, target) {
    this.tw = {
      t: 0, dur: this.reduce ? 0.01 : 1.2,
      fp: this.camera.position.clone(), ft: this.controls.target.clone(),
      tp: pos, tt: target
    };
  }

  select(room) {
    if (this.selected?.helper) this.selected.helper.visible = false;
    this.selected = room;
    if (room?.helper) room.helper.visible = true;
    this.renderDetail();
  }

  /* ───────────────────────── Label Manager Init ───────────────────────── */

  initLabelManager() {
    this.labelManager = new LabelManager(this.scene, this.camera, this.renderer);

    this.rooms.forEach(r => {
      this.labelManager.createRoomLabel(r);
      r.g.userData.roomRef = r;
    });
  }

  /* ───────────────────────── Detail Panel ───────────────────────── */

  renderDetail() {
    const detailEl = document.getElementById('detail');
    if (!detailEl) return;

    if (!this.selected) {
      detailEl.innerHTML = `
        <p style="margin:0 0 8px;font:400 20px/1.2 var(--font-display);color:var(--ink)">Select a room</p>
        <p style="margin:0;font:400 12px/1.5 var(--font-body);color:var(--ink-muted)">
          ${this.offline ? 'Daemon offline — no live data.' : 'Click a room to inspect. U: underground · P: pipeline · F: flow · 1-6: stations'}
        </p>`;
      return;
    }

    const r = this.selected;
    const i = r.info;
    const s = r.status;
    const runs = (this.snapshot && this.snapshot.runs || [])
      .filter(x => (x.plugin_results && JSON.stringify(x.plugin_results).includes(r.def.name)) || x.app_name === r.def.name)
      .slice(0, 4);

    const esc = str => String(str || '').replace(/[&<>"']/g, c => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' }[c]));

    const statusColors = {
      ok: { bg: 'var(--success-soft)', fg: 'var(--accent-success)', border: 'var(--success-border)', label: 'Operational' },
      warn: { bg: 'var(--warning-soft)', fg: 'var(--accent-secondary)', border: 'var(--warning-border)', label: 'Degraded' },
      bad: { bg: 'var(--danger-soft)', fg: 'var(--accent-danger)', border: 'var(--danger-border)', label: 'Outage' },
      dark: { bg: 'var(--bg-secondary)', fg: 'var(--fg-muted)', border: 'var(--border-secondary)', label: 'No Data' },
    };
    const sc = statusColors[s];

    detailEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
        <span style="width:10px;height:10px;border-radius:50%;background:${sc.fg};box-shadow:0 0 8px ${sc.fg}40;"></span>
        <h2 style="margin:0;font:600 22px/1.2 var(--font-display);color:var(--ink)">${esc(r.def.name)}</h2>
        <span style="margin-left:auto;padding:4px 10px;border-radius:999px;font:500 11px/1 var(--font-mono);background:${sc.bg};color:${sc.fg};border:1px solid ${sc.border};">${sc.label}</span>
      </div>
      <p style="margin:0 0 16px;font:400 13px/1.5 var(--font-body);color:var(--ink-secondary)">${r.typeInfo.emoji || ''} ${esc(r.def.desk)} · ${esc(r.typeInfo.label)}</p>
      ${this.offline ? '<p style="margin:0 0 10px;padding:8px;border-radius:6px;background:rgba(143,59,46,.08);color:var(--danger);font:400 11px/1.5 var(--font-body)">Daemon offline — last known state.</p>' : ''}
      <dl style="display:grid;grid-template-columns:auto 1fr;gap:8px 16px;font-size:13px;">
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Type</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-body);color:var(--ink)">${r.typeInfo.emoji || ''} ${esc(r.typeInfo.label)}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Description</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-body);color:var(--ink-secondary)">${esc(r.typeInfo.description)}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Light</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-mono);color:var(--ink)">${i ? esc(String(i.raw || s)) : s === 'dark' ? 'no recent check' : esc(s)}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Endpoint</dt>
        <dd style="margin:0"><a href="${esc((i && i.url) || r.def.url)}" target="_blank" rel="noopener" style="color:var(--accent-primary);text-decoration:none;font:400 13px/1.5 var(--font-mono)">${esc((i && i.url) || r.def.url)}</a></dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Last check</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-mono);color:var(--ink)">${i && i.at ? esc(new Date(i.at).toLocaleString()) : '—'}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Response</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-mono);color:var(--ink)">${i && i.latency != null ? esc(Math.round(i.latency)) + ' ms' : '—'}</dd>
        <dt style="font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Plugin</dt>
        <dd style="margin:0;font:400 13px/1.5 var(--font-mono);color:var(--ink)">${i ? esc(i.check || '—') : '—'}</dd>
      </dl>
      <p style="margin:16px 0 8px;font:500 11px/1 var(--font-mono);color:var(--ink-muted);text-transform:uppercase;letter-spacing:.05em">Recent runs</p>
      ${runs.length ? runs.map(x => `<div style="display:flex;gap:12px;padding:6px 0;border-bottom:1px solid var(--border-secondary);"><span style="font:400 12px/1.5 var(--font-mono);color:var(--ink-secondary)">#${esc(x.id)}</span><span style="font:400 12px/1.5 var(--font-body);color:var(--ink)">${esc(x.status)}${x.outcome ? ' · ' + esc(x.outcome) : ''}</span></div>`).join('') : '<p style="margin:0;font:400 12px/1.5 var(--font-body);color:var(--ink-muted)">No runs in current snapshot.</p>'}
    `;
  }

  /* ───────────────────────── State Application ───────────────────────── */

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

      this.labelManager?.updateLabel(r.def.id, r.status);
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
      this.labelManager?.updateLabel(r.def.id, 'dark');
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

  /* ───────────────────────── Quality Tiers ───────────────────────── */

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
    this.composer.setSize(cssW, cssH);

    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();

    const sh = T.shadow > 0;
    this.renderer.shadowMap.enabled = sh;
    this.keyLight.castShadow = sh;
    if (this.bloomPass) this.bloomPass.enabled = sh && !this.reduce;
    if (sh) {
      this.keyLight.shadow.mapSize.set(T.shadow, T.shadow);
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
    }

    this.scene.traverse(o => {
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m && typeof m === 'object' && typeof m.needsUpdate !== 'undefined') m.needsUpdate = true;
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
    const target = m === 'top' ? new THREE.Vector3(0, 0, 60) : (r ? r.position.clone() : new THREE.Vector3(0, 0, 60));
    const pos = m === 'top' ? new THREE.Vector3(0.01, 200, 0.01) :
      (r ? new THREE.Vector3(r.position.x + 34, 38, r.position.z + 38) : new THREE.Vector3(104, 90, 120));

    this.controls.autoRotate = false;
    this.controls.enabled = false;
    this.tw = { t: 0, dur: this.reduce ? 0.01 : 1.3, fp: this.camera.position.clone(), ft: this.controls.target.clone(), tp: pos, tt: target };
  }

  /* ───────────────────────── Animation Loop ───────────────────────── */

  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());

    const dt = Math.min(0.05, this.clock.getDelta());

    // Camera transition
    if (this.tw) {
      this.tw.t += dt;
      const k = this.tw.t < this.tw.dur ? (this.tw.t < this.tw.dur * 0.5 ?
        4 * Math.pow(this.tw.t / this.tw.dur, 3) : 1 - Math.pow(-2 * this.tw.t / this.tw.dur + 2, 3) / 2) : 1;
      this.camera.position.lerpVectors(this.tw.fp, this.tw.tp, k);
      this.controls.target.lerpVectors(this.tw.ft, this.tw.tt, k);
      this.camera.lookAt(this.controls.target);
      if (this.tw.t >= this.tw.dur) {
        this.tw = null;
        if (this.mode === 'orbit') this.controls.enabled = true;
      }
    } else {
      this.controls.update();
    }

    // Animations
    if (!this.reduce && this.snapshot) {
      const t = performance.now() / 1000;

      // Room LED pulsing
      this.rooms.forEach(r => {
        if (r.status === 'warn' || r.status === 'bad') {
          r.ledMat.emissiveIntensity = (r.status === 'bad' ? 2.7 : 2.1) + 0.6 * (0.5 + 0.5 * Math.sin(t * 3 + r.g.position.x));
        }
        // Blinkenlights
        r.g.traverse(child => {
          if (child.userData?.blink) {
            const pulse = Math.sin(t * 4 + child.userData.phase) * 0.5 + 0.5;
            child.material.emissiveIntensity = 0.6 + pulse * 0.8;
          }
        });
        // Screen emissive sync
        if (r.screenMat) {
          r.screenMat.emissiveIntensity = 0.3 + (r.status === 'ok' ? 0.15 : 0) * Math.sin(t * 2);
        }
      });

      // Underground valve pulses
      if (this.underground) {
        this.underground.traverse(child => {
          if (child.userData?.pulse) {
            const pulse = Math.sin(t * 2 + child.userData.phase) * 0.5 + 0.5;
            if (child.material.emissive) {
              child.material.emissiveIntensity = 0.15 + pulse * 0.35;
            }
          }
        });
      }

      // Narad butler idle animation
      if (this.naradButler) {
        this.naradButler.rotation.y = Math.PI + Math.sin(t * 0.5) * 0.08;
        this.naradButler.position.y = 1.8 + Math.sin(t * 1.6) * 0.03;
        // Butler cube
        this.naradButler.traverse(c => {
          if (c.userData?.butlerCube) {
            c.rotation.y = t * 0.3;
            c.rotation.x = t * 0.2;
          }
        });
      }

      // Flow packets
      if (this.flowVisible) {
        this.flows.forEach(f => {
          f.phase = (f.phase + dt * 0.16) % 1;
          f.pkt.position.copy(f.curve.getPoint(f.phase));
        });
      }

      // Pipeline particles
      this.updatePipeline(dt);
    }

    // Label fade
    this.labelManager?.update(dt);

    // Render
    if (this.composer && this.bloomPass?.enabled && this.camera && this.scene && this.renderer) {
      this.composer.render();
    } else if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }

    // Readout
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
    this.composer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.applyTier(this.curTier);
  }

  /* ───────────────────────── Public API ───────────────────────── */

  setFloor(floorKey) { /* single floor */ }
  getActiveFloor() { return null; }
  onFloorSelect(callback) { this.onFloorSelect = callback; }
  onReadoutUpdate(callback) { this.onReadoutUpdate = callback; }

  dispose() {
    if (this.animationId) cancelAnimationFrame(this.animationId);

    this.labelManager?.dispose();
    this.renderer.dispose();
    this.composer?.dispose();

    this.scene?.traverse(obj => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) if (m && typeof m.dispose === 'function') m.dispose();
      }
    });
  }
}

/* ───────────────────────── Helpers ───────────────────────── */

const LIGHT_COLOR = {
  ok: LIN(PALETTE.green),
  warn: LIN(PALETTE.amber),
  bad: LIN(PALETTE.danger),
  dark: LIN(0xb9b6ad),
};
const LIGHT_TEXT = {
  ok: 'OPERATIONAL',
  warn: 'DEGRADED',
  bad: 'OUTAGE',
  dark: 'NO DATA',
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

const TIERS = {
  low: { label: 'LOW', pr: () => 1, shadow: 0 },
  medium: { label: 'MED', pr: (w, h, d) => Math.min(d, 1.5), shadow: 1024 },
  high: { label: 'HIGH', pr: (w, h, d) => Math.min(d, 2), shadow: 2048 },
  ultra: { label: 'ULTRA', pr: (w, h, d) => Math.min(d * 1.5, 3), shadow: 4096 },
  '8k': { label: '8K', pr: (w, h) => Math.min(7680 / w, 4320 / h), shadow: 4096 },
};

export default ThreeTower;