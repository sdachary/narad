/**
 * AcharyLab Datacenter — Voxel 3D Infrastructure
 * Stylized voxel datacenter with animated utility flows, detailed rooms, Narad butler
 * Three.js + vanilla ES modules via importmap
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ACESFilmicToneMapping, LinearSRGBColorSpace } from 'three';

// ═══════════════════════════════════════════════════════════════
// DATA MODEL — Detailed infrastructure topology
// ═══════════════════════════════════════════════════════════════

const FLOORS = [
  {
    id: 'oradb',
    label: 'DATA TIER',
    subtitle: 'oradb · 140.245.227.176',
    color: 0x3b82f6,
    y: 0,
    height: 3.5,
    rooms: [
      { id: 'pg', name: 'PostgreSQL 16', type: 'database', icon: '🗄️', pos: [-3, 0, -2], size: [1.8, 2.5, 1.8], color: 0x2563eb, details: 'Primary DB · 16.4 · 2.1TB · 99.99%' },
      { id: 'replica', name: 'PG Replica', type: 'database', icon: '🗄️', pos: [-1, 0, -2], size: [1.5, 2.5, 1.5], color: 0x3b82f6, details: 'Hot standby · Async replication · 12ms lag' },
      { id: 'pgpool', name: 'PgBouncer', type: 'proxy', icon: '🔀', pos: [1, 0, -2], size: [1.2, 2, 1.2], color: 0x06b6d4, details: 'Connection pool · 500 max · 98% hit' },
      { id: 'redis', name: 'Redis Cluster', type: 'cache', icon: '⚡', pos: [3, 0, -2], size: [1.8, 2.5, 1.8], color: 0xdc2626, details: '6 shards · 48GB · 1.2M ops/s' },
      { id: 'postgrest', name: 'PostgREST', type: 'api', icon: '🌐', pos: [-3, 0, 0], size: [1.5, 2, 1.5], color: 0x059669, details: 'Auto REST · 12k req/s · JWT auth' },
      { id: 'auth', name: 'Better-Auth', type: 'auth', icon: '🔐', pos: [-1, 0, 0], size: [1.5, 2, 1.5], color: 0x7c3aed, details: 'OIDC · Passkeys · 45k users' },
      { id: 'mail', name: 'Mail Relay', type: 'service', icon: '📧', pos: [1, 0, 0], size: [1.2, 2, 1.2], color: 0xf59e0b, details: 'Postfix · DKIM · 8.2k/day' },
      { id: 'sampada', name: 'Sampada API', type: 'app', icon: '📦', pos: [3, 0, 0], size: [1.8, 2.5, 1.8], color: 0x22c55e, details: 'Inventory · Go 1.22 · 3 pods' },
      { id: 'bepara', name: 'Bepara API', type: 'api', icon: '🔌', pos: [-3, 0, 2], size: [1.5, 2, 1.5], color: 0x0d9488, details: 'Payments · Rust · 99.995%' },
      { id: 'sadhan', name: 'Sadhan Server', type: 'app', icon: '🛠️', pos: [-1, 0, 2], size: [1.5, 2, 1.5], color: 0x6366f1, details: 'Workflows · Python 3.12 · Celery' },
      { id: 'gatus', name: 'Gatus Monitor', type: 'monitoring', icon: '📊', pos: [1, 0, 2], size: [1.2, 2, 1.2], color: 0xeab308, details: 'Health checks · 142 endpoints · 30s' },
      { id: 'backup', name: 'Barman Backup', type: 'storage', icon: '💾', pos: [3, 0, 2], size: [1.5, 2.5, 1.5], color: 0x64748b, details: 'WAL-G · S3 · 4hr RPO · 15min RTO' },
    ],
    connections: [
      { from: 'pg', to: 'replica', type: 'replication', color: 0x3b82f6 },
      { from: 'pg', to: 'pgpool', type: 'proxy', color: 0x06b6d4 },
      { from: 'pgpool', to: 'postgrest', type: 'api', color: 0x059669 },
      { from: 'pg', to: 'backup', type: 'backup', color: 0x64748b },
      { from: 'redis', to: 'sampada', type: 'cache', color: 0xdc2626 },
      { from: 'auth', to: 'postgrest', type: 'auth', color: 0x7c3aed },
    ]
  },
  {
    id: 'oradev',
    label: 'AI TIER',
    subtitle: 'oradev · 68.233.97.153',
    color: 0x7c3aed,
    y: 4.5,
    height: 3.5,
    rooms: [
      { id: 'mcp', name: 'MCP Hub', type: 'ai', icon: '🧠', pos: [-3, 0, -2], size: [2, 2.8, 2], color: 0xf59e0b, details: 'Model Context · 12 servers · SSE+stdio' },
      { id: 'ttyd', name: 'ttyd Terminal', type: 'terminal', icon: '💻', pos: [-1, 0, -2], size: [1.5, 2.2, 1.5], color: 0x22c55e, details: 'Web SSH · 50 sessions · TLS' },
      { id: 'pihole', name: 'Pi-hole', type: 'dns', icon: '🕳️', pos: [1, 0, -2], size: [1.3, 2, 1.3], color: 0x3498db, details: 'Ad blocking · 1.2M domains · 87% hit' },
      { id: 'unbound', name: 'Unbound DNS', type: 'dns', icon: '🔍', pos: [3, 0, -2], size: [1.3, 2, 1.3], color: 0xa78bfa, details: 'Recursive · DNSSEC · 45k qps' },
      { id: 'tailscale', name: 'Tailscale', type: 'network', icon: '🔗', pos: [-3, 0, 0], size: [1.5, 2.2, 1.5], color: 0x059669, details: 'Mesh VPN · DERP relay · 34 nodes' },
      { id: 'fail2ban', name: 'fail2ban', type: 'security', icon: '🛡️', pos: [-1, 0, 0], size: [1.3, 2, 1.3], color: 0x94a3b8, details: 'IDPS · 23 jails · 1.2k bans/day' },
      { id: 'stepca', name: 'step-ca', type: 'security', icon: '📜', pos: [1, 0, 0], size: [1.3, 2, 1.3], color: 0x16a34a, details: 'PKI · ACME · 2.4k certs · mTLS' },
      { id: 'coturn', name: 'coturn', type: 'network', icon: '🔄', pos: [3, 0, 0], size: [1.3, 2, 1.3], color: 0xf97316, details: 'STUN/TURN · WebRTC · 890 peers' },
      { id: 'ollama', name: 'Ollama', type: 'ai', icon: '🦙', pos: [-3, 0, 2], size: [2, 2.8, 2], color: 0x8b5cf6, details: 'Local LLM · Llama 3.1 70B · 4-bit' },
      { id: 'vllm', name: 'vLLM', type: 'ai', icon: '⚡', pos: [-1, 0, 2], size: [1.8, 2.5, 1.8], color: 0xa855f7, details: 'OpenAI API · PagedAttention · 2x A100' },
      { id: 'whisper', name: 'Whisper API', type: 'ai', icon: '🎙️', pos: [1, 0, 2], size: [1.3, 2, 1.3], color: 0x06b6d4, details: 'STT · large-v3 · 12 langs · RTF 0.3' },
      { id: 'embedding', name: 'Embeddings', type: 'ai', icon: '🔢', pos: [3, 0, 2], size: [1.3, 2, 1.3], color: 0x22c55e, details: 'BGE-M3 · 1024 dim · 5k tok/s' },
    ],
    connections: [
      { from: 'mcp', to: 'ollama', type: 'inference', color: 0x8b5cf6 },
      { from: 'mcp', to: 'vllm', type: 'inference', color: 0xa855f7 },
      { from: 'mcp', to: 'embedding', type: 'embedding', color: 0x22c55e },
      { from: 'tailscale', to: 'coturn', type: 'nat', color: 0xf97316 },
      { from: 'stepca', to: 'tailscale', type: 'cert', color: 0x16a34a },
    ]
  },
  {
    id: 'cloudflare',
    label: 'EDGE TIER',
    subtitle: 'Cloudflare Pages · 10 apps',
    color: 0xf38020,
    y: 9,
    height: 3.5,
    rooms: [
      { id: 'chitra', name: 'Chitragupta', type: 'app', icon: '📝', pos: [-3.5, 0, -2.5], size: [1.4, 2.2, 1.4], color: 0xf97316, details: 'Ledger · Next.js · Edge · 12k DAU' },
      { id: 'bepara', name: 'Bepara', type: 'app', icon: '💳', pos: [-1.5, 0, -2.5], size: [1.4, 2.2, 1.4], color: 0x3b82f6, details: 'Payments · React · Edge · 99.99%' },
      { id: 'udhyam', name: 'Udhyam', type: 'app', icon: '🏢', pos: [0.5, 0, -2.5], size: [1.4, 2.2, 1.4], color: 0xeab308, details: 'MSME · Astro · Edge · 8.4k users' },
      { id: 'sampada', name: 'Sampada', type: 'app', icon: '📦', pos: [2.5, 0, -2.5], size: [1.4, 2.2, 1.4], color: 0xa855f7, details: 'Inventory · Svelte · Edge · 3.2k SKU' },
      { id: 'sadhan', name: 'Sadhan', type: 'app', icon: '🛠️', pos: [-3.5, 0, -0.5], size: [1.4, 2.2, 1.4], color: 0x6366f1, details: 'Workflows · SolidJS · Edge · 450 runs/day' },
      { id: 'vishwa', name: 'Vishwakarma', type: 'app', icon: '🏗️', pos: [-1.5, 0, -0.5], size: [1.4, 2.2, 1.4], color: 0x0d9488, details: 'Projects · Vue · Edge · 1.8k projects' },
      { id: 'darpan', name: 'Darpan', type: 'app', icon: '📊', pos: [0.5, 0, -0.5], size: [1.4, 2.2, 1.4], color: 0xef4444, details: 'Analytics · Qwik · Edge · 2.1M events/day' },
      { id: 'prayog', name: 'Prayog', type: 'app', icon: '🧪', pos: [2.5, 0, -0.5], size: [1.4, 2.2, 1.4], color: 0x06b6d4, details: 'Experiments · HTMX · Edge · 340 tests' },
      { id: 'portfolio', name: 'Portfolio', type: 'app', icon: '🎨', pos: [-1.5, 0, 1.5], size: [1.4, 2.2, 1.4], color: 0x1a1a14, details: 'Showcase · Astro · Static · 45k views' },
      { id: 'narad', name: 'Narad', type: 'app', icon: '🤖', pos: [0.5, 0, 1.5], size: [1.4, 2.2, 1.4], color: 0xc17f59, details: 'Ops bot · This shell · WebSocket · Live' },
    ],
    connections: [
      { from: 'chitra', to: 'bepara', type: 'api', color: 0x3b82f6 },
      { from: 'udhyam', to: 'sampada', type: 'sync', color: 0xeab308 },
      { from: 'sadhan', to: 'vishwa', type: 'workflow', color: 0x6366f1 },
      { from: 'darpan', to: 'prayog', type: 'events', color: 0x06b6d4 },
      { from: 'narad', to: 'chitra', type: 'monitor', color: 0xf97316 },
    ]
  },
  {
    id: 'external',
    label: 'EXTERNAL DEPENDENCIES',
    subtitle: 'Rooftop · Internet-facing',
    color: 0x64748b,
    y: 13.5,
    height: 2.5,
    rooms: [
      { id: 'github', name: 'GitHub', type: 'scm', icon: '🐙', pos: [-2.5, 0, 0], size: [2, 2, 2], color: 0x181717, details: 'Source · Actions · Packages · 42 repos' },
      { id: 'notion', name: 'Notion', type: 'saas', icon: '📄', pos: [0, 0, 0], size: [2, 2, 2], color: 0x000000, details: 'Wiki · Tasks · ACHA DB · 1.2k pages' },
      { id: 'cloudflare_api', name: 'Cloudflare API', type: 'api', icon: '☁️', pos: [2.5, 0, 0], size: [2, 2, 2], color: 0xf38020, details: 'DNS · Pages · Workers · 10 zones' },
      { id: 'dockerhub', name: 'Docker Hub', type: 'registry', icon: '🐳', pos: [-2.5, 0, 2], size: [2, 2, 2], color: 0x2496ed, details: 'Images · 230 · 45GB · Autobuild' },
      { id: 'pypi', name: 'PyPI', type: 'registry', icon: '📦', pos: [0, 0, 2], size: [2, 2, 2], color: 0x3775a9, details: 'Packages · 87 private · Trusted pub' },
      { id: 'npm', name: 'npm', type: 'registry', icon: '📦', pos: [2.5, 0, 2], size: [2, 2, 2], color: 0xcb3837, details: 'Packages · 156 · Workspaces · 2FA' },
    ],
    connections: [
      { from: 'github', to: 'cloudflare_api', type: 'deploy', color: 0xf38020 },
      { from: 'github', to: 'dockerhub', type: 'build', color: 0x2496ed },
      { from: 'dockerhub', to: 'cloudflare_api', type: 'deploy', color: 0xf38020 },
    ]
  }
];

const UTILITY_RISERS = [
  { id: 'power', name: 'POWER', color: 0xff6b35, emoji: '⚡', pos: [-5.5, 0, -5.5], desc: 'Compute · 42kW · UPS · PDU', flowColor: 0xffaa00 },
  { id: 'water', name: 'COOLING', color: 0x2196f3, emoji: '💧', pos: [5.5, 0, -5.5], desc: 'Chilled water · 18°C · 450 L/min', flowColor: 0x00ffff },
  { id: 'fiber', name: 'FIBER', color: 0xffeb3b, emoji: '🌐', pos: [5.5, 0, 5.5], desc: 'Dark fiber · 100Gbps · DWDM · 4λ', flowColor: 0xffff00 },
  { id: 'data', name: 'DATA', color: 0x00e5ff, emoji: '📡', pos: [-5.5, 0, 5.5], desc: 'API mesh · gRPC/REST · 2.4M req/min', flowColor: 0x00ffff },
];

// ═══════════════════════════════════════════════════════════════
// VOXEL BUILDER — Creates detailed voxel rooms
// ═══════════════════════════════════════════════════════════════

class VoxelBuilder {
  static createRoom(room, floorY) {
    const group = new THREE.Group();
    group.name = `Room-${room.id}`;
    group.userData = { room, floorY };

    const [w, h, d] = room.size;
    const [x, , z] = room.pos;
    const y = floorY + h / 2;

    // Room base (raised floor)
    const baseGeo = new THREE.BoxGeometry(w + 0.2, 0.3, d + 0.2);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0xe8e6df,
      roughness: 0.8,
      metalness: 0.1
    });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(x, floorY + 0.15, z);
    base.receiveShadow = true;
    group.add(base);

    // Server rack / equipment body
    const rackGeo = new THREE.BoxGeometry(w, h * 0.85, d);
    const rackMat = new THREE.MeshStandardMaterial({
      color: room.color,
      roughness: 0.35,
      metalness: 0.4
    });
    const rack = new THREE.Mesh(rackGeo, rackMat);
    rack.position.set(x, floorY + 0.3 + h * 0.425, z);
    rack.castShadow = true;
    rack.receiveShadow = true;
    group.add(rack);

    // Front panel details
    this.addFrontPanel(group, room, x, floorY + 0.3, z + d / 2 + 0.02, w, h * 0.85);
    
    // Top indicator lights
    this.addStatusLights(group, room, x, floorY + 0.3 + h * 0.85, z, w, d);
    
    // Blinkenlights on front
    this.addBlinkenlights(group, room, x, floorY + 0.5, z + d / 2 + 0.03, w, h * 0.75);
    
    // Cable trays above
    this.addCableTray(group, x, floorY + 0.3 + h * 0.85 + 0.15, z, w, d);

    // Room label (DOM)
    const labelDiv = document.createElement('div');
    labelDiv.className = 'voxel-room-label';
    labelDiv.innerHTML = `<strong>${room.icon} ${room.name}</strong><br><small>${room.details}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 11px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.95); padding: 6px 10px;
      border-radius: 6px; border: 1px solid #d0cec6;
      box-shadow: 0 4px 16px rgba(0,0,0,0.1);
      white-space: nowrap; opacity: 0; transition: opacity 0.2s;
      z-index: 10;
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(x, floorY + h / 2 + 0.8, z);

    return group;
  }

  static addFrontPanel(group, room, x, y, z, w, h) {
    const panelGeo = new THREE.PlaneGeometry(w * 0.9, h * 0.9);
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a14,
      roughness: 0.2,
      metalness: 0.6,
      side: THREE.DoubleSide
    });
    const panel = new THREE.Mesh(panelGeo, panelMat);
    panel.position.set(x, y + h / 2, z);
    panel.rotation.y = Math.PI;
    group.add(panel);

    // Port indicators
    for (let i = 0; i < 4; i++) {
      const portGeo = new THREE.BoxGeometry(0.12, 0.08, 0.04);
      const portMat = new THREE.MeshStandardMaterial({ 
        color: 0x3b82f6, 
        emissive: 0x3b82f6, 
        emissiveIntensity: 0.8,
        roughness: 0.1 
      });
      for (let j = 0; j < 3; j++) {
        const port = new THREE.Mesh(portGeo, portMat.clone());
        port.position.set(x - w * 0.35 + j * 0.25, y + h * 0.35 - i * 0.2, z + 0.03);
        group.add(port);
        port.userData = { blink: true, baseColor: 0x3b82f6, phase: i * 0.5 + j * 0.2 };
      }
    }
  }

  static addStatusLights(group, room, x, y, z, w, d) {
    for (let i = 0; i < 3; i++) {
      const lightGeo = new THREE.SphereGeometry(0.06, 8, 8);
      const lightMat = new THREE.MeshBasicMaterial({ 
        color: 0x30a46c,
        transparent: true,
        opacity: 1
      });
      const light = new THREE.Mesh(lightGeo, lightMat);
      light.position.set(x - w * 0.3 + i * 0.3, y + 0.1, z);
      group.add(light);
      light.userData = { isStatusLight: true, phase: i * 1.2 };
    }
  }

  static addBlinkenlights(group, room, x, y, z, w, h) {
    const rows = 8;
    const cols = 4;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const lightGeo = new THREE.BoxGeometry(0.08, 0.04, 0.02);
        const lightMat = new THREE.MeshBasicMaterial({
          color: room.color,
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide
        });
        const light = new THREE.Mesh(lightGeo, lightMat.clone());
        light.position.set(x - w * 0.4 + col * 0.25, y + h * 0.1 + row * (h * 0.8 / rows), z);
        group.add(light);
        light.userData = { blink: true, baseColor: room.color, row, col, phase: row * 0.3 + col * 0.1 };
      }
    }
  }

  static addCableTray(group, x, y, z, w, d) {
    const trayGeo = new THREE.BoxGeometry(w + 0.4, 0.15, d + 0.4);
    const trayMat = new THREE.MeshStandardMaterial({
      color: 0xb8b6ae,
      roughness: 0.7,
      metalness: 0.2
    });
    const tray = new THREE.Mesh(trayGeo, trayMat);
    tray.position.set(x, y, z);
    tray.receiveShadow = true;
    group.add(tray);

    // Cable bundles
    for (let i = 0; i < 6; i++) {
      const cableGeo = new THREE.CylinderGeometry(0.04, 0.04, d + 0.6, 6);
      const cableMat = new THREE.MeshStandardMaterial({ 
        color: [0x1a1a14, 0x3b82f6, 0xff6b35, 0x2196f3, 0xffeb3b, 0x30a46c][i],
        roughness: 0.6
      });
      const cable = new THREE.Mesh(cableGeo, cableMat);
      cable.rotation.x = Math.PI / 2;
      cable.position.set(x - w * 0.3 + i * 0.12, y + 0.08, z);
      group.add(cable);
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// PARTICLE FLOW SYSTEM — Animated utility flows
// ═══════════════════════════════════════════════════════════════

class FlowParticles {
  constructor(scene, riser, floorY, floorHeight, numFloors) {
    this.scene = scene;
    this.riser = riser;
    this.particles = [];
    this.geometry = new THREE.BufferGeometry();
    this.material = new THREE.PointsMaterial({
      size: 0.08,
      color: riser.flowColor,
      transparent: true,
      opacity: 0.8,
      vertexColors: true,
      sizeAttenuation: true
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.scene.add(this.points);
    
    this.numFloors = numFloors;
    this.floorHeight = floorHeight;
    this.baseY = floorY;
    this.pos = riser.pos;
    this.initParticles(200);
  }

  initParticles(count) {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const velocities = new Float32Array(count);
    const phases = new Float32Array(count);
    
    for (let i = 0; i < count; i++) {
      const floor = Math.floor(Math.random() * this.numFloors);
      const y = this.baseY + floor * this.floorHeight + Math.random() * this.floorHeight * 0.8;
      
      positions[i * 3] = this.pos[0] + (Math.random() - 0.5) * 0.3;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = this.pos[1] + (Math.random() - 0.5) * 0.3;
      
      const color = new THREE.Color(this.riser.flowColor);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
      
      sizes[i] = 0.05 + Math.random() * 0.06;
      velocities[i] = 0.5 + Math.random() * 1.5;
      phases[i] = Math.random() * Math.PI * 2;
    }
    
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    
    this.velocities = velocities;
    this.phases = phases;
    this.count = count;
  }

  update(dt, time) {
    const positions = this.geometry.attributes.position.array;
    
    for (let i = 0; i < this.count; i++) {
      const y = positions[i * 3 + 1];
      positions[i * 3 + 1] += this.velocities[i] * dt * 0.8;
      
      // Wobble
      positions[i * 3] = this.pos[0] + Math.sin(time * 3 + this.phases[i]) * 0.12;
      positions[i * 3 + 2] = this.pos[1] + Math.cos(time * 3 + this.phases[i]) * 0.12;
      
      // Loop back to bottom
      if (y > this.baseY + this.numFloors * this.floorHeight) {
        positions[i * 3 + 1] = this.baseY + Math.random() * 0.5;
        this.velocities[i] = 0.5 + Math.random() * 1.5;
      }
    }
    
    this.geometry.attributes.position.needsUpdate = true;
    
    // Pulse opacity
    this.material.opacity = 0.5 + Math.sin(time * 2) * 0.3;
  }

  dispose() {
    this.scene.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ═══════════════════════════════════════════════════════════════
// NARAD BUTLER — Character avatar that patrols
// ═══════════════════════════════════════════════════════════════

class NaradButler {
  constructor(scene, floors) {
    this.scene = scene;
    this.floors = floors;
    this.mesh = this.createButler();
    this.scene.add(this.mesh);
    
    this.currentFloor = 0;
    this.targetFloor = 0;
    this.pathProgress = 0;
    this.state = 'idle'; // idle, walking, inspecting, talking
    this.inspectTarget = null;
    this.walkSpeed = 2.5;
    this.inspectTime = 0;
  }

  createButler() {
    const group = new THREE.Group();
    group.name = 'NaradButler';

    // Body - voxel butler
    const bodyGeo = new THREE.BoxGeometry(0.5, 1.2, 0.4);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xc17f59, // terracotta
      roughness: 0.4,
      metalness: 0.2
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.6;
    body.castShadow = true;
    group.add(body);

    // Head
    const headGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xf5f0e8,
      roughness: 0.8,
      metalness: 0.05
    });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.5;
    head.castShadow = true;
    group.add(head);

    // Eyes (LED)
    const eyeGeo = new THREE.BoxGeometry(0.08, 0.08, 0.02);
    const eyeMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      transparent: true,
      opacity: 1
    });
    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat.clone());
      eye.position.set(x, 1.52, 0.21);
      group.add(eye);
      eye.userData = { isEye: true };
    }

    // Antenna
    const antGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6);
    const antMat = new THREE.MeshStandardMaterial({ color: 0x5a534d });
    const antenna = new THREE.Mesh(antGeo, antMat);
    antenna.position.set(0.15, 1.8, 0);
    group.add(antenna);
    
    // Antenna tip
    const tipGeo = new THREE.SphereGeometry(0.04, 6, 6);
    const tipMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      emissive: 0x3b82f6,
      emissiveIntensity: 1
    });
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(0.15, 1.95, 0);
    group.add(tip);
    tip.userData = { isAntennaTip: true };

    // Tablet in hand
    const tabGeo = new THREE.BoxGeometry(0.3, 0.4, 0.05);
    const tabMat = new THREE.MeshStandardMaterial({ color: 0x1a1a14, roughness: 0.2 });
    const tablet = new THREE.Mesh(tabGeo, tabMat);
    tablet.position.set(0.4, 1.0, 0);
    tablet.rotation.y = -0.3;
    group.add(tablet);

    // Screen on tablet
    const screenGeo = new THREE.PlaneGeometry(0.26, 0.34);
    const screenMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    });
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.set(0.42, 1.0, 0.03);
    screen.rotation.y = -0.3;
    group.add(screen);
    screen.userData = { isScreen: true };

    // Label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'narad-label';
    labelDiv.innerHTML = '🤖 Narad Butler';
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #c17f59; font: 600 11px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.95); padding: 4px 8px;
      border-radius: 4px; border: 1px solid #c17f59;
      white-space: nowrap; opacity: 1; z-index: 20;
      text-shadow: 0 0 8px #c17f59;
    `;
    group.userData.label = labelDiv;
    group.userData.labelOffset = new THREE.Vector3(0, 2.2, 0);

    return group;
  }

  update(dt, time) {
    // Eye blink
    this.mesh.traverse(child => {
      if (child.userData.isEye) {
        child.scale.y = Math.sin(time * 8) > 0.95 ? 0.1 : 1;
      }
      if (child.userData.isAntennaTip) {
        child.material.emissiveIntensity = 0.5 + Math.sin(time * 4) * 0.5;
      }
      if (child.userData.isScreen) {
        child.material.opacity = 0.7 + Math.sin(time * 3) * 0.2;
      }
    });

    // State machine
    switch (this.state) {
      case 'idle':
        if (Math.random() < 0.002) {
          this.targetFloor = Math.floor(Math.random() * this.floors.length);
          this.state = 'walking';
        }
        break;
        
      case 'walking':
        this.moveToFloor(dt);
        break;
        
      case 'inspecting':
        this.inspectTime += dt;
        this.lookAtTarget();
        if (this.inspectTime > 5 + Math.random() * 5) {
          this.state = 'idle';
          this.inspectTime = 0;
        }
        break;
    }

    // Bobbing animation when idle
    if (this.state === 'idle') {
      this.mesh.position.y = Math.sin(time * 2) * 0.05;
    }

    // Update label position
    if (this.mesh.userData.label) {
      const pos = new THREE.Vector3();
      this.mesh.getWorldPosition(pos);
      pos.add(this.mesh.userData.labelOffset);
      this.updateLabel(pos);
    }
  }

  moveToFloor(dt) {
    const floor = this.floors[this.targetFloor];
    const targetX = 0;
    const targetZ = 6;
    const targetY = floor.y + floor.height / 2;
    
    const dx = targetX - this.mesh.position.x;
    const dz = targetZ - this.mesh.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    
    if (dist < 0.3) {
      this.mesh.position.x = targetX;
      this.mesh.position.z = targetZ;
      this.mesh.position.y = targetY;
      this.state = 'inspecting';
      this.inspectTarget = floor.rooms[Math.floor(Math.random() * floor.rooms.length)];
      this.inspectTime = 0;
    } else {
      const step = this.walkSpeed * dt;
      this.mesh.position.x += (dx / dist) * step;
      this.mesh.position.z += (dz / dist) * step;
      
      // Face movement direction
      const angle = Math.atan2(dx, dz);
      this.mesh.rotation.y = THREE.MathUtils.lerp(this.mesh.rotation.y, angle, 0.1);
      
      // Walk bob
      this.mesh.position.y = targetY + Math.sin(Date.now() * 0.01) * 0.08;
    }
  }

  lookAtTarget() {
    if (!this.inspectTarget) return;
    const target = new THREE.Vector3(
      this.inspectTarget.pos[0],
      this.floors[this.targetFloor].y + 1.5,
      this.inspectTarget.pos[1]
    );
    const dir = new THREE.Vector3().subVectors(target, this.mesh.position);
    dir.y = 0;
    if (dir.length() > 0.1) {
      const angle = Math.atan2(dir.x, dir.z);
      this.mesh.rotation.y = THREE.MathUtils.lerp(this.mesh.rotation.y, angle, 0.05);
    }
  }

  updateLabel(worldPos) {
    const vec = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = (vec.x + 1) / 2 * rect.width + rect.left;
    const y = (-vec.y + 1) / 2 * rect.height + rect.top;
    this.mesh.userData.label.style.left = `${x}px`;
    this.mesh.userData.label.style.top = `${y}px`;
    this.mesh.userData.label.style.transform = 'translate(-50%, -100%)';
  }

  setCameraAndRenderer(camera, renderer) {
    this.camera = camera;
    this.renderer = renderer;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    if (this.mesh.userData.label) this.mesh.userData.label.remove();
  }
}

// ═══════════════════════════════════════════════════════════════
// MAIN CLASS — ThreeTower / VoxelDatacenter
// ═══════════════════════════════════════════════════════════════

export class ThreeTower {
  constructor(options = {}) {
    this.container = options.container;
    this.onFloorSelect = options.onFloorSelect || (() => {});
    this.onReadoutUpdate = options.onReadoutUpdate || (() => {});
    this.width = options.width || this.container.clientWidth;
    this.height = options.height || this.container.clientHeight;
    
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.composer = null;
    this.ssaopass = null;
    this.bloomPass = null;
    
    this.floors = {};
    this.floorGroups = {};
    this.risers = {};
    this.flowParticles = {};
    this.connectionLines = [];
    
    this.activeFloor = null;
    this.hoveredRoom = null;
    this.hoveredFloor = null;
    this.selectedRoom = null;
    
    this.clock = new THREE.Clock();
    this.animationId = null;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    this.floorHeight = 4.5;
    this.baseY = 0;
    
    this.naradButler = null;
    
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    
    this.init();
  }
  
  async init() {
    this.createRenderer();
    this.createScene();
    this.createCamera();
    this.createControls();
    this.createLighting();
    this.buildDatacenter();
    this.createUtilityRisers();
    this.createConnectionLines();
    this.createNaradButler();
    this.createPostProcessing();
    this.setupEventListeners();
    this.animate();
    
    window.addEventListener('resize', () => this.onResize());
  }
  
  createRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.createCanvas(),
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
        logarithmicDepthBuffer: true
      });
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.1;
      this.renderer.outputColorSpace = LinearSRGBColorSpace;
      this.renderer.physicallyCorrectLights = true;
    } catch (e) {
      console.error('[ThreeTower] WebGLRenderer failed:', e);
      this.showError('WebGL not supported');
      return;
    }
  }
  
  createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;position:absolute;top:0;left:0;';
    this.container.appendChild(canvas);
    return canvas;
  }
  
  showError(message) {
    const div = document.createElement('div');
    div.style.cssText = `position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#faf8f4;color:#1a1a14;font:14px monospace;padding:24px;text-align:center;`;
    div.innerHTML = `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#c17f59" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg><p>${message}</p>`;
    this.container.appendChild(div);
  }
  
  createScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xfaf8f4);
    this.scene.fog = new THREE.FogExp2(0xfaf8f4, 0.008);
  }
  
  createCamera() {
    const aspect = this.width / this.height;
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 300);
    this.camera.position.set(25, 18, 25);
    this.camera.lookAt(0, 6, 0);
  }
  
  createControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.enablePan = true;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 80;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.minPolarAngle = 0.1;
    this.controls.target.set(0, 6, 0);
    this.controls.autoRotate = !this.reduceMotion;
    this.controls.autoRotateSpeed = 0.2;
  }
  
  createLighting() {
    // Key light - warm sun
    const sun = new THREE.DirectionalLight(0xfff8e7, 2.8);
    sun.position.set(40, 60, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 4096;
    sun.shadow.mapSize.height = 4096;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 150;
    sun.shadow.camera.left = -40;
    sun.shadow.camera.right = 40;
    sun.shadow.camera.top = 40;
    sun.shadow.camera.bottom = -40;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.sun = sun;
    
    // Fill light
    const fill = new THREE.DirectionalLight(0xe8e6df, 1.2);
    fill.position.set(-30, 30, -20);
    this.scene.add(fill);
    
    // Ambient
    const ambient = new THREE.AmbientLight(0xf5f0e8, 0.6);
    this.scene.add(ambient);
    
    // Hemisphere - sky/ground
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0xf0ebe0, 0.8);
    this.scene.add(hemi);
    
    // Accent lights per floor
    FLOORS.forEach((floor, i) => {
      const accent = new THREE.PointLight(floor.color, 30, 15, 2);
      accent.position.set(0, floor.y + floor.height / 2, 8);
      accent.castShadow = false;
      this.scene.add(accent);
    });
  }
  
  buildDatacenter() {
    const buildingGroup = new THREE.Group();
    buildingGroup.name = 'AcharyLabDatacenter';
    
    // Foundation
    this.createFoundation(buildingGroup);
    
    // Each floor
    FLOORS.forEach(floorData => {
      const floorGroup = new THREE.Group();
      floorGroup.name = `Floor-${floorData.id}`;
      floorGroup.userData = { floorData };
      
      // Floor slab
      this.createFloorSlab(floorGroup, floorData);
      
      // Rooms
      floorData.rooms.forEach(room => {
        const roomMesh = VoxelBuilder.createRoom(room, floorData.y);
        floorGroup.add(roomMesh);
        this.floors[room.id] = roomMesh;
        roomMesh.userData.floorId = floorData.id;
      });
      
      // Floor label
      this.addFloorLabel(floorGroup, floorData);
      
      floorGroup.position.y = floorData.y;
      this.floorGroups[floorData.id] = floorGroup;
      buildingGroup.add(floorGroup);
    });
    
    // Roof
    this.createRoof(buildingGroup);
    
    // Exterior stairs / elevator
    this.createExteriorCore(buildingGroup);
    
    this.scene.add(buildingGroup);
    this.buildingGroup = buildingGroup;
  }
  
  createFoundation(group) {
    const geo = new THREE.BoxGeometry(22, 1.5, 18);
    const mat = new THREE.MeshStandardMaterial({ 
      color: 0xd0cec6, 
      roughness: 0.85, 
      metalness: 0.05 
    });
    const foundation = new THREE.Mesh(geo, mat);
    foundation.position.y = -0.75;
    foundation.receiveShadow = true;
    group.add(foundation);
    
    // Footings
    const footingGeo = new THREE.CylinderGeometry(0.8, 1, 1.5, 10);
    const footingMat = new THREE.MeshStandardMaterial({ color: 0xb8b6ae, roughness: 0.8 });
    for (const x of [-10, 10]) {
      for (const z of [-8, 8]) {
        const footing = new THREE.Mesh(footingGeo, footingMat);
        footing.position.set(x, -1.5, z);
        group.add(footing);
      }
    }
  }
  
  createFloorSlab(group, floorData) {
    const slabGeo = new THREE.BoxGeometry(20, 0.4, 16);
    const slabMat = new THREE.MeshStandardMaterial({ 
      color: 0xf0eee8, 
      roughness: 0.8, 
      metalness: 0.05 
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.y = -0.2;
    slab.receiveShadow = true;
    slab.castShadow = true;
    group.add(slab);
    
    // Ceiling
    const ceilGeo = new THREE.BoxGeometry(20, 0.2, 16);
    const ceilMat = new THREE.MeshStandardMaterial({ 
      color: 0xfaf8f4, 
      roughness: 0.9 
    });
    const ceil = new THREE.Mesh(ceilGeo, ceilMat);
    ceil.position.y = floorData.height - 0.1;
    group.add(ceil);
    
    // Perimeter columns
    const colGeo = new THREE.CylinderGeometry(0.3, 0.3, floorData.height, 12);
    const colMat = new THREE.MeshStandardMaterial({ color: 0xc8c6bf, roughness: 0.3, metalness: 0.4 });
    for (const x of [-9.5, 9.5]) {
      for (const z of [-7.5, 7.5]) {
        const col = new THREE.Mesh(colGeo, colMat);
        col.position.set(x, floorData.height / 2, z);
        col.castShadow = true;
        group.add(col);
      }
    }
    
    // Curtain wall - glass panels
    this.createCurtainWall(group, floorData);
  }
  
  createCurtainWall(group, floorData) {
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(floorData.color).multiplyScalar(0.08),
      transmission: 0.94,
      thickness: 0.01,
      ior: 1.5,
      roughness: 0,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      side: THREE.DoubleSide
    });
    
    const mullionMat = new THREE.MeshStandardMaterial({
      color: 0xc8c6bf,
      roughness: 0.3,
      metalness: 0.5
    });
    
    const panelW = 2.2;
    const panelH = floorData.height - 0.6;
    const cols = 9;
    const startX = -9.5;
    const startZ = -7.5;
    
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < cols; i++) {
        const x = startX + i * panelW;
        let gx, gz, rotY;
        
        if (side === 0) { // front
          gx = x; gz = startZ; rotY = Math.PI;
        } else if (side === 1) { // back
          gx = -x; gz = -startZ; rotY = 0;
        } else if (side === 2) { // right
          gx = -startZ; gz = -x; rotY = -Math.PI / 2;
        } else { // left
          gx = startZ; gz = x; rotY = Math.PI / 2;
        }
        
        // Mullion
        const mullionGeo = new THREE.BoxGeometry(0.08, panelH, 0.1);
        const mullion = new THREE.Mesh(mullionGeo, mullionMat);
        mullion.position.set(gx, panelH / 2 + 0.3, gz);
        mullion.rotation.y = rotY;
        mullion.castShadow = true;
        group.add(mullion);
        
        // Glass
        const glassGeo = new THREE.PlaneGeometry(panelW * 0.9, panelH * 0.9);
        const glass = new THREE.Mesh(glassGeo, glassMat);
        glass.position.set(gx, panelH / 2 + 0.3, gz + (side < 2 ? 0.06 : -0.06) * (side === 0 ? 1 : -1));
        glass.rotation.y = rotY;
        group.add(glass);
      }
    }
  }
  
  addFloorLabel(group, floorData) {
    const labelDiv = document.createElement('div');
    labelDiv.className = 'floor-label-main';
    labelDiv.innerHTML = `<strong>${floorData.label}</strong><br><small>${floorData.subtitle}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #${floorData.color.toString(16).padStart(6, '0')};
      font: 600 13px "JetBrains Mono", monospace;
      text-align: right; text-shadow: 0 0 8px #${floorData.color.toString(16).padStart(6, '0')};
      background: rgba(250,248,244,0.9); padding: 8px 12px;
      border-radius: 8px; border: 1px solid #${floorData.color.toString(16).padStart(6, '0')};
      white-space: nowrap;
    `;
    group.userData.mainLabel = labelDiv;
    group.userData.labelPos = new THREE.Vector3(11, floorData.height / 2 + 0.5, 0);
  }
  
  createRoof(group) {
    const roofGroup = new THREE.Group();
    roofGroup.name = 'Roof';
    
    const slabGeo = new THREE.BoxGeometry(20.5, 0.5, 16.5);
    const slabMat = new THREE.MeshStandardMaterial({ 
      color: 0xe8e6df, 
      roughness: 0.8 
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.y = FLOORS[3].y - 0.25;
    roofGroup.add(slab);
    
    // Parapet
    const paraGeo = new THREE.BoxGeometry(20.5, 1.2, 0.3);
    const paraMat = new THREE.MeshStandardMaterial({ color: 0xd0cec6, roughness: 0.6 });
    for (const z of [-8.1, 8.1]) {
      const para = new THREE.Mesh(paraGeo, paraMat);
      para.position.set(0, FLOORS[3].y + 0.35, z);
      roofGroup.add(para);
    }
    for (const x of [-10.1, 10.1]) {
      const para = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.2, 16.5), paraMat);
      para.position.set(x, FLOORS[3].y + 0.35, 0);
      roofGroup.add(para);
    }
    
    // Solar panels
    for (let i = 0; i < 8; i++) {
      const panelGeo = new THREE.BoxGeometry(2.2, 0.08, 1.4);
      const panelMat = new THREE.MeshStandardMaterial({ 
        color: 0x1a1a14, 
        roughness: 0.1, 
        metalness: 0.8 
      });
      const panel = new THREE.Mesh(panelGeo, panelMat);
      panel.position.set(-8.5 + i * 2.5, FLOORS[3].y + 0.3, 0);
      panel.rotation.x = -0.3;
      roofGroup.add(panel);
    }
    
    group.add(roofGroup);
  }
  
  createExteriorCore(group) {
    // Elevator / stair core on one corner
    const coreGeo = new THREE.BoxGeometry(2.5, FLOORS[3].y + 3, 2.5);
    const coreMat = new THREE.MeshStandardMaterial({ 
      color: 0xc8c6bf, 
      roughness: 0.4, 
      metalness: 0.5,
      transparent: true,
      opacity: 0.5
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.set(-11.5, (FLOORS[3].y + 3) / 2, -9.5);
    group.add(core);
    
    // Elevator indicator
    for (let i = 0; i < 4; i++) {
      const floor = FLOORS[i];
      const lightGeo = new THREE.BoxGeometry(0.6, 0.15, 0.1);
      const lightMat = new THREE.MeshBasicMaterial({ 
        color: floor.color,
        emissive: floor.color,
        emissiveIntensity: 0.8
      });
      const light = new THREE.Mesh(lightGeo, lightMat);
      light.position.set(-11.5, floor.y + floor.height / 2, -10.8);
      group.add(light);
    }
  }
  
  createUtilityRisers() {
    UTILITY_RISERS.forEach(riser => {
      const riserGroup = new THREE.Group();
      riserGroup.name = `Riser-${riser.id}`;
      
      // Riser pipe
      const pipeGeo = new THREE.CylinderGeometry(0.25, 0.25, FLOORS[3].y + 4, 16);
      const pipeMat = new THREE.MeshStandardMaterial({ 
        color: riser.color,
        roughness: 0.3,
        metalness: 0.6
      });
      const pipe = new THREE.Mesh(pipeGeo, pipeMat);
      pipe.position.set(riser.pos[0], (FLOORS[3].y + 4) / 2, riser.pos[1]);
      pipe.castShadow = true;
      riserGroup.add(pipe);
      
      // Valves / junctions at each floor
      FLOORS.forEach((floor, i) => {
        const valveGeo = new THREE.SphereGeometry(0.35, 16, 16);
        const valveMat = new THREE.MeshStandardMaterial({ 
          color: riser.color,
          roughness: 0.2,
          metalness: 0.7
        });
        const valve = new THREE.Mesh(valveGeo, valveMat);
        valve.position.set(riser.pos[0], floor.y + floor.height / 2, riser.pos[1]);
        riserGroup.add(valve);
        valve.userData = { pulse: true, baseColor: riser.color, phase: i * 0.8 };
      });
      
      // Top cap
      const capGeo = new THREE.ConeGeometry(0.3, 0.5, 16);
      const capMat = new THREE.MeshStandardMaterial({ color: riser.color, roughness: 0.3 });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(riser.pos[0], FLOORS[3].y + 4.25, riser.pos[1]);
      riserGroup.add(cap);
      
      // Label
      const labelDiv = document.createElement('div');
      labelDiv.className = 'riser-label-main';
      labelDiv.innerHTML = `${riser.emoji} ${riser.name}<br><small>${riser.desc}</small>`;
      labelDiv.style.cssText = `
        position: absolute; pointer-events: none;
        color: #1a1a14; font: 500 11px "JetBrains Mono", monospace;
        background: rgba(250,248,244,0.95); padding: 6px 10px;
        border-radius: 6px; border: 2px solid #${riser.color.toString(16).padStart(6, '0')};
        white-space: nowrap; text-align: center;
      `;
      riserGroup.userData.label = labelDiv;
      riserGroup.userData.labelPos = new THREE.Vector3(riser.pos[0], FLOORS[3].y + 5, riser.pos[1]);
      
      this.risers[riser.id] = riserGroup;
      this.scene.add(riserGroup);
      
      // Particle flow
      this.flowParticles[riser.id] = new FlowParticles(
        this.scene, riser, this.baseY, this.floorHeight, FLOORS.length
      );
    });
  }
  
  createConnectionLines() {
    FLOORS.forEach(floorData => {
      floorData.connections.forEach(conn => {
        const fromRoom = this.floors[conn.from];
        const toRoom = this.floors[conn.to];
        if (!fromRoom || !toRoom) return;
        
        const fromPos = new THREE.Vector3(
          fromRoom.userData.room.pos[0],
          floorData.y + 1.5,
          fromRoom.userData.room.pos[1]
        );
        const toPos = new THREE.Vector3(
          toRoom.userData.room.pos[0],
          floorData.y + 1.5,
          toRoom.userData.room.pos[1]
        );
        
        // Curved path via cable tray
        const midY = floorData.y + floorData.height - 0.3;
        const curve = new THREE.CubicBezierCurve3(
          fromPos.clone(),
          new THREE.Vector3(fromPos.x, midY, fromPos.z),
          new THREE.Vector3(toPos.x, midY, toPos.z),
          toPos.clone()
        );
        
        const points = curve.getPoints(30);
        const geo = new THREE.BufferGeometry().setFromPoints(points);
        const mat = new THREE.LineBasicMaterial({ 
          color: conn.color,
          transparent: true,
          opacity: 0.5,
          linewidth: 2
        });
        const line = new THREE.Line(geo, mat);
        line.userData = { connection: conn, floorId: floorData.id };
        this.connectionLines.push(line);
        this.scene.add(line);
      });
    });
  }
  
  createNaradButler() {
    this.naradButler = new NaradButler(this.scene, FLOORS);
    this.naradButler.setCameraAndRenderer(this.camera, this.renderer);
  }
  
  createPostProcessing() {
    this.composer = new EffectComposer(this.renderer);
    
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);
    
    this.ssaopass = new SSAOPass(this.scene, this.camera, this.width, this.height);
    this.ssaopass.kernelRadius = 10;
    this.ssaopass.minDistance = 0.001;
    this.ssaopass.maxDistance = 0.15;
    this.composer.addPass(this.ssaopass);
    
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.25, 0.4, 0.88
    );
    this.composer.addPass(this.bloomPass);
    
    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }
  
  setupEventListeners() {
    this.renderer.domElement.addEventListener('mousemove', (e) => this.onMouseMove(e));
    this.renderer.domElement.addEventListener('click', (e) => this.onClick(e));
    this.renderer.domElement.addEventListener('pointerleave', () => this.onPointerLeave());
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
  }
  
  onMouseMove(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
    // Check room intersection
    const roomMeshes = Object.values(this.floors);
    const intersects = this.raycaster.intersectObjects(roomMeshes, true);
    
    if (intersects.length > 0) {
      const roomMesh = intersects[0].object;
      while (roomMesh.parent && !roomMesh.userData.room) {
        roomMesh = roomMesh.parent;
      }
      if (roomMesh.userData.room && roomMesh.userData.room.id !== this.hoveredRoom) {
        this.hoveredRoom = roomMesh.userData.room.id;
        this.highlightRoom(this.hoveredRoom, true);
      }
    } else if (this.hoveredRoom) {
      this.highlightRoom(this.hoveredRoom, false);
      this.hoveredRoom = null;
    }
    
    // Floor hover
    const floorMeshes = Object.values(this.floorGroups);
    const floorIntersects = this.raycaster.intersectObjects(floorMeshes, true);
    if (floorIntersects.length > 0) {
      const floorGroup = floorIntersects[0].object;
      while (floorGroup.parent && !floorGroup.userData.floorData) {
        floorGroup = floorGroup.parent;
      }
      if (floorGroup.userData.floorData && floorGroup.userData.floorData.id !== this.hoveredFloor) {
        this.hoveredFloor = floorGroup.userData.floorData.id;
      }
    } else {
      this.hoveredFloor = null;
    }
  }
  
  onClick(event) {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const roomMeshes = Object.values(this.floors);
    const intersects = this.raycaster.intersectObjects(roomMeshes, true);
    
    if (intersects.length > 0) {
      let roomMesh = intersects[0].object;
      while (roomMesh.parent && !roomMesh.userData.room) {
        roomMesh = roomMesh.parent;
      }
      if (roomMesh.userData.room) {
        this.selectRoom(roomMesh.userData.room.id);
      }
    } else {
      this.selectRoom(null);
    }
  }
  
  onPointerLeave() {
    if (this.hoveredRoom) {
      this.highlightRoom(this.hoveredRoom, false);
      this.hoveredRoom = null;
    }
  }
  
  onKeyDown(event) {
    if (event.key === 'Escape') {
      this.selectRoom(null);
      this.selectFloor(null);
    }
    if (event.key >= '1' && event.key <= '4') {
      const keys = ['oradb', 'oradev', 'cloudflare', 'external'];
      this.selectFloor(keys[parseInt(event.key) - 1]);
    }
    if (event.key === '0') {
      this.triggerOutageSimulation();
    }
    if (event.key === 'n' || event.key === 'N') {
      // Focus on Narad
      this.focusOnNarad();
    }
  }
  
  highlightRoom(roomId, highlight) {
    const room = this.floors[roomId];
    if (!room) return;
    
    room.traverse(child => {
      if (child.isMesh && child.material) {
        if (highlight) {
          child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
          child.material.emissive.setHex(0x1a1a14);
          child.material.emissiveIntensity = 0.3;
        } else {
          child.material.emissiveIntensity = 0;
        }
      }
    });
    
    if (room.userData.label) {
      room.userData.label.style.opacity = highlight ? '1' : '0';
      room.userData.label.style.transform = highlight ? 'translate(-50%, -100%) scale(1.02)' : 'translate(-50%, -100%) scale(1)';
    }
  }
  
  selectRoom(roomId) {
    this.selectedRoom = this.selectedRoom === roomId ? null : roomId;
    
    Object.values(this.floors).forEach(room => {
      const isSelected = room.userData.room?.id === this.selectedRoom;
      const isHovered = room.userData.room?.id === this.hoveredRoom;
      
      room.traverse(child => {
        if (child.isMesh && child.material) {
          if (isSelected) {
            child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
            child.material.emissive.setHex(0xc17f59);
            child.material.emissiveIntensity = 0.5;
            child.material.opacity = 1;
          } else if (isHovered) {
            child.material.emissiveIntensity = 0.3;
            child.material.opacity = 1;
          } else {
            child.material.emissiveIntensity = 0;
            child.material.opacity = 1;
          }
        }
      });
      
      if (room.userData.label) {
        room.userData.label.style.opacity = isSelected || isHovered ? '1' : '0';
        room.userData.label.style.fontWeight = isSelected ? '700' : '500';
        room.userData.label.style.borderColor = isSelected ? '#c17f59' : 
          isHovered ? '#3b82f6' : '#d0cec6';
      }
    });
    
    this.updateReadout();
  }
  
  selectFloor(floorId) {
    this.activeFloor = this.activeFloor === floorId ? null : floorId;
    
    Object.keys(this.floorGroups).forEach(key => {
      const floor = this.floorGroups[key];
      const isActive = key === this.activeFloor;
      
      floor.traverse(child => {
        if (child.isMesh && child.material) {
          child.material.opacity = isActive ? 1 : 0.15;
          child.material.transparent = !isActive;
          child.material.depthWrite = isActive;
        }
      });
      
      if (floor.userData.mainLabel) {
        floor.userData.mainLabel.style.opacity = isActive ? '1' : '0.3';
        floor.userData.mainLabel.style.fontWeight = isActive ? '700' : '500';
      }
    });
    
    this.onFloorSelect(this.activeFloor);
    this.updateReadout();
  }
  
  focusOnNarad() {
    if (this.naradButler && this.naradButler.mesh) {
      const pos = new THREE.Vector3();
      this.naradButler.mesh.getWorldPosition(pos);
      this.controls.target.lerp(pos, 0.1);
    }
  }
  
  triggerOutageSimulation() {
    const floors = ['oradb', 'oradev', 'cloudflare'];
    let i = 0;
    
    const cascade = () => {
      if (i >= floors.length) return;
      
      const floorGroup = this.floorGroups[floors[i]];
      if (floorGroup) {
        floorGroup.traverse(child => {
          if (child.isMesh && child.material) {
            child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
            child.material.emissive.setHex(0xe5484d);
            child.material.emissiveIntensity = 0.8;
          }
        });
        
        floors.slice(0, i).forEach(fk => {
          const f = this.floorGroups[fk];
          if (f) f.traverse(c => { if (c.isMesh) c.material.opacity = 0.2; });
        });
      }
      
      i++;
      setTimeout(cascade, 1200);
    };
    
    cascade();
    
    setTimeout(() => {
      Object.values(this.floorGroups).forEach(floor => {
        floor.traverse(child => {
          if (child.isMesh) {
            child.material.opacity = 1;
            child.material.transparent = false;
            child.material.depthWrite = true;
            if (child.material.emissive) child.material.emissiveIntensity = 0;
          }
        });
      });
      Object.values(this.floors).forEach(room => {
        room.traverse(child => {
          if (child.isMesh && child.material.emissive) child.material.emissiveIntensity = 0;
        });
      });
      this.activeFloor = null;
      this.selectedRoom = null;
      this.updateReadout();
    }, 7000);
  }
  
  updateReadout() {
    let text = '';
    if (this.selectedRoom) {
      const room = this.floors[this.selectedRoom];
      if (room) {
        const r = room.userData.room;
        text = `🔍 ${r.icon} ${r.name} — ${r.details}`;
      }
    } else if (this.activeFloor) {
      const floor = FLOORS.find(f => f.id === this.activeFloor);
      if (floor) text = `🏢 ${floor.label} — ${floor.subtitle} · ${floor.rooms.length} services`;
    } else {
      text = 'ACHARYLAB DATACENTER — Click room to inspect · 1-4 floors · 0 outage · N focus Narad';
    }
    this.onReadoutUpdate(text);
  }
  
  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());
    
    const dt = this.clock.getDelta();
    const time = this.clock.getElapsedTime();
    
    // Animate utility riser valves
    Object.values(this.risers).forEach(riserGroup => {
      riserGroup.traverse(child => {
        if (child.userData?.pulse) {
          const pulse = Math.sin(time * 3 + child.userData.phase) * 0.5 + 0.5;
          child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
          child.material.emissive.setHex(child.userData.baseColor);
          child.material.emissiveIntensity = 0.2 + pulse * 0.5;
          child.scale.setScalar(1 + pulse * 0.05);
        }
      });
    });
    
    // Animate flow particles
    Object.values(this.flowParticles).forEach(flow => {
      flow.update(dt, time);
    });
    
    // Animate connection lines
    this.connectionLines.forEach(line => {
      if (line.material.opacity !== undefined) {
        line.material.opacity = 0.3 + Math.sin(time * 2 + line.userData.connection.from.length) * 0.2;
      }
    });
    
    // Animate blinkenlights
    Object.values(this.floors).forEach(room => {
      room.traverse(child => {
        if (child.userData?.blink) {
          const blink = Math.sin(time * 4 + child.userData.phase) * 0.5 + 0.5;
          child.material.opacity = 0.2 + blink * 0.6;
          child.material.color.setHex(child.userData.baseColor);
        }
        if (child.userData?.isStatusLight) {
          const pulse = Math.sin(time * 2 + child.userData.phase) * 0.5 + 0.5;
          child.scale.setScalar(0.8 + pulse * 0.4);
        }
      });
    });
    
    // Animate Narad Butler
    if (this.naradButler) {
      this.naradButler.update(dt, time);
    }
    
    // Camera auto-rotate
    if (this.controls.autoRotate && !this.activeFloor && !this.selectedRoom) {
      this.controls.update();
    }
    
    // Update label positions
    this.updateLabelPositions();
    
    // Render
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
  
  updateLabelPositions() {
    // Room labels
    Object.values(this.floors).forEach(room => {
      if (room.userData.label && room.userData.labelPos) {
        const screen = this.worldToScreen(room.userData.labelPos);
        if (screen) {
          room.userData.label.style.left = `${screen.x}px`;
          room.userData.label.style.top = `${screen.y}px`;
          room.userData.label.style.transform = 'translate(-50%, -100%)';
          room.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Floor main labels
    Object.values(this.floorGroups).forEach(floor => {
      if (floor.userData.mainLabel && floor.userData.labelPos) {
        const screen = this.worldToScreen(floor.userData.labelPos);
        if (screen) {
          floor.userData.mainLabel.style.left = `${screen.x}px`;
          floor.userData.mainLabel.style.top = `${screen.y}px`;
          floor.userData.mainLabel.style.transform = 'translate(-50%, -50%)';
          floor.userData.mainLabel.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Riser labels
    Object.values(this.risers).forEach(riser => {
      if (riser.userData.label && riser.userData.labelPos) {
        const screen = this.worldToScreen(riser.userData.labelPos);
        if (screen) {
          riser.userData.label.style.left = `${screen.x}px`;
          riser.userData.label.style.top = `${screen.y}px`;
          riser.userData.label.style.transform = 'translate(-50%, -50%)';
          riser.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Narad label
    if (this.naradButler && this.naradButler.mesh) {
      const pos = new THREE.Vector3();
      this.naradButler.mesh.getWorldPosition(pos);
      pos.add(this.naradButler.mesh.userData.labelOffset);
      const screen = this.worldToScreen(pos);
      if (screen && this.naradButler.mesh.userData.label) {
        this.naradButler.mesh.userData.label.style.left = `${screen.x}px`;
        this.naradButler.mesh.userData.label.style.top = `${screen.y}px`;
        this.naradButler.mesh.userData.label.style.transform = 'translate(-50%, -100%)';
        this.naradButler.mesh.userData.label.style.display = screen.visible ? 'block' : 'none';
      }
    }
  }
  
  worldToScreen(worldPos) {
    const vec = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = (vec.x + 1) / 2 * rect.width + rect.left;
    const y = (-vec.y + 1) / 2 * rect.height + rect.top;
    
    // Check if behind camera
    const dir = new THREE.Vector3().subVectors(worldPos, this.camera.position).normalize();
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const visible = dir.dot(camDir) > 0;
    
    return { x, y, visible };
  }
  
  onResize() {
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    
    if (this.composer) {
      this.composer.setSize(this.width, this.height);
      this.ssaopass.setSize(this.width, this.height);
      this.bloomPass.setSize(this.width, this.height);
    }
  }
  
  // Public API
  setFloor(floorKey) { this.selectFloor(floorKey); }
  getActiveFloor() { return this.activeFloor; }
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
    
    Object.values(this.flowParticles).forEach(f => f.dispose());
    if (this.naradButler) this.naradButler.dispose();
    if (this.composer) this.composer.dispose();
  }
}

export default ThreeTower;