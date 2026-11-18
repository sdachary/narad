/**
 * AcharyLab Campus — Open-Air Datacenter Park
 * Campus/colony layout: horizontal zones connected by visible utility corridors
 * Narad Butler patrols as caretaker. Every service visible, every flow animated.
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
// QUALITY PRESETS — Auto-detect + user selectable
// ═══════════════════════════════════════════════════════════════

const QUALITY_PRESETS = {
  low: {
    name: 'Low (Performance)',
    pixelRatio: 1,
    shadowMapSize: 1024,
    shadowBlur: false,
    ssao: false,
    bloom: false,
    ssaoRadius: 0,
    bloomStrength: 0,
    particleCount: 20,
    corridorParticles: 20,
    fountainParticles: 30,
    geometryDetail: 6,
    tubeSegments: 12,
    antialias: false,
    toneMapping: THREE.LinearToneMapping,
    exposure: 1.0,
  },
  medium: {
    name: 'Medium (Balanced)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
    shadowMapSize: 2048,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 8,
    bloomStrength: 0.2,
    particleCount: 40,
    corridorParticles: 40,
    fountainParticles: 60,
    geometryDetail: 10,
    tubeSegments: 18,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
  },
  high: {
    name: 'High (Quality)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    shadowMapSize: 4096,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 12,
    bloomStrength: 0.3,
    particleCount: 80,
    corridorParticles: 60,
    fountainParticles: 100,
    geometryDetail: 16,
    tubeSegments: 24,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
  },
  ultra: {
    name: 'Ultra (Maximum)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2.5),
    shadowMapSize: 8192,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 16,
    bloomStrength: 0.35,
    particleCount: 150,
    corridorParticles: 100,
    fountainParticles: 200,
    geometryDetail: 24,
    tubeSegments: 32,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
  },
  '8k': {
    name: '8K (Cinematic)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 3),
    shadowMapSize: 16384,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 24,
    bloomStrength: 0.4,
    particleCount: 300,
    corridorParticles: 200,
    fountainParticles: 400,
    geometryDetail: 32,
    tubeSegments: 48,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
  },
};

const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra', '8k'];

function detectQuality() {
  // Auto-detect based on hardware
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) return 'low';
  
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const gpuInfo = renderer.info;
  
  // Check GPU memory (rough estimate)
  const isMobile = /Mobi|Android/i.test(navigator.userAgent);
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  
  renderer.dispose();
  
  if (isMobile || cores < 4 || memory < 4) return 'low';
  if (cores >= 8 && memory >= 8) return 'high';
  if (cores >= 12 && memory >= 16) return 'ultra';
  return 'medium';
}

function getQualityPreset(name) {
  if (name === 'auto') {
    return QUALITY_PRESETS[detectQuality()];
  }
  return QUALITY_PRESETS[name] || QUALITY_PRESETS.medium;
}

// Make available globally for UI
window.AcharyLabQuality = {
  presets: QUALITY_PRESETS,
  order: QUALITY_ORDER,
  detect: detectQuality,
  current: 'auto',
  setQuality: null, // Will be set by ThreeTower instance
};

// ═══════════════════════════════════════════════════════════════
// CAMPUS DATA MODEL — Horizontal zones with detailed services
// ═══════════════════════════════════════════════════════════════

const ZONES = [
  {
    id: 'data-tier',
    label: 'DATA TIER',
    subtitle: 'oradb · 140.245.227.176',
    color: 0x3b82f6,
    emoji: '🗄️',
    position: [-40, 0, -30],
    size: [30, 30],
    bgColor: 0xeff6ff,
    borderColor: 0x3b82f6,
    services: [
      { id: 'pg', name: 'PostgreSQL 16', type: 'database', icon: '🗄️', pos: [-8, 0, -8], size: [4, 4], color: 0x2563eb, status: 'healthy', details: 'Primary · 16.4 · 2.1TB · 99.99%', metrics: { cpu: 34, mem: 67, disk: 72, net: 1200 } },
      { id: 'replica', name: 'PG Replica', type: 'database', icon: '🗄️', pos: [-2, 0, -8], size: [3.5, 3.5], color: 0x3b82f6, status: 'healthy', details: 'Hot standby · Async · 12ms lag', metrics: { cpu: 18, mem: 45, disk: 72, net: 800 } },
      { id: 'pgpool', name: 'PgBouncer', type: 'proxy', icon: '🔀', pos: [4, 0, -8], size: [3, 3], color: 0x06b6d4, status: 'healthy', details: 'Pool · 500 max · 98% hit', metrics: { cpu: 12, mem: 23, disk: 5, net: 2400 } },
      { id: 'redis', name: 'Redis Cluster', type: 'cache', icon: '⚡', pos: [10, 0, -8], size: [4, 4], color: 0xdc2626, status: 'healthy', details: '6 shards · 48GB · 1.2M ops/s', metrics: { cpu: 45, mem: 78, disk: 12, net: 3200 } },
      { id: 'postgrest', name: 'PostgREST', type: 'api', icon: '🌐', pos: [-8, 0, -2], size: [3.5, 3.5], color: 0x059669, status: 'healthy', details: 'Auto REST · 12k req/s · JWT', metrics: { cpu: 28, mem: 34, disk: 8, net: 1800 } },
      { id: 'auth', name: 'Better-Auth', type: 'auth', icon: '🔐', pos: [-2, 0, -2], size: [3.5, 3.5], color: 0x7c3aed, status: 'healthy', details: 'OIDC · Passkeys · 45k users', metrics: { cpu: 22, mem: 41, disk: 12, net: 900 } },
      { id: 'mail', name: 'Mail Relay', type: 'service', icon: '📧', pos: [4, 0, -2], size: [3, 3], color: 0xf59e0b, status: 'healthy', details: 'Postfix · DKIM · 8.2k/day', metrics: { cpu: 8, mem: 15, disk: 22, net: 120 } },
      { id: 'sampada', name: 'Sampada API', type: 'app', icon: '📦', pos: [10, 0, -2], size: [4, 4], color: 0x22c55e, status: 'healthy', details: 'Inventory · Go 1.22 · 3 pods', metrics: { cpu: 31, mem: 52, disk: 18, net: 650 } },
      { id: 'bepara', name: 'Bepara API', type: 'api', icon: '🔌', pos: [-8, 0, 4], size: [3.5, 3.5], color: 0x0d9488, status: 'healthy', details: 'Payments · Rust · 99.995%', metrics: { cpu: 19, mem: 28, disk: 10, net: 1100 } },
      { id: 'sadhan', name: 'Sadhan Server', type: 'app', icon: '🛠️', pos: [-2, 0, 4], size: [3.5, 3.5], color: 0x6366f1, status: 'healthy', details: 'Workflows · Python 3.12 · Celery', metrics: { cpu: 38, mem: 61, disk: 34, net: 420 } },
      { id: 'gatus', name: 'Gatus Monitor', type: 'monitoring', icon: '📊', pos: [4, 0, 4], size: [3, 3], color: 0xeab308, status: 'healthy', details: 'Health checks · 142 endpoints · 30s', metrics: { cpu: 6, mem: 18, disk: 8, net: 280 } },
      { id: 'backup', name: 'Barman Backup', type: 'storage', icon: '💾', pos: [10, 0, 4], size: [4, 4], color: 0x64748b, status: 'healthy', details: 'WAL-G · S3 · 4hr RPO · 15min RTO', metrics: { cpu: 14, mem: 22, disk: 89, net: 560 } },
    ],
    connections: [
      { from: 'pg', to: 'replica', type: 'replication', color: 0x3b82f6, bandwidth: '1.2 Gbps' },
      { from: 'pg', to: 'pgpool', type: 'proxy', color: 0x06b6d4, bandwidth: '800 Mbps' },
      { from: 'pgpool', to: 'postgrest', type: 'api', color: 0x059669, bandwidth: '1.2 Gbps' },
      { from: 'pg', to: 'backup', type: 'backup', color: 0x64748b, bandwidth: '400 Mbps' },
      { from: 'redis', to: 'sampada', type: 'cache', color: 0xdc2626, bandwidth: '2.4 Gbps' },
      { from: 'auth', to: 'postgrest', type: 'auth', color: 0x7c3aed, bandwidth: '200 Mbps' },
    ]
  },
  {
    id: 'ai-tier',
    label: 'AI TIER',
    subtitle: 'oradev · 68.233.97.153',
    color: 0x7c3aed,
    emoji: '🧠',
    position: [15, 0, -30],
    size: [30, 30],
    bgColor: 0xf5f0ff,
    borderColor: 0x7c3aed,
    services: [
      { id: 'mcp', name: 'MCP Hub', type: 'ai', icon: '🧠', pos: [-8, 0, -8], size: [4.5, 4.5], color: 0xf59e0b, status: 'healthy', details: 'Model Context · 12 servers · SSE+stdio', metrics: { cpu: 42, mem: 58, disk: 15, net: 900 } },
      { id: 'ttyd', name: 'ttyd Terminal', type: 'terminal', icon: '💻', pos: [-2, 0, -8], size: [3.5, 3.5], color: 0x22c55e, status: 'healthy', details: 'Web SSH · 50 sessions · TLS', metrics: { cpu: 9, mem: 24, disk: 4, net: 180 } },
      { id: 'pihole', name: 'Pi-hole', type: 'dns', icon: '🕳️', pos: [4, 0, -8], size: [3, 3], color: 0x3498db, status: 'healthy', details: 'Ad blocking · 1.2M domains · 87% hit', metrics: { cpu: 5, mem: 12, disk: 8, net: 4500 } },
      { id: 'unbound', name: 'Unbound DNS', type: 'dns', icon: '🔍', pos: [10, 0, -8], size: [3, 3], color: 0xa78bfa, status: 'healthy', details: 'Recursive · DNSSEC · 45k qps', metrics: { cpu: 8, mem: 18, disk: 6, net: 3200 } },
      { id: 'tailscale', name: 'Tailscale', type: 'network', icon: '🔗', pos: [-8, 0, -2], size: [3.5, 3.5], color: 0x059669, status: 'healthy', details: 'Mesh VPN · DERP relay · 34 nodes', metrics: { cpu: 11, mem: 26, disk: 3, net: 850 } },
      { id: 'fail2ban', name: 'fail2ban', type: 'security', icon: '🛡️', pos: [-2, 0, -2], size: [3, 3], color: 0x94a3b8, status: 'healthy', details: 'IDPS · 23 jails · 1.2k bans/day', metrics: { cpu: 4, mem: 8, disk: 2, net: 120 } },
      { id: 'stepca', name: 'step-ca', type: 'security', icon: '📜', pos: [4, 0, -2], size: [3, 3], color: 0x16a34a, status: 'healthy', details: 'PKI · ACME · 2.4k certs · mTLS', metrics: { cpu: 6, mem: 14, disk: 12, net: 340 } },
      { id: 'coturn', name: 'coturn', type: 'network', icon: '🔄', pos: [10, 0, -2], size: [3, 3], color: 0xf97316, status: 'healthy', details: 'STUN/TURN · WebRTC · 890 peers', metrics: { cpu: 22, mem: 31, disk: 4, net: 2100 } },
      { id: 'ollama', name: 'Ollama', type: 'ai', icon: '🦙', pos: [-8, 0, 4], size: [4.5, 4.5], color: 0x8b5cf6, status: 'healthy', details: 'Local LLM · Llama 3.1 70B · 4-bit', metrics: { cpu: 78, mem: 92, disk: 45, net: 150 } },
      { id: 'vllm', name: 'vLLM', type: 'ai', icon: '⚡', pos: [-2, 0, 4], size: [4, 4], color: 0xa855f7, status: 'healthy', details: 'OpenAI API · PagedAttention · 2x A100', metrics: { cpu: 85, mem: 88, disk: 28, net: 3200 } },
      { id: 'whisper', name: 'Whisper API', type: 'ai', icon: '🎙️', pos: [4, 0, 4], size: [3, 3], color: 0x06b6d4, status: 'healthy', details: 'STT · large-v3 · 12 langs · RTF 0.3', metrics: { cpu: 65, mem: 42, disk: 8, net: 580 } },
      { id: 'embedding', name: 'Embeddings', type: 'ai', icon: '🔢', pos: [10, 0, 4], size: [3, 3], color: 0x22c55e, status: 'healthy', details: 'BGE-M3 · 1024 dim · 5k tok/s', metrics: { cpu: 48, mem: 54, disk: 6, net: 720 } },
    ],
    connections: [
      { from: 'mcp', to: 'ollama', type: 'inference', color: 0x8b5cf6, bandwidth: '800 Mbps' },
      { from: 'mcp', to: 'vllm', type: 'inference', color: 0xa855f7, bandwidth: '2.4 Gbps' },
      { from: 'mcp', to: 'embedding', type: 'embedding', color: 0x22c55e, bandwidth: '400 Mbps' },
      { from: 'tailscale', to: 'coturn', type: 'nat', color: 0xf97316, bandwidth: '1.2 Gbps' },
      { from: 'stepca', to: 'tailscale', type: 'cert', color: 0x16a34a, bandwidth: '50 Mbps' },
    ]
  },
  {
    id: 'edge-tier',
    label: 'EDGE TIER',
    subtitle: 'Cloudflare Pages · 10 apps',
    color: 0xf38020,
    emoji: '☁️',
    position: [-40, 0, 15],
    size: [30, 30],
    bgColor: 0xfff7ed,
    borderColor: 0xf38020,
    services: [
      { id: 'chitra', name: 'Chitragupta', type: 'app', icon: '📝', pos: [-9, 0, -9], size: [3.5, 3.5], color: 0xf97316, status: 'healthy', details: 'Ledger · Next.js · Edge · 12k DAU', metrics: { cpu: 24, mem: 38, disk: 12, net: 850 } },
      { id: 'bepara', name: 'Bepara', type: 'app', icon: '💳', pos: [-3, 0, -9], size: [3.5, 3.5], color: 0x3b82f6, status: 'healthy', details: 'Payments · React · Edge · 99.99%', metrics: { cpu: 28, mem: 42, disk: 10, net: 1200 } },
      { id: 'udhyam', name: 'Udhyam', type: 'app', icon: '🏢', pos: [3, 0, -9], size: [3.5, 3.5], color: 0xeab308, status: 'healthy', details: 'MSME · Astro · Edge · 8.4k users', metrics: { cpu: 19, mem: 31, disk: 8, net: 640 } },
      { id: 'sampada', name: 'Sampada', type: 'app', icon: '📦', pos: [9, 0, -9], size: [3.5, 3.5], color: 0xa855f7, status: 'healthy', details: 'Inventory · Svelte · Edge · 3.2k SKU', metrics: { cpu: 22, mem: 35, disk: 14, net: 480 } },
      { id: 'sadhan', name: 'Sadhan', type: 'app', icon: '🛠️', pos: [-9, 0, -3], size: [3.5, 3.5], color: 0x6366f1, status: 'healthy', details: 'Workflows · SolidJS · Edge · 450 runs/day', metrics: { cpu: 16, mem: 28, disk: 18, net: 320 } },
      { id: 'vishwa', name: 'Vishwakarma', type: 'app', icon: '🏗️', pos: [-3, 0, -3], size: [3.5, 3.5], color: 0x0d9488, status: 'healthy', details: 'Projects · Vue · Edge · 1.8k projects', metrics: { cpu: 14, mem: 24, disk: 22, net: 280 } },
      { id: 'darpan', name: 'Darpan', type: 'app', icon: '📊', pos: [3, 0, -3], size: [3.5, 3.5], color: 0xef4444, status: 'healthy', details: 'Analytics · Qwik · Edge · 2.1M events/day', metrics: { cpu: 35, mem: 52, disk: 34, net: 2100 } },
      { id: 'prayog', name: 'Prayog', type: 'app', icon: '🧪', pos: [9, 0, -3], size: [3.5, 3.5], color: 0x06b6d4, status: 'healthy', details: 'Experiments · HTMX · Edge · 340 tests', metrics: { cpu: 12, mem: 19, disk: 8, net: 180 } },
      { id: 'portfolio', name: 'Portfolio', type: 'app', icon: '🎨', pos: [-3, 0, 3], size: [3.5, 3.5], color: 0x1a1a14, status: 'healthy', details: 'Showcase · Astro · Static · 45k views', metrics: { cpu: 6, mem: 11, disk: 4, net: 420 } },
      { id: 'narad', name: 'Narad Shell', type: 'app', icon: '🤖', pos: [3, 0, 3], size: [3.5, 3.5], color: 0xc17f59, status: 'healthy', details: 'Ops bot · This shell · WebSocket · Live', metrics: { cpu: 8, mem: 15, disk: 3, net: 120 } },
    ],
    connections: [
      { from: 'chitra', to: 'bepara', type: 'api', color: 0x3b82f6, bandwidth: '600 Mbps' },
      { from: 'udhyam', to: 'sampada', type: 'sync', color: 0xeab308, bandwidth: '400 Mbps' },
      { from: 'sadhan', to: 'vishwa', type: 'workflow', color: 0x6366f1, bandwidth: '300 Mbps' },
      { from: 'darpan', to: 'prayog', type: 'events', color: 0x06b6d4, bandwidth: '800 Mbps' },
      { from: 'narad', to: 'chitra', type: 'monitor', color: 0xf97316, bandwidth: '100 Mbps' },
    ]
  },
  {
    id: 'external',
    label: 'EXTERNAL DEPENDENCIES',
    subtitle: 'Internet-facing services',
    color: 0x64748b,
    emoji: '🌐',
    position: [15, 0, 15],
    size: [30, 30],
    bgColor: 0xf1f5f9,
    borderColor: 0x64748b,
    services: [
      { id: 'github', name: 'GitHub', type: 'scm', icon: '🐙', pos: [-7, 0, -5], size: [5, 5], color: 0x181717, status: 'healthy', details: 'Source · Actions · Packages · 42 repos', metrics: { cpu: 0, mem: 0, disk: 0, net: 0 }, external: true },
      { id: 'notion', name: 'Notion', type: 'saas', icon: '📄', pos: [2, 0, -5], size: [5, 5], color: 0x000000, status: 'healthy', details: 'Wiki · Tasks · ACHA DB · 1.2k pages', metrics: { cpu: 0, mem: 0, disk: 0, net: 0 }, external: true },
      { id: 'cloudflare_api', name: 'Cloudflare API', type: 'api', icon: '☁️', pos: [7, 0, 0], size: [5, 5], color: 0xf38020, status: 'healthy', details: 'DNS · Pages · Workers · 10 zones', metrics: { cpu: 0, mem: 0, disk: 0, net: 0 }, external: true },
      { id: 'dockerhub', name: 'Docker Hub', type: 'registry', icon: '🐳', pos: [-7, 0, 5], size: [5, 5], color: 0x2496ed, status: 'healthy', details: 'Images · 230 · 45GB · Autobuild', metrics: { cpu: 0, mem: 0, disk: 0, net: 0 }, external: true },
      { id: 'pypi', name: 'PyPI', type: 'registry', icon: '📦', pos: [2, 0, 5], size: [5, 5], color: 0x3775a9, status: 'healthy', details: 'Packages · 87 private · Trusted pub', metrics: { cpu: 0, mem: 0, disk: 0, net: 0 }, external: true },
      { id: 'npm', name: 'npm', type: 'registry', icon: '📦', pos: [7, 0, 5], size: [5, 5], color: 0xcb3837, status: 'healthy', details: 'Packages · 156 · Workspaces · 2FA', metrics: { cpu: 0, mem: 0, disk: 0, net: 0 }, external: true },
    ],
    connections: [
      { from: 'github', to: 'cloudflare_api', type: 'deploy', color: 0xf38020, bandwidth: 'HTTPS' },
      { from: 'github', to: 'dockerhub', type: 'build', color: 0x2496ed, bandwidth: 'HTTPS' },
      { from: 'dockerhub', to: 'cloudflare_api', type: 'deploy', color: 0xf38020, bandwidth: 'HTTPS' },
    ]
  }
];

// Inter-zone corridors (utility highways)
const CORRIDORS = [
  { from: 'data-tier', to: 'ai-tier', utilities: ['power', 'fiber', 'data'], label: 'Compute Corridor' },
  { from: 'data-tier', to: 'edge-tier', utilities: ['power', 'fiber', 'data', 'cooling'], label: 'Data Highway' },
  { from: 'ai-tier', to: 'edge-tier', utilities: ['fiber', 'data'], label: 'AI→Edge Link' },
  { from: 'data-tier', to: 'external', utilities: ['fiber', 'data'], label: 'Internet Gateway' },
  { from: 'ai-tier', to: 'external', utilities: ['fiber', 'data'], label: 'Model Registry' },
  { from: 'edge-tier', to: 'external', utilities: ['fiber', 'data'], label: 'CDN Origin' },
];

const UTILITY_TYPES = {
  power: { name: 'POWER', color: 0xff6b35, emoji: '⚡', flowColor: 0xffaa00, desc: '3-phase · 42kW · UPS' },
  cooling: { name: 'COOLING', color: 0x2196f3, emoji: '💧', flowColor: 0x00ffff, desc: 'Chilled water · 18°C · 450 L/min' },
  fiber: { name: 'FIBER', color: 0xffeb3b, emoji: '🌐', flowColor: 0xffff00, desc: 'Dark fiber · 100Gbps · DWDM · 4λ' },
  data: { name: 'DATA', color: 0x00e5ff, emoji: '📡', flowColor: 0x00ffff, desc: 'API mesh · gRPC/REST · 2.4M req/min' },
};

// ═══════════════════════════════════════════════════════════════
// VOXEL BUILDER — Open-air service pods
// ═══════════════════════════════════════════════════════════════

class VoxelBuilder {
  static createServicePod(service, zonePos, zoneBgColor) {
    const group = new THREE.Group();
    group.name = `Pod-${service.id}`;
    group.userData = { service, zonePos };

    const [w, d] = service.size;
    const [x, , z] = service.pos;
    const worldX = zonePos[0] + x;
    const worldZ = zonePos[2] + z;
    const h = 3.5;
    const baseY = 0.3;

    // Foundation pad
    const padGeo = new THREE.CylinderGeometry(Math.max(w, d) * 0.7, Math.max(w, d) * 0.75, 0.4, 16);
    const padMat = new THREE.MeshStandardMaterial({ 
      color: 0xd0cec6, 
      roughness: 0.8, 
      metalness: 0.05 
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(worldX, baseY - 0.2, worldZ);
    pad.receiveShadow = true;
    group.add(pad);

    // Main pod body (open-top container)
    const podGeo = new THREE.BoxGeometry(w, h, d);
    const podMat = new THREE.MeshStandardMaterial({
      color: service.color,
      roughness: 0.35,
      metalness: 0.4,
      transparent: true,
      opacity: 0.85,
    });
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(worldX, baseY + h / 2, worldZ);
    pod.castShadow = true;
    pod.receiveShadow = true;
    group.add(pod);

    // Internal equipment rack (visible through open top)
    const rackGeo = new THREE.BoxGeometry(w * 0.7, h * 0.8, d * 0.7);
    const rackMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(service.color).multiplyScalar(0.7),
      roughness: 0.3,
      metalness: 0.5,
    });
    const rack = new THREE.Mesh(rackGeo, rackMat);
    rack.position.set(worldX, baseY + h * 0.4, worldZ);
    rack.castShadow = true;
    group.add(rack);

    // Blinkenlights on rack front
    this.addBlinkenlights(group, service, worldX - w * 0.3, baseY + 0.5, worldZ + d * 0.35, w * 0.6, h * 0.7);

    // Status indicator on top edge
    this.addStatusBeacon(group, service, worldX, baseY + h + 0.15, worldZ);

    // Service label (DOM)
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-pod-label';
    const statusIcon = service.status === 'healthy' ? '🟢' : service.status === 'degraded' ? '🟡' : '🔴';
    labelDiv.innerHTML = `<strong>${service.icon} ${service.name}</strong><br><small>${statusIcon} ${service.details}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 11px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.98); padding: 6px 10px;
      border-radius: 6px; border: 2px solid #${service.color.toString(16).padStart(6, '0')};
      box-shadow: 0 4px 20px rgba(0,0,0,0.12);
      white-space: nowrap; opacity: 0; transition: opacity 0.15s;
      z-index: 10;
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(worldX, baseY + h + 1.2, worldZ);

    // Metrics panel (shown on hover/selection)
    group.userData.metrics = service.metrics;
    group.userData.external = service.external || false;

    return group;
  }

  static addBlinkenlights(group, service, x, y, z, w, h) {
    const rows = 6;
    const cols = 5;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const lightGeo = new THREE.BoxGeometry(0.08, 0.05, 0.02);
        const lightMat = new THREE.MeshBasicMaterial({
          color: service.color,
          transparent: true,
          opacity: 0.5,
          side: THREE.DoubleSide
        });
        const light = new THREE.Mesh(lightGeo, lightMat.clone());
        light.position.set(x + w * 0.1 + col * (w * 0.8 / (cols - 1)), y + h * 0.1 + row * (h * 0.8 / (rows - 1)), z + 0.02);
        group.add(light);
        light.userData = { blink: true, baseColor: service.color, row, col, phase: row * 0.4 + col * 0.15 };
      }
    }
  }

  static addStatusBeacon(group, service, x, y, z) {
    const beaconGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.5, 8);
    const statusColor = service.status === 'healthy' ? 0x30a46c : service.status === 'degraded' ? 0xeab308 : 0xe5484d;
    const beaconMat = new THREE.MeshStandardMaterial({ 
      color: statusColor,
      emissive: statusColor,
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.3
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(x, y + 0.25, z);
    beacon.castShadow = true;
    group.add(beacon);
    beacon.userData = { isBeacon: true, baseColor: statusColor };
    
    // Pulse ring
    const ringGeo = new THREE.RingGeometry(0.18, 0.22, 16);
    const ringMat = new THREE.MeshBasicMaterial({ 
      color: statusColor,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y + 0.05, z);
    group.add(ring);
    ring.userData = { isBeaconRing: true, baseColor: statusColor };
  }

  static createZoneGround(zone) {
    const group = new THREE.Group();
    group.name = `Ground-${zone.id}`;

    const [w, d] = zone.size;
    const [x, , z] = zone.position;

    // Zone base (grass/ground)
    const groundGeo = new THREE.PlaneGeometry(w + 4, d + 4);
    const groundMat = new THREE.MeshStandardMaterial({ 
      color: zone.bgColor,
      roughness: 0.95,
      metalness: 0
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(x, 0.01, z);
    ground.receiveShadow = true;
    group.add(ground);

    // Zone border
    const borderGeo = new THREE.BoxGeometry(w + 4, 0.15, 0.3);
    const borderMat = new THREE.MeshStandardMaterial({ 
      color: zone.borderColor,
      roughness: 0.3,
      metalness: 0.5
    });
    for (const [bx, bz, rot] of [
      [x, z - d/2 - 2, 0],
      [x, z + d/2 + 2, 0],
      [x - w/2 - 2, z, Math.PI/2],
      [x + w/2 + 2, z, Math.PI/2],
    ]) {
      const border = new THREE.Mesh(borderGeo, borderMat);
      border.position.set(bx, 0.07, bz);
      border.rotation.y = rot;
      border.castShadow = true;
      group.add(border);
    }

    // Corner posts
    const postGeo = new THREE.CylinderGeometry(0.2, 0.25, 0.8, 8);
    const postMat = new THREE.MeshStandardMaterial({ color: zone.borderColor, roughness: 0.3 });
    for (const px of [x - w/2 - 2, x + w/2 + 2]) {
      for (const pz of [z - d/2 - 2, z + d/2 - 2]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(px, 0.4, pz);
        group.add(post);
        
        // Zone flag
        const flagGeo = new THREE.PlaneGeometry(1.2, 0.7);
        const flagMat = new THREE.MeshBasicMaterial({ 
          color: zone.color,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide
        });
        const flag = new THREE.Mesh(flagGeo, flagMat);
        flag.position.set(px, 1.2, pz - 0.6);
        flag.rotation.y = Math.PI / 4;
        group.add(flag);
        flag.userData = { isZoneFlag: true, color: zone.color };
      }
    }

    // Zone label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-zone-label';
    labelDiv.innerHTML = `<strong>${zone.emoji} ${zone.label}</strong><br><small>${zone.subtitle}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #${zone.color.toString(16).padStart(6, '0')};
      font: 600 14px "JetBrains Mono", monospace;
      text-shadow: 0 0 10px #${zone.color.toString(16).padStart(6, '0')};
      background: rgba(250,248,244,0.95); padding: 8px 14px;
      border-radius: 8px; border: 2px solid #${zone.color.toString(16).padStart(6, '0')};
      white-space: nowrap; z-index: 5;
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(x, 2.5, z - d/2 - 4);

    return group;
  }

  static createCorridor(corridor, zones, quality = QUALITY_PRESETS.medium) {
    const fromZone = zones.find(z => z.id === corridor.from);
    const toZone = zones.find(z => z.id === corridor.to);
    if (!fromZone || !toZone) return null;

    const group = new THREE.Group();
    group.name = `Corridor-${corridor.from}-${corridor.to}`;

    const fromPos = new THREE.Vector3(...fromZone.position);
    const toPos = new THREE.Vector3(...toZone.position);
    
    // Calculate corridor path (straight with slight curve)
    const midPoint = new THREE.Vector3().addVectors(fromPos, toPos).multiplyScalar(0.5);
    midPoint.y = 0;
    
    const distance = fromPos.distanceTo(toPos);
    const width = 3.5;
    const segments = quality.tubeSegments || 32;
    const radialSegments = Math.max(6, Math.floor(segments / 4));

    // Corridor base
    const path = new THREE.CatmullRomCurve3([
      fromPos.clone().setY(0.05),
      midPoint.clone().setY(0.05).add(new THREE.Vector3(0, 0, distance * 0.05)),
      toPos.clone().setY(0.05)
    ]);
    
    const tubeGeo = new THREE.TubeGeometry(path, segments, width / 2, radialSegments, false);
    const tubeMat = new THREE.MeshStandardMaterial({ 
      color: 0x1a1a14,
      roughness: 0.9,
      metalness: 0.1
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.castShadow = true;
    tube.receiveShadow = true;
    group.add(tube);

    // Utility pipes inside corridor
    corridor.utilities.forEach((utilId, i) => {
      const util = UTILITY_TYPES[utilId];
      const pipeRadius = 0.18;
      const offset = (i - (corridor.utilities.length - 1) / 2) * 0.55;
      
      const pipePath = new THREE.CatmullRomCurve3([
        fromPos.clone().setY(0.6).add(new THREE.Vector3(offset, 0, 0)),
        midPoint.clone().setY(0.6).add(new THREE.Vector3(offset, 0, distance * 0.05)),
        toPos.clone().setY(0.6).add(new THREE.Vector3(offset, 0, 0))
      ]);
      
      const pipeGeo = new THREE.TubeGeometry(pipePath, segments, pipeRadius, radialSegments, false);
      const pipeMat = new THREE.MeshStandardMaterial({ 
        color: util.color,
        roughness: 0.3,
        metalness: 0.6,
        emissive: util.color,
        emissiveIntensity: 0.15
      });
      const pipe = new THREE.Mesh(pipeGeo, pipeMat);
      pipe.castShadow = true;
      group.add(pipe);
      pipe.userData = { utility: utilId, corridor: corridor.from + '-' + corridor.to, baseEmissive: 0.15 };

      // Flow particles - quality-based count
      const count = Math.floor((quality.corridorParticles || 40) / corridor.utilities.length);
      const particleGeo = new THREE.BufferGeometry();
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const sizes = new Float32Array(count);
      const phases = new Float32Array(count);
      
      for (let p = 0; p < count; p++) {
        const t = p / count;
        const pt = pipePath.getPointAt(t);
        positions[p * 3] = pt.x;
        positions[p * 3 + 1] = pt.y;
        positions[p * 3 + 2] = pt.z;
        
        const color = new THREE.Color(util.flowColor);
        colors[p * 3] = color.r;
        colors[p * 3 + 1] = color.g;
        colors[p * 3 + 2] = color.b;
        
        sizes[p] = 0.06 + Math.random() * 0.08;
        phases[p] = Math.random() * Math.PI * 2;
      }
      
      particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      particleGeo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
      
      const particleMat = new THREE.PointsMaterial({
        size: 0.12,
        vertexColors: true,
        transparent: true,
        opacity: 0.8,
        sizeAttenuation: true
      });
      
      const particles = new THREE.Points(particleGeo, particleMat);
      group.add(particles);
      particles.userData = { utility: utilId, pipePath, phases, count, velocities: new Float32Array(count).map(() => 0.8 + Math.random() * 1.2) };
    });

    // Corridor label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-corridor-label';
    labelDiv.innerHTML = `<strong>${corridor.label}</strong><br><small>${corridor.utilities.map(u => UTILITY_TYPES[u].emoji + ' ' + UTILITY_TYPES[u].name).join(' · ')}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 11px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.95); padding: 6px 10px;
      border-radius: 6px; border: 1px solid #d0cec6;
      white-space: nowrap; opacity: 0.8; z-index: 5;
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = midPoint.clone().setY(4);

    return group;
  }
}

// ═══════════════════════════════════════════════════════════════
// NARAD BUTLER — Campus caretaker
// ═══════════════════════════════════════════════════════════════

class NaradButler {
  constructor(scene, zones) {
    this.scene = scene;
    this.zones = zones;
    this.mesh = this.createButler();
    this.scene.add(this.mesh);
    
    this.currentZone = 0;
    this.targetZone = 0;
    this.pathProgress = 0;
    this.state = 'idle'; // idle, walking, inspecting, resting
    this.inspectTarget = null;
    this.inspectTime = 0;
    this.walkSpeed = 4.0;
    this.restSpot = null;
  }

  createButler() {
    const group = new THREE.Group();
    group.name = 'NaradButler';

    // Body
    const bodyGeo = new THREE.BoxGeometry(0.6, 1.4, 0.5);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xc17f59,
      roughness: 0.4,
      metalness: 0.2
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.7;
    body.castShadow = true;
    group.add(body);

    // Head
    const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xf5f0e8,
      roughness: 0.8,
      metalness: 0.05
    });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.75;
    head.castShadow = true;
    group.add(head);

    // Eyes
    const eyeGeo = new THREE.BoxGeometry(0.1, 0.1, 0.02);
    const eyeMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      transparent: true,
      opacity: 1
    });
    for (const x of [-0.12, 0.12]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat.clone());
      eye.position.set(x, 1.77, 0.26);
      group.add(eye);
      eye.userData = { isEye: true };
    }

    // Antenna
    const antGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.35, 6);
    const antMat = new THREE.MeshStandardMaterial({ color: 0x5a534d });
    const antenna = new THREE.Mesh(antGeo, antMat);
    antenna.position.set(0.2, 2.1, 0);
    group.add(antenna);
    
    const tipGeo = new THREE.SphereGeometry(0.05, 6, 6);
    const tipMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      emissive: 0x3b82f6,
      emissiveIntensity: 1
    });
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(0.2, 2.28, 0);
    group.add(tip);
    tip.userData = { isAntennaTip: true };

    // Clipboard
    const clipGeo = new THREE.BoxGeometry(0.35, 0.45, 0.04);
    const clipMat = new THREE.MeshStandardMaterial({ color: 0x1a1a14, roughness: 0.2 });
    const clipboard = new THREE.Mesh(clipGeo, clipMat);
    clipboard.position.set(0.5, 1.1, 0);
    clipboard.rotation.y = -0.4;
    group.add(clipboard);

    // Label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'narad-label';
    labelDiv.innerHTML = '🤖 Narad Butler';
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #c17f59; font: 600 12px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.98); padding: 6px 12px;
      border-radius: 8px; border: 2px solid #c17f59;
      white-space: nowrap; z-index: 20;
      box-shadow: 0 4px 20px rgba(193,127,89,0.3);
      text-shadow: 0 0 10px #c17f59;
    `;
    group.userData.label = labelDiv;
    group.userData.labelOffset = new THREE.Vector3(0, 2.8, 0);

    // Start position at first zone
    const startZone = this.zones[0];
    group.position.set(startZone.position[0], 0, startZone.position[2] - 10);

    return group;
  }

  update(dt, time) {
    // Eye blink
    this.mesh.traverse(child => {
      if (child.userData.isEye) {
        child.scale.y = Math.sin(time * 6) > 0.92 ? 0.1 : 1;
      }
      if (child.userData.isAntennaTip) {
        child.material.emissiveIntensity = 0.6 + Math.sin(time * 3) * 0.4;
      }
      if (child.userData.isBeacon || child.userData.isBeaconRing) {
        child.material.emissiveIntensity = 0.4 + Math.sin(time * 2 + child.userData.phase) * 0.3;
      }
      if (child.userData.isZoneFlag) {
        child.rotation.z = Math.sin(time * 2 + child.userData.phase) * 0.15;
      }
    });

    // State machine
    switch (this.state) {
      case 'idle':
        if (Math.random() < 0.0015) {
          this.targetZone = Math.floor(Math.random() * this.zones.length);
          this.state = 'walking';
        }
        break;
        
      case 'walking':
        this.moveToZone(dt);
        break;
        
      case 'inspecting':
        this.inspectTime += dt;
        this.lookAtTarget();
        if (this.inspectTime > 6 + Math.random() * 6) {
          this.state = 'idle';
          this.inspectTime = 0;
        }
        break;
        
      case 'resting':
        // Sit at central plaza
        if (Math.random() < 0.002) {
          this.targetZone = Math.floor(Math.random() * this.zones.length);
          this.state = 'walking';
        }
        break;
    }

    // Idle bob
    if (this.state === 'idle' || this.state === 'resting') {
      this.mesh.position.y = Math.sin(time * 1.5) * 0.04;
    }

    // Update label position
    if (this.mesh.userData.label) {
      const pos = new THREE.Vector3();
      this.mesh.getWorldPosition(pos);
      pos.add(this.mesh.userData.labelOffset);
      this.updateLabel(pos);
    }
  }

  moveToZone(dt) {
    const zone = this.zones[this.targetZone];
    const targetX = zone.position[0];
    const targetZ = zone.position[2] - 8;
    
    const dx = targetX - this.mesh.position.x;
    const dz = targetZ - this.mesh.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    
    if (dist < 1.5) {
      this.mesh.position.x = targetX;
      this.mesh.position.z = targetZ;
      this.state = Math.random() < 0.7 ? 'inspecting' : 'resting';
      if (this.state === 'inspecting') {
        this.inspectTarget = zone.services[Math.floor(Math.random() * zone.services.length)];
        this.inspectTime = 0;
      } else {
        this.restSpot = { x: targetX, z: targetZ };
      }
    } else {
      const step = this.walkSpeed * dt;
      this.mesh.position.x += (dx / dist) * step;
      this.mesh.position.z += (dz / dist) * step;
      
      const angle = Math.atan2(dx, dz);
      this.mesh.rotation.y = THREE.MathUtils.lerp(this.mesh.rotation.y, angle, 0.1);
      
      // Walk bob
      this.mesh.position.y = Math.sin(Date.now() * 0.008) * 0.08;
    }
  }

  lookAtTarget() {
    if (!this.inspectTarget) return;
    const zone = this.zones[this.targetZone];
    const target = new THREE.Vector3(
      zone.position[0] + this.inspectTarget.pos[0],
      1.5,
      zone.position[2] + this.inspectTarget.pos[1]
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
// MAIN CLASS — Campus Datacenter
// ═══════════════════════════════════════════════════════════════

export class ThreeTower {
  constructor(options = {}) {
    this.container = options.container;
    this.onFloorSelect = options.onFloorSelect || (() => {});
    this.onReadoutUpdate = options.onReadoutUpdate || (() => {});
    this.width = options.width || this.container.clientWidth;
    this.height = options.height || this.container.clientHeight;
    
    // Quality system
    this.qualityName = options.quality || 'auto';
    this.quality = getQualityPreset(this.qualityName);
    
    // Expose quality setter globally
    window.AcharyLabQuality.setQuality = (name) => this.setQuality(name);
    window.AcharyLabQuality.current = this.qualityName;
    
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.composer = null;
    this.ssaopass = null;
    this.bloomPass = null;
    
    this.zones = {};
    this.zoneGroups = {};
    this.pods = {};
    this.corridors = {};
    this.corridorParticles = [];
    
    this.activeZone = null;
    this.hoveredPod = null;
    this.selectedPod = null;
    
    this.clock = new THREE.Clock();
    this.animationId = null;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    
    this.naradButler = null;
    
    // Quality UI
    this.qualityUI = null;
    
    this.init();
  }
  
  setQuality(name) {
    if (name === this.qualityName) return;
    this.qualityName = name;
    this.quality = getQualityPreset(name);
    window.AcharyLabQuality.current = name;
    this.updateQualityUI();
    // Rebuild with new quality
    this.rebuild();
  }
  
  rebuild() {
    // Dispose current scene
    this.disposeSceneOnly();
    // Recreate with new quality
    this.createRenderer();
    this.createScene();
    this.createLighting();
    this.buildCampus();
    this.createPostProcessing();
    this.animate();
  }
  
  disposeSceneOnly() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    
    // Remove all objects from scene
    while (this.scene.children.length > 0) {
      const child = this.scene.children[0];
      this.scene.remove(child);
      child.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.ssaopass = null;
    this.bloomPass = null;
    
    // Clear collections
    this.zones = {};
    this.zoneGroups = {};
    this.pods = {};
    this.corridors = {};
    this.corridorParticles = [];
    
    if (this.naradButler) {
      this.naradButler.dispose();
      this.naradButler = null;
    }
  }
  
  async init() {
    this.createRenderer();
    this.createScene();
    this.createCamera();
    this.createControls();
    this.createLighting();
    this.buildCampus();
    this.createNaradButler();
    this.createPostProcessing();
    this.createQualityUI();
    this.setupEventListeners();
    this.animate();
    
    window.addEventListener('resize', () => this.onResize());
  }
  
  createRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.createCanvas(),
        antialias: this.quality.antialias,
        alpha: true,
        powerPreference: 'high-performance',
        logarithmicDepthBuffer: true
      });
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(this.quality.pixelRatio);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = this.quality.toneMapping;
      this.renderer.toneMappingExposure = this.quality.exposure;
      this.renderer.outputColorSpace = LinearSRGBColorSpace;
      this.renderer.physicallyCorrectLights = true;
      
      // Log quality settings
      console.log('[Campus] Quality:', this.qualityName, this.quality.name, {
        pixelRatio: this.quality.pixelRatio,
        shadowMapSize: this.quality.shadowMapSize,
        ssao: this.quality.ssao,
        bloom: this.quality.bloom,
        particleCount: this.quality.particleCount,
      });
    } catch (e) {
      console.error('[Campus] WebGLRenderer failed:', e);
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
    this.scene.background = new THREE.Color(0x87ceeb); // Sky blue
    this.scene.fog = new THREE.FogExp2(0x87ceeb, 0.003);
  }
  
  createCamera() {
    const aspect = this.width / this.height;
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 500);
    this.camera.position.set(0, 60, 70);
    this.camera.lookAt(0, 0, 0);
  }
  
  createControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.enablePan = true;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 200;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.01;
    this.controls.minPolarAngle = 0.15;
    this.controls.target.set(0, 0, 0);
    this.controls.autoRotate = !this.reduceMotion;
    this.controls.autoRotateSpeed = 0.15;
  }
  
  createLighting() {
    // Sun
    const sun = new THREE.DirectionalLight(0xffffee, 2.5);
    sun.position.set(80, 120, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 4096;
    sun.shadow.mapSize.height = 4096;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 300;
    sun.shadow.camera.left = -80;
    sun.shadow.camera.right = 80;
    sun.shadow.camera.top = 80;
    sun.shadow.camera.bottom = -80;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.sun = sun;
    
    // Ambient
    const ambient = new THREE.AmbientLight(0xf5f0e8, 0.8);
    this.scene.add(ambient);
    
    // Hemisphere
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0xf0ebe0, 0.6);
    this.scene.add(hemi);
    
    // Zone accent lights
    ZONES.forEach(zone => {
      const accent = new THREE.PointLight(zone.color, 80, 40, 2);
      accent.position.set(zone.position[0], 20, zone.position[2]);
      this.scene.add(accent);
    });
  }
  
  buildCampus() {
    const campusGroup = new THREE.Group();
    campusGroup.name = 'AcharyLabCampus';
    
    // Central plaza
    this.createCentralPlaza(campusGroup);
    
    // Zone grounds
    ZONES.forEach(zone => {
      const ground = VoxelBuilder.createZoneGround(zone);
      campusGroup.add(ground);
      this.zoneGroups[zone.id] = ground;
    });
    
    // Service pods
    ZONES.forEach(zone => {
      zone.services.forEach(service => {
        const pod = VoxelBuilder.createServicePod(service, zone.position, zone.bgColor);
        campusGroup.add(pod);
        this.pods[service.id] = pod;
        pod.userData.zoneId = zone.id;
      });
    });
    
    // Corridors
    CORRIDORS.forEach(corridor => {
      const corridorMesh = VoxelBuilder.createCorridor(corridor, ZONES, this.quality);
      if (corridorMesh) {
        campusGroup.add(corridorMesh);
        this.corridors[corridor.from + '-' + corridor.to] = corridorMesh;
        
        // Store particles for animation
        corridorMesh.traverse(child => {
          if (child.isPoints && child.userData.utility) {
            this.corridorParticles.push(child);
          }
        });
      }
    });
    
    // Perimeter fence
    this.createPerimeterFence(campusGroup);
    
    this.scene.add(campusGroup);
    this.campusGroup = campusGroup;
  }
  
  createCentralPlaza(group) {
    const plazaGeo = new THREE.CylinderGeometry(12, 12, 0.2, 32);
    const plazaMat = new THREE.MeshStandardMaterial({ 
      color: 0xd0cec6,
      roughness: 0.8,
      metalness: 0.1
    });
    const plaza = new THREE.Mesh(plazaGeo, plazaMat);
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.02;
    plaza.receiveShadow = true;
    group.add(plaza);
    
    // Central fountain / monument
    const fountainGeo = new THREE.CylinderGeometry(2, 3, 4, 16);
    const fountainMat = new THREE.MeshStandardMaterial({ 
      color: 0x3b82f6,
      roughness: 0.2,
      metalness: 0.3,
      transparent: true,
      opacity: 0.3
    });
    const fountain = new THREE.Mesh(fountainGeo, fountainMat);
    fountain.position.y = 2;
    group.add(fountain);
    
    // Water jet particles
    const jetGeo = new THREE.BufferGeometry();
    const count = this.quality.fountainParticles || 100;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count);
    
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 2;
      positions[i * 3 + 1] = Math.random() * 4;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 2;
      velocities[i] = 2 + Math.random() * 3;
    }
    
    jetGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const jetMat = new THREE.PointsMaterial({
      size: 0.08,
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.6,
      sizeAttenuation: true
    });
    const jet = new THREE.Points(jetGeo, jetMat);
    jet.position.y = 2;
    group.add(jet);
    jet.userData = { isFountain: true, velocities, basePositions: positions.slice() };
    
    // Plaza label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-plaza-label';
    labelDiv.innerHTML = `<strong>🏛️ CENTRAL PLAZA</strong><br><small>AcharyLab Campus Hub</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 600 14px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.95); padding: 8px 14px;
      border-radius: 8px; border: 2px solid #3b82f6;
      white-space: nowrap; z-index: 5;
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(0, 6, -18);
  }
  
  createPerimeterFence(group) {
    const radius = 65;
    const segments = 64;
    const fenceGeo = new THREE.RingGeometry(radius - 1, radius + 1, segments);
    const fenceMat = new THREE.MeshStandardMaterial({ 
      color: 0x5a534d,
      roughness: 0.7,
      metalness: 0.2,
      side: THREE.DoubleSide
    });
    const fence = new THREE.Mesh(fenceGeo, fenceMat);
    fence.rotation.x = -Math.PI / 2;
    fence.position.y = 0.1;
    group.add(fence);
    
    // Gate markers at cardinal directions
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI / 2) - Math.PI / 4;
      const gateGeo = new THREE.BoxGeometry(6, 3, 0.5);
      const gateMat = new THREE.MeshStandardMaterial({ color: 0x5a534d, roughness: 0.6 });
      const gate = new THREE.Mesh(gateGeo, gateMat);
      gate.position.set(Math.cos(angle) * (radius + 2), 1.5, Math.sin(angle) * (radius + 2));
      gate.rotation.y = angle;
      group.add(gate);
      
      const gateLabel = document.createElement('div');
      gateLabel.className = 'campus-gate-label';
      gateLabel.innerHTML = `<small>GATE ${i + 1}</small>`;
      gateLabel.style.cssText = `
        position: absolute; pointer-events: none;
        color: #5a534d; font: 500 10px "JetBrains Mono", monospace;
        background: rgba(250,248,244,0.9); padding: 2px 8px;
        border-radius: 4px; white-space: nowrap; opacity: 0.7;
      `;
      gate.userData.label = gateLabel;
      gate.userData.labelPos = new THREE.Vector3(Math.cos(angle) * (radius + 2), 4, Math.sin(angle) * (radius + 2));
    }
  }
  
  createNaradButler() {
    this.naradButler = new NaradButler(this.scene, ZONES);
    this.naradButler.setCameraAndRenderer(this.camera, this.renderer);
  }
  
  createQualityUI() {
    const container = document.createElement('div');
    container.id = 'quality-ui';
    container.style.cssText = `
      position: fixed; bottom: 20px; right: 20px; z-index: 1000;
      background: rgba(250,248,244,0.98); border: 1px solid #d0cec6;
      border-radius: 12px; padding: 12px; font: 12px "JetBrains Mono", monospace;
      box-shadow: 0 8px 32px rgba(0,0,0,0.12); color: #1a1a14;
      min-width: 200px;
    `;
    
    const presets = ['auto', ...QUALITY_ORDER];
    const labels = {
      auto: 'Auto (Detect)',
      low: 'Low (Performance)',
      medium: 'Medium (Balanced)',
      high: 'High (Quality)',
      ultra: 'Ultra (Maximum)',
      '8k': '8K (Cinematic)',
    };
    
    container.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <strong style="color:#c17f59;">⚙️ Quality</strong>
        <span id="quality-current" style="color:#5a534d;font-size:11px;">(${this.quality.name})</span>
      </div>
      <select id="quality-select" style="
        width:100%; padding:8px 10px; border:1px solid #d0cec6;
        border-radius:6px; background:#faf8f4; color:#1a1a14;
        font:12px 'JetBrains Mono', monospace; cursor:pointer;
      ">
        ${presets.map(p => `<option value="${p}" ${p === this.qualityName ? 'selected' : ''}>${labels[p]}</option>`).join('')}
      </select>
      <div style="margin-top:8px;padding-top:8px;border-top:1px solid #e2e0da;display:flex;gap:8px;justify-content:flex-end;">
        <button id="quality-benchmark" style="
          padding:6px 12px; background:#c17f59; color:#fff; border:none;
          border-radius:4px; font:11px 'JetBrains Mono', monospace; cursor:pointer;
        ">Benchmark</button>
      </div>
    `;
    
    this.container.appendChild(container);
    this.qualityUI = container;
    
    const select = container.querySelector('#quality-select');
    select.addEventListener('change', (e) => {
      this.setQuality(e.target.value);
    });
    
    const benchBtn = container.querySelector('#quality-benchmark');
    benchBtn.addEventListener('click', () => this.runBenchmark());
  }
  
  updateQualityUI() {
    if (!this.qualityUI) return;
    const select = this.qualityUI.querySelector('#quality-select');
    const current = this.qualityUI.querySelector('#quality-current');
    if (select) select.value = this.qualityName;
    if (current) current.textContent = `(${this.quality.name})`;
  }
  
  async runBenchmark() {
    const btn = this.qualityUI.querySelector('#quality-benchmark');
    const originalText = btn.textContent;
    btn.textContent = 'Running...';
    btn.disabled = true;
    
    const frames = 60;
    const start = performance.now();
    for (let i = 0; i < frames; i++) {
      this.renderer.render(this.scene, this.camera);
      await new Promise(r => requestAnimationFrame(r));
    }
    const elapsed = performance.now() - start;
    const fps = (frames / elapsed * 1000).toFixed(1);
    
    btn.textContent = `${fps} FPS`;
    setTimeout(() => {
      btn.textContent = originalText;
      btn.disabled = false;
    }, 3000);
  }
  
  createPostProcessing() {
    this.composer = new EffectComposer(this.renderer);
    
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);
    
    if (this.quality.ssao) {
      this.ssaopass = new SSAOPass(this.scene, this.camera, this.width, this.height);
      this.ssaopass.kernelRadius = this.quality.ssaoRadius;
      this.ssaopass.minDistance = 0.001;
      this.ssaopass.maxDistance = 0.2;
      this.composer.addPass(this.ssaopass);
    }
    
    if (this.quality.bloom) {
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.width, this.height),
        this.quality.bloomStrength, 0.5, 0.85
      );
      this.composer.addPass(this.bloomPass);
    }
    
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
    
    // Check pod intersection
    const podMeshes = Object.values(this.pods);
    const intersects = this.raycaster.intersectObjects(podMeshes, true);
    
    if (intersects.length > 0) {
      let podMesh = intersects[0].object;
      while (podMesh.parent && !podMesh.userData.service) {
        podMesh = podMesh.parent;
      }
      if (podMesh.userData.service && podMesh.userData.service.id !== this.hoveredPod) {
        this.hoveredPod = podMesh.userData.service.id;
        this.highlightPod(this.hoveredPod, true);
      }
    } else if (this.hoveredPod) {
      this.highlightPod(this.hoveredPod, false);
      this.hoveredPod = null;
    }
  }
  
  onClick(event) {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const podMeshes = Object.values(this.pods);
    const intersects = this.raycaster.intersectObjects(podMeshes, true);
    
    if (intersects.length > 0) {
      let podMesh = intersects[0].object;
      while (podMesh.parent && !podMesh.userData.service) {
        podMesh = podMesh.parent;
      }
      if (podMesh.userData.service) {
        this.selectPod(podMesh.userData.service.id);
      }
    } else {
      this.selectPod(null);
    }
  }
  
  onPointerLeave() {
    if (this.hoveredPod) {
      this.highlightPod(this.hoveredPod, false);
      this.hoveredPod = null;
    }
  }
  
  onKeyDown(event) {
    if (event.key === 'Escape') {
      this.selectPod(null);
      this.selectZone(null);
    }
    if (event.key >= '1' && event.key <= '4') {
      const keys = ['data-tier', 'ai-tier', 'edge-tier', 'external'];
      this.selectZone(keys[parseInt(event.key) - 1]);
    }
    if (event.key === '0') {
      this.triggerOutageSimulation();
    }
    if (event.key === 'n' || event.key === 'N') {
      this.focusOnNarad();
    }
    if (event.key === 'c' || event.key === 'C') {
      // Focus on central plaza
      this.controls.target.set(0, 0, 0);
    }
    if (event.key === 'q' || event.key === 'Q') {
      // Cycle quality
      const idx = QUALITY_ORDER.indexOf(this.qualityName);
      const next = QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length];
      this.setQuality(next);
    }
  }
  
  highlightPod(podId, highlight) {
    const pod = this.pods[podId];
    if (!pod) return;
    
    pod.traverse(child => {
      if (child.isMesh && child.material) {
        if (highlight) {
          child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
          child.material.emissive.setHex(0xc17f59);
          child.material.emissiveIntensity = 0.3;
        } else if (pod.userData.service.id !== this.selectedPod) {
          child.material.emissiveIntensity = 0;
        }
      }
    });
    
    if (pod.userData.label) {
      pod.userData.label.style.opacity = highlight ? '1' : '0';
      pod.userData.label.style.transform = highlight ? 'translate(-50%, -100%) scale(1.02)' : 'translate(-50%, -100%)';
      pod.userData.label.style.borderColor = highlight ? '#c17f59' : `#${pod.userData.service.color.toString(16).padStart(6, '0')}`;
    }
  }
  
  selectPod(podId) {
    this.selectedPod = this.selectedPod === podId ? null : podId;
    
    Object.values(this.pods).forEach(pod => {
      const isSelected = pod.userData.service?.id === this.selectedPod;
      const isHovered = pod.userData.service?.id === this.hoveredPod;
      
      pod.traverse(child => {
        if (child.isMesh && child.material) {
          if (isSelected) {
            child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
            child.material.emissive.setHex(0xc17f59);
            child.material.emissiveIntensity = 0.5;
          } else if (isHovered) {
            child.material.emissiveIntensity = 0.3;
          } else {
            child.material.emissiveIntensity = 0;
          }
        }
      });
      
      if (pod.userData.label) {
        pod.userData.label.style.opacity = isSelected || isHovered ? '1' : '0';
        pod.userData.label.style.fontWeight = isSelected ? '700' : '500';
        pod.userData.label.style.borderColor = isSelected ? '#c17f59' : 
          isHovered ? '#c17f59' : `#${pod.userData.service.color.toString(16).padStart(6, '0')}`;
        pod.userData.label.style.boxShadow = isSelected ? '0 4px 24px rgba(193,127,89,0.4)' : 
          isHovered ? '0 4px 20px rgba(0,0,0,0.12)' : '0 4px 20px rgba(0,0,0,0.12)';
      }
    });
    
    this.updateReadout();
  }
  
  selectZone(zoneId) {
    this.activeZone = this.activeZone === zoneId ? null : zoneId;
    
    Object.keys(this.zoneGroups).forEach(key => {
      const zoneGroup = this.zoneGroups[key];
      const isActive = key === this.activeZone;
      
      zoneGroup.traverse(child => {
        if (child.isMesh && child.material) {
          child.material.opacity = isActive ? 1 : 0.25;
          child.material.transparent = !isActive;
          child.material.depthWrite = isActive;
        }
      });
      
      // Also fade pods in this zone
      ZONES.find(z => z.id === key)?.services.forEach(s => {
        const pod = this.pods[s.id];
        if (pod) {
          pod.traverse(child => {
            if (child.isMesh && child.material) {
              child.material.opacity = isActive ? 1 : 0.25;
              child.material.transparent = !isActive;
            }
          });
        }
      });
      
      if (zoneGroup.userData.label) {
        zoneGroup.userData.label.style.opacity = isActive ? '1' : '0.4';
        zoneGroup.userData.label.style.fontWeight = isActive ? '700' : '500';
      }
    });
    
    this.onFloorSelect(this.activeZone);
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
    const zoneIds = ['data-tier', 'ai-tier', 'edge-tier'];
    let i = 0;
    
    const cascade = () => {
      if (i >= zoneIds.length) return;
      
      const zoneId = zoneIds[i];
      const zone = ZONES.find(z => z.id === zoneId);
      if (zone) {
        zone.services.forEach(s => {
          const pod = this.pods[s.id];
          if (pod) {
            pod.traverse(child => {
              if (child.isMesh && child.material) {
                child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
                child.material.emissive.setHex(0xe5484d);
                child.material.emissiveIntensity = 0.8;
              }
            });
          }
        });
      }
      
      i++;
      setTimeout(cascade, 1000);
    };
    
    cascade();
    
    setTimeout(() => {
      Object.values(this.pods).forEach(pod => {
        pod.traverse(child => {
          if (child.isMesh) {
            child.material.opacity = 1;
            child.material.transparent = false;
            child.material.depthWrite = true;
            if (child.material.emissive) child.material.emissiveIntensity = 0;
          }
        });
      });
      Object.values(this.zoneGroups).forEach(zone => {
        zone.traverse(child => {
          if (child.isMesh) {
            child.material.opacity = 1;
            child.material.transparent = false;
            child.material.depthWrite = true;
          }
        });
      });
      this.activeZone = null;
      this.selectedPod = null;
      this.updateReadout();
    }, 6000);
  }
  
  updateReadout() {
    let text = '';
    if (this.selectedPod) {
      const pod = this.pods[this.selectedPod];
      if (pod) {
        const s = pod.userData.service;
        const m = s.metrics || {};
        text = `🔍 ${s.icon} ${s.name} — ${s.details}`;
        if (m.cpu !== undefined) {
          text += ` | CPU ${m.cpu}% · MEM ${m.mem}% · DISK ${m.disk}% · NET ${m.net} Mbps`;
        }
      }
    } else if (this.activeZone) {
      const zone = ZONES.find(z => z.id === this.activeZone);
      if (zone) {
        const healthy = zone.services.filter(s => s.status === 'healthy').length;
        text = `🏛️ ${zone.emoji} ${zone.label} — ${zone.subtitle} · ${zone.services.length} services (${healthy} healthy)`;
      }
    } else {
      const totalServices = ZONES.reduce((sum, z) => sum + z.services.length, 0);
      const healthy = ZONES.reduce((sum, z) => sum + z.services.filter(s => s.status === 'healthy').length, 0);
      text = `ACHARYLAB CAMPUS — ${ZONES.length} zones · ${totalServices} services (${healthy} healthy) · 1-4 zones · 0 outage · N Narad · C plaza`;
    }
    this.onReadoutUpdate(text);
  }
  
  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());
    
    const dt = this.clock.getDelta();
    const time = this.clock.getElapsedTime();
    
    // Animate pod blinkenlights
    Object.values(this.pods).forEach(pod => {
      pod.traverse(child => {
        if (child.userData?.blink) {
          const blink = Math.sin(time * 4 + child.userData.phase) * 0.5 + 0.5;
          child.material.opacity = 0.2 + blink * 0.6;
          child.material.color.setHex(child.userData.baseColor);
        }
        if (child.userData?.isBeacon) {
          const pulse = Math.sin(time * 2 + (child.userData.phase || 0)) * 0.5 + 0.5;
          child.scale.setScalar(0.9 + pulse * 0.15);
          child.material.emissiveIntensity = 0.4 + pulse * 0.4;
        }
        if (child.userData?.isBeaconRing) {
          child.scale.setScalar(1 + Math.sin(time * 1.5 + (child.userData.phase || 0)) * 0.3);
          child.material.opacity = 0.2 + Math.sin(time * 1.5 + (child.userData.phase || 0)) * 0.2;
        }
      });
    });
    
    // Animate corridor particles
    this.corridorParticles.forEach(particles => {
      if (!particles.userData.velocities) return;
      const positions = particles.geometry.attributes.position.array;
      const phases = particles.userData.phases;
      const velocities = particles.userData.velocities;
      const pipePath = particles.userData.pipePath;
      
      for (let i = 0; i < particles.userData.count; i++) {
        positions[i * 3 + 1] += velocities[i] * dt;
        
        // Wobble
        const phase = phases[i] + time;
        positions[i * 3] += Math.sin(phase) * 0.05;
        positions[i * 3 + 2] += Math.cos(phase) * 0.05;
        
        // Loop
        if (positions[i * 3 + 1] > 8) {
          positions[i * 3 + 1] = 0.6;
          velocities[i] = 0.8 + Math.random() * 1.2;
        }
      }
      
      particles.geometry.attributes.position.needsUpdate = true;
      particles.material.opacity = 0.5 + Math.sin(time * 1.5) * 0.3;
    });
    
    // Animate corridor pipes emissive
    Object.values(this.corridors).forEach(corridor => {
      corridor.traverse(child => {
        if (child.isMesh && child.userData.utility) {
          const pulse = Math.sin(time * 2 + (child.userData.phase || 0)) * 0.5 + 0.5;
          child.material.emissiveIntensity = child.userData.baseEmissive + pulse * 0.3;
        }
      });
    });
    
    // Animate fountain
    this.campusGroup.traverse(child => {
      if (child.userData?.isFountain) {
        const positions = child.geometry.attributes.position.array;
        const velocities = child.userData.velocities;
        const basePositions = child.userData.basePositions;
        
        for (let i = 0; i < basePositions.length / 3; i++) {
          positions[i * 3 + 1] += velocities[i] * dt * 0.5;
          if (positions[i * 3 + 1] > basePositions[i * 3 + 1] + 4) {
            positions[i * 3] = basePositions[i * 3];
            positions[i * 3 + 1] = basePositions[i * 3 + 1];
            positions[i * 3 + 2] = basePositions[i * 3 + 2];
            velocities[i] = 2 + Math.random() * 3;
          }
        }
        child.geometry.attributes.position.needsUpdate = true;
      }
      if (child.userData?.isZoneFlag) {
        child.rotation.z = Math.sin(time * 1.5 + (child.userData.phase || 0)) * 0.1;
      }
    });
    
    // Animate Narad Butler
    if (this.naradButler) {
      this.naradButler.update(dt, time);
    }
    
    // Camera auto-rotate
    if (this.controls.autoRotate && !this.activeZone && !this.selectedPod) {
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
    // Pod labels
    Object.values(this.pods).forEach(pod => {
      if (pod.userData.label && pod.userData.labelPos) {
        const screen = this.worldToScreen(pod.userData.labelPos);
        if (screen) {
          pod.userData.label.style.left = `${screen.x}px`;
          pod.userData.label.style.top = `${screen.y}px`;
          pod.userData.label.style.transform = 'translate(-50%, -100%)';
          pod.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Zone labels
    Object.values(this.zoneGroups).forEach(zone => {
      if (zone.userData.label && zone.userData.labelPos) {
        const screen = this.worldToScreen(zone.userData.labelPos);
        if (screen) {
          zone.userData.label.style.left = `${screen.x}px`;
          zone.userData.label.style.top = `${screen.y}px`;
          zone.userData.label.style.transform = 'translate(-50%, -50%)';
          zone.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Corridor labels
    Object.values(this.corridors).forEach(corridor => {
      if (corridor.userData.label && corridor.userData.labelPos) {
        const screen = this.worldToScreen(corridor.userData.labelPos);
        if (screen) {
          corridor.userData.label.style.left = `${screen.x}px`;
          corridor.userData.label.style.top = `${screen.y}px`;
          corridor.userData.label.style.transform = 'translate(-50%, -50%)';
          corridor.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Plaza label
    this.campusGroup.traverse(child => {
      if (child.userData?.label && child.userData.labelPos) {
        const screen = this.worldToScreen(child.userData.labelPos);
        if (screen) {
          child.userData.label.style.left = `${screen.x}px`;
          child.userData.label.style.top = `${screen.y}px`;
          child.userData.label.style.transform = 'translate(-50%, -50%)';
          child.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
      if (child.userData?.gateLabel && child.userData.labelPos) {
        const screen = this.worldToScreen(child.userData.labelPos);
        if (screen) {
          child.userData.gateLabel.style.left = `${screen.x}px`;
          child.userData.gateLabel.style.top = `${screen.y}px`;
          child.userData.gateLabel.style.transform = 'translate(-50%, -50%)';
          child.userData.gateLabel.style.display = screen.visible ? 'block' : 'none';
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
  setFloor(floorKey) { this.selectZone(floorKey); }
  getActiveFloor() { return this.activeZone; }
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
    
    if (this.naradButler) this.naradButler.dispose();
    if (this.composer) this.composer.dispose();
  }
}

export default ThreeTower;