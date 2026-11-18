/**
 * AcharyLab Campus — Premium 3D IT Park Campus
 * Cinematic open-air datacenter park with detailed pods, realistic environment,
 * animated utility flows, and Narad Butler as caretaker.
 * Three.js + vanilla ES modules via importmap — Awwwards-tier quality
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ACESFilmicToneMapping, LinearSRGBColorSpace, CineonToneMapping } from 'three';

// ═══════════════════════════════════════════════════════════════
// QUALITY PRESETS — Auto-detect + user selectable (cinematic tiers)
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
    particleCount: 15,
    corridorParticles: 15,
    fountainParticles: 25,
    geometryDetail: 4,
    tubeSegments: 8,
    antialias: false,
    toneMapping: THREE.LinearToneMapping,
    exposure: 1.0,
    envMapResolution: 128,
    enableSSR: false,
    enableVolumetric: false,
    lodBias: 2.0,
  },
  medium: {
    name: 'Medium (Balanced)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
    shadowMapSize: 2048,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 8,
    bloomStrength: 0.18,
    particleCount: 35,
    corridorParticles: 35,
    fountainParticles: 50,
    geometryDetail: 8,
    tubeSegments: 16,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
    envMapResolution: 256,
    enableSSR: false,
    enableVolumetric: false,
    lodBias: 1.0,
  },
  high: {
    name: 'High (Quality)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    shadowMapSize: 4096,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 12,
    bloomStrength: 0.25,
    particleCount: 70,
    corridorParticles: 60,
    fountainParticles: 100,
    geometryDetail: 16,
    tubeSegments: 24,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
    envMapResolution: 512,
    enableSSR: true,
    enableVolumetric: true,
    lodBias: 0.5,
  },
  ultra: {
    name: 'Ultra (Maximum)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2.5),
    shadowMapSize: 8192,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 16,
    bloomStrength: 0.3,
    particleCount: 130,
    corridorParticles: 100,
    fountainParticles: 200,
    geometryDetail: 24,
    tubeSegments: 32,
    antialias: true,
    toneMapping: ACESFilmicToneMapping,
    exposure: 1.0,
    envMapResolution: 1024,
    enableSSR: true,
    enableVolumetric: true,
    lodBias: 0.25,
  },
  '8k': {
    name: '8K (Cinematic)',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 3),
    shadowMapSize: 16384,
    shadowBlur: true,
    ssao: true,
    bloom: true,
    ssaoRadius: 24,
    bloomStrength: 0.35,
    particleCount: 250,
    corridorParticles: 180,
    fountainParticles: 350,
    geometryDetail: 32,
    tubeSegments: 48,
    antialias: true,
    toneMapping: CineonToneMapping,
    exposure: 0.95,
    envMapResolution: 2048,
    enableSSR: true,
    enableVolumetric: true,
    lodBias: 0.1,
  },
};

const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra', '8k'];

function detectQuality() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) return 'low';
  
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const isMobile = /Mobi|Android/i.test(navigator.userAgent);
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  const gpuRenderer = gl.getParameter(gl.RENDERER) || '';
  const isIntegrated = /intel|amd|apple|mali|adreno|angle/i.test(gpuRenderer.toLowerCase());
  
  renderer.dispose();
  
  if (isMobile || cores < 4 || memory < 4 || isIntegrated) return 'low';
  if (cores >= 16 && memory >= 32 && !isIntegrated) return 'ultra';
  if (cores >= 12 && memory >= 16) return 'high';
  if (cores >= 8 && memory >= 8) return 'high';
  return 'medium';
}

function getQualityPreset(name) {
  if (name === 'auto') return QUALITY_PRESETS[detectQuality()];
  return QUALITY_PRESETS[name] || QUALITY_PRESETS.medium;
}

window.AcharyLabQuality = {
  presets: QUALITY_PRESETS,
  order: QUALITY_ORDER,
  detect: detectQuality,
  current: 'auto',
  setQuality: null,
};

// ═══════════════════════════════════════════════════════════════
// CAMPUS DATA MODEL — Horizontal societies with detailed services
// ═══════════════════════════════════════════════════════════════

const SOCIETIES = [
  {
    id: 'data-society',
    label: 'DATA SOCIETY',
    subtitle: 'oradb · 140.245.227.176',
    color: 0x3b82f6,
    emoji: '🗄️',
    position: [-45, 0, -35],
    size: [35, 35],
    bgColor: 0xeff6ff,
    borderColor: 0x3b82f6,
    services: [
      { id: 'pg', name: 'PostgreSQL 16', type: 'database', icon: '🗄️', pos: [-9, 0, -9], size: [4.5, 4.5], color: 0x2563eb, status: 'healthy', details: 'Primary · 16.4 · 2.1TB · 99.99%', metrics: { cpu: 34, mem: 67, disk: 72, net: 1200, req: 45000, latency: 2.1 } },
      { id: 'replica', name: 'PG Replica', type: 'database', icon: '🗄️', pos: [-2.5, 0, -9], size: [4, 4], color: 0x3b82f6, status: 'healthy', details: 'Hot standby · Async · 12ms lag', metrics: { cpu: 18, mem: 45, disk: 72, net: 800, req: 22000, latency: 1.8 } },
      { id: 'pgpool', name: 'PgBouncer', type: 'proxy', icon: '🔀', pos: [4, 0, -9], size: [3.5, 3.5], color: 0x06b6d4, status: 'healthy', details: 'Pool · 500 max · 98% hit', metrics: { cpu: 12, mem: 23, disk: 5, net: 2400, req: 180000, latency: 0.8 } },
      { id: 'redis', name: 'Redis Cluster', type: 'cache', icon: '⚡', pos: [10.5, 0, -9], size: [4.5, 4.5], color: 0xdc2626, status: 'healthy', details: '6 shards · 48GB · 1.2M ops/s', metrics: { cpu: 45, mem: 78, disk: 12, net: 3200, req: 1200000, latency: 0.3 } },
      { id: 'postgrest', name: 'PostgREST', type: 'api', icon: '🌐', pos: [-9, 0, -2.5], size: [4, 4], color: 0x059669, status: 'healthy', details: 'Auto REST · 12k req/s · JWT', metrics: { cpu: 28, mem: 34, disk: 8, net: 1800, req: 12000, latency: 4.2 } },
      { id: 'auth', name: 'Better-Auth', type: 'auth', icon: '🔐', pos: [-2.5, 0, -2.5], size: [4, 4], color: 0x7c3aed, status: 'healthy', details: 'OIDC · Passkeys · 45k users', metrics: { cpu: 22, mem: 41, disk: 12, net: 900, req: 8500, latency: 12.5 } },
      { id: 'mail', name: 'Mail Relay', type: 'service', icon: '📧', pos: [4, 0, -2.5], size: [3.5, 3.5], color: 0xf59e0b, status: 'healthy', details: 'Postfix · DKIM · 8.2k/day', metrics: { cpu: 8, mem: 15, disk: 22, net: 120, req: 95, latency: 45 } },
      { id: 'sampada', name: 'Sampada API', type: 'app', icon: '📦', pos: [10.5, 0, -2.5], size: [4.5, 4.5], color: 0x22c55e, status: 'healthy', details: 'Inventory · Go 1.22 · 3 pods', metrics: { cpu: 31, mem: 52, disk: 18, net: 650, req: 3200, latency: 8.7 } },
      { id: 'bepara', name: 'Bepara API', type: 'api', icon: '🔌', pos: [-9, 0, 4], size: [4, 4], color: 0x0d9488, status: 'healthy', details: 'Payments · Rust · 99.995%', metrics: { cpu: 19, mem: 28, disk: 10, net: 1100, req: 5400, latency: 3.1 } },
      { id: 'sadhan', name: 'Sadhan Server', type: 'app', icon: '🛠️', pos: [-2.5, 0, 4], size: [4, 4], color: 0x6366f1, status: 'healthy', details: 'Workflows · Python 3.12 · Celery', metrics: { cpu: 38, mem: 61, disk: 34, net: 420, req: 1800, latency: 15.2 } },
      { id: 'gatus', name: 'Gatus Monitor', type: 'monitoring', icon: '📊', pos: [4, 0, 4], size: [3.5, 3.5], color: 0xeab308, status: 'healthy', details: 'Health checks · 142 endpoints · 30s', metrics: { cpu: 6, mem: 18, disk: 8, net: 280, req: 284, latency: 0.9 } },
      { id: 'backup', name: 'Barman Backup', type: 'storage', icon: '💾', pos: [10.5, 0, 4], size: [4.5, 4.5], color: 0x64748b, status: 'healthy', details: 'WAL-G · S3 · 4hr RPO · 15min RTO', metrics: { cpu: 14, mem: 22, disk: 89, net: 560, req: 24, latency: 120 } },
    ],
    connections: [
      { from: 'pg', to: 'replica', type: 'replication', color: 0x3b82f6, bandwidth: '1.2 Gbps', protocol: 'PostgreSQL Streaming' },
      { from: 'pg', to: 'pgpool', type: 'proxy', color: 0x06b6d4, bandwidth: '800 Mbps', protocol: 'TCP 6432' },
      { from: 'pgpool', to: 'postgrest', type: 'api', color: 0x059669, bandwidth: '1.2 Gbps', protocol: 'HTTP/REST' },
      { from: 'pg', to: 'backup', type: 'backup', color: 0x64748b, bandwidth: '400 Mbps', protocol: 'WAL-G/S3' },
      { from: 'redis', to: 'sampada', type: 'cache', color: 0xdc2626, bandwidth: '2.4 Gbps', protocol: 'Redis Protocol' },
      { from: 'auth', to: 'postgrest', type: 'auth', color: 0x7c3aed, bandwidth: '200 Mbps', protocol: 'JWT/OIDC' },
    ]
  },
  {
    id: 'ai-society',
    label: 'AI SOCIETY',
    subtitle: 'oradev · 68.233.97.153',
    color: 0x7c3aed,
    emoji: '🧠',
    position: [15, 0, -35],
    size: [35, 35],
    bgColor: 0xf5f0ff,
    borderColor: 0x7c3aed,
    services: [
      { id: 'mcp', name: 'MCP Hub', type: 'ai', icon: '🧠', pos: [-9, 0, -9], size: [5, 5], color: 0xf59e0b, status: 'healthy', details: 'Model Context · 12 servers · SSE+stdio', metrics: { cpu: 42, mem: 58, disk: 15, net: 900, req: 1200, latency: 45 } },
      { id: 'ttyd', name: 'ttyd Terminal', type: 'terminal', icon: '💻', pos: [-2.5, 0, -9], size: [4, 4], color: 0x22c55e, status: 'healthy', details: 'Web SSH · 50 sessions · TLS', metrics: { cpu: 9, mem: 24, disk: 4, net: 180, req: 50, latency: 8 } },
      { id: 'pihole', name: 'Pi-hole', type: 'dns', icon: '🕳️', pos: [4, 0, -9], size: [3.5, 3.5], color: 0x3498db, status: 'healthy', details: 'Ad blocking · 1.2M domains · 87% hit', metrics: { cpu: 5, mem: 12, disk: 8, net: 4500, req: 45000, latency: 1.2 } },
      { id: 'unbound', name: 'Unbound DNS', type: 'dns', icon: '🔍', pos: [10.5, 0, -9], size: [3.5, 3.5], color: 0xa78bfa, status: 'healthy', details: 'Recursive · DNSSEC · 45k qps', metrics: { cpu: 8, mem: 18, disk: 6, net: 3200, req: 45000, latency: 1.5 } },
      { id: 'tailscale', name: 'Tailscale', type: 'network', icon: '🔗', pos: [-9, 0, -2.5], size: [4, 4], color: 0x059669, status: 'healthy', details: 'Mesh VPN · DERP relay · 34 nodes', metrics: { cpu: 11, mem: 26, disk: 3, net: 850, req: 340, latency: 18 } },
      { id: 'fail2ban', name: 'fail2ban', type: 'security', icon: '🛡️', pos: [-2.5, 0, -2.5], size: [3.5, 3.5], color: 0x94a3b8, status: 'healthy', details: 'IDPS · 23 jails · 1.2k bans/day', metrics: { cpu: 4, mem: 8, disk: 2, net: 120, req: 1200, latency: 0.5 } },
      { id: 'stepca', name: 'step-ca', type: 'security', icon: '📜', pos: [4, 0, -2.5], size: [3.5, 3.5], color: 0x16a34a, status: 'healthy', details: 'PKI · ACME · 2.4k certs · mTLS', metrics: { cpu: 6, mem: 14, disk: 12, net: 340, req: 2400, latency: 2.3 } },
      { id: 'coturn', name: 'coturn', type: 'network', icon: '🔄', pos: [10.5, 0, -2.5], size: [3.5, 3.5], color: 0xf97316, status: 'healthy', details: 'STUN/TURN · WebRTC · 890 peers', metrics: { cpu: 22, mem: 31, disk: 4, net: 2100, req: 890, latency: 12 } },
      { id: 'ollama', name: 'Ollama', type: 'ai', icon: '🦙', pos: [-9, 0, 4], size: [5, 5], color: 0x8b5cf6, status: 'healthy', details: 'Local LLM · Llama 3.1 70B · 4-bit', metrics: { cpu: 78, mem: 92, disk: 45, net: 150, req: 45, latency: 850 } },
      { id: 'vllm', name: 'vLLM', type: 'ai', icon: '⚡', pos: [-2.5, 0, 4], size: [4.5, 4.5], color: 0xa855f7, status: 'healthy', details: 'OpenAI API · PagedAttention · 2x A100', metrics: { cpu: 85, mem: 88, disk: 28, net: 3200, req: 1800, latency: 120 } },
      { id: 'whisper', name: 'Whisper API', type: 'ai', icon: '🎙️', pos: [4, 0, 4], size: [3.5, 3.5], color: 0x06b6d4, status: 'healthy', details: 'STT · large-v3 · 12 langs · RTF 0.3', metrics: { cpu: 65, mem: 42, disk: 8, net: 580, req: 280, latency: 340 } },
      { id: 'embedding', name: 'Embeddings', type: 'ai', icon: '🔢', pos: [10.5, 0, 4], size: [3.5, 3.5], color: 0x22c55e, status: 'healthy', details: 'BGE-M3 · 1024 dim · 5k tok/s', metrics: { cpu: 48, mem: 54, disk: 6, net: 720, req: 1200, latency: 55 } },
    ],
    connections: [
      { from: 'mcp', to: 'ollama', type: 'inference', color: 0x8b5cf6, bandwidth: '800 Mbps', protocol: 'HTTP/gRPC' },
      { from: 'mcp', to: 'vllm', type: 'inference', color: 0xa855f7, bandwidth: '2.4 Gbps', protocol: 'OpenAI API' },
      { from: 'mcp', to: 'embedding', type: 'embedding', color: 0x22c55e, bandwidth: '400 Mbps', protocol: 'HTTP/REST' },
      { from: 'tailscale', to: 'coturn', type: 'nat', color: 0xf97316, bandwidth: '1.2 Gbps', protocol: 'UDP/STUN' },
      { from: 'stepca', to: 'tailscale', type: 'cert', color: 0x16a34a, bandwidth: '50 Mbps', protocol: 'ACME/HTTPS' },
    ]
  },
  {
    id: 'edge-society',
    label: 'EDGE SOCIETY',
    subtitle: 'Cloudflare Pages · 10 apps',
    color: 0xf38020,
    emoji: '☁️',
    position: [-45, 0, 15],
    size: [35, 35],
    bgColor: 0xfff7ed,
    borderColor: 0xf38020,
    services: [
      { id: 'chitra', name: 'Chitragupta', type: 'app', icon: '📝', pos: [-10, 0, -10], size: [4, 4], color: 0xf97316, status: 'healthy', details: 'Ledger · Next.js · Edge · 12k DAU', metrics: { cpu: 24, mem: 38, disk: 12, net: 850, req: 85000, latency: 18 } },
      { id: 'bepara', name: 'Bepara', type: 'app', icon: '💳', pos: [-3.5, 0, -10], size: [4, 4], color: 0x3b82f6, status: 'healthy', details: 'Payments · React · Edge · 99.99%', metrics: { cpu: 28, mem: 42, disk: 10, net: 1200, req: 120000, latency: 14 } },
      { id: 'udhyam', name: 'Udhyam', type: 'app', icon: '🏢', pos: [3, 0, -10], size: [4, 4], color: 0xeab308, status: 'healthy', details: 'MSME · Astro · Edge · 8.4k users', metrics: { cpu: 19, mem: 31, disk: 8, net: 640, req: 45000, latency: 22 } },
      { id: 'sampada', name: 'Sampada', type: 'app', icon: '📦', pos: [10, 0, -10], size: [4, 4], color: 0xa855f7, status: 'healthy', details: 'Inventory · Svelte · Edge · 3.2k SKU', metrics: { cpu: 22, mem: 35, disk: 14, net: 480, req: 28000, latency: 16 } },
      { id: 'sadhan', name: 'Sadhan', type: 'app', icon: '🛠️', pos: [-10, 0, -3.5], size: [4, 4], color: 0x6366f1, status: 'healthy', details: 'Workflows · SolidJS · Edge · 450 runs/day', metrics: { cpu: 16, mem: 28, disk: 18, net: 320, req: 450, latency: 45 } },
      { id: 'vishwa', name: 'Vishwakarma', type: 'app', icon: '🏗️', pos: [-3.5, 0, -3.5], size: [4, 4], color: 0x0d9488, status: 'healthy', details: 'Projects · Vue · Edge · 1.8k projects', metrics: { cpu: 14, mem: 24, disk: 22, net: 280, req: 18000, latency: 28 } },
      { id: 'darpan', name: 'Darpan', type: 'app', icon: '📊', pos: [3, 0, -3.5], size: [4, 4], color: 0xef4444, status: 'healthy', details: 'Analytics · Qwik · Edge · 2.1M events/day', metrics: { cpu: 35, mem: 52, disk: 34, net: 2100, req: 24000, latency: 8 } },
      { id: 'prayog', name: 'Prayog', type: 'app', icon: '🧪', pos: [10, 0, -3.5], size: [4, 4], color: 0x06b6d4, status: 'healthy', details: 'Experiments · HTMX · Edge · 340 tests', metrics: { cpu: 12, mem: 19, disk: 8, net: 180, req: 340, latency: 35 } },
      { id: 'portfolio', name: 'Portfolio', type: 'app', icon: '🎨', pos: [-3.5, 0, 3], size: [4, 4], color: 0x1a1a14, status: 'healthy', details: 'Showcase · Astro · Static · 45k views', metrics: { cpu: 6, mem: 11, disk: 4, net: 420, req: 520, latency: 42 } },
      { id: 'narad', name: 'Narad Shell', type: 'app', icon: '🤖', pos: [3, 0, 3], size: [4, 4], color: 0xc17f59, status: 'healthy', details: 'Ops bot · This shell · WebSocket · Live', metrics: { cpu: 8, mem: 15, disk: 3, net: 120, req: 85, latency: 5 } },
    ],
    connections: [
      { from: 'chitra', to: 'bepara', type: 'api', color: 0x3b82f6, bandwidth: '600 Mbps', protocol: 'HTTPS/REST' },
      { from: 'udhyam', to: 'sampada', type: 'sync', color: 0xeab308, bandwidth: '400 Mbps', protocol: 'Event Bridge' },
      { from: 'sadhan', to: 'vishwa', type: 'workflow', color: 0x6366f1, bandwidth: '300 Mbps', protocol: 'gRPC' },
      { from: 'darpan', to: 'prayog', type: 'events', color: 0x06b6d4, bandwidth: '800 Mbps', protocol: 'WebSocket' },
      { from: 'narad', to: 'chitra', type: 'monitor', color: 0xf97316, bandwidth: '100 Mbps', protocol: 'WS/Health' },
    ]
  },
  {
    id: 'external-society',
    label: 'EXTERNAL DEPENDENCIES',
    subtitle: 'Internet-facing services',
    color: 0x64748b,
    emoji: '🌐',
    position: [15, 0, 15],
    size: [35, 35],
    bgColor: 0xf1f5f9,
    borderColor: 0x64748b,
    services: [
      { id: 'github', name: 'GitHub', type: 'scm', icon: '🐙', pos: [-8, 0, -6], size: [5.5, 5.5], color: 0x181717, status: 'healthy', details: 'Source · Actions · Packages · 42 repos', metrics: { cpu: 0, mem: 0, disk: 0, net: 0, req: 0, latency: 0 }, external: true },
      { id: 'notion', name: 'Notion', type: 'saas', icon: '📄', pos: [2, 0, -6], size: [5.5, 5.5], color: 0x000000, status: 'healthy', details: 'Wiki · Tasks · ACHA DB · 1.2k pages', metrics: { cpu: 0, mem: 0, disk: 0, net: 0, req: 0, latency: 0 }, external: true },
      { id: 'cloudflare_api', name: 'Cloudflare API', type: 'api', icon: '☁️', pos: [8, 0, 0], size: [5.5, 5.5], color: 0xf38020, status: 'healthy', details: 'DNS · Pages · Workers · 10 zones', metrics: { cpu: 0, mem: 0, disk: 0, net: 0, req: 0, latency: 0 }, external: true },
      { id: 'dockerhub', name: 'Docker Hub', type: 'registry', icon: '🐳', pos: [-8, 0, 6], size: [5.5, 5.5], color: 0x2496ed, status: 'healthy', details: 'Images · 230 · 45GB · Autobuild', metrics: { cpu: 0, mem: 0, disk: 0, net: 0, req: 0, latency: 0 }, external: true },
      { id: 'pypi', name: 'PyPI', type: 'registry', icon: '📦', pos: [2, 0, 6], size: [5.5, 5.5], color: 0x3775a9, status: 'healthy', details: 'Packages · 87 private · Trusted pub', metrics: { cpu: 0, mem: 0, disk: 0, net: 0, req: 0, latency: 0 }, external: true },
      { id: 'npm', name: 'npm', type: 'registry', icon: '📦', pos: [8, 0, 6], size: [5.5, 5.5], color: 0xcb3837, status: 'healthy', details: 'Packages · 156 · Workspaces · 2FA', metrics: { cpu: 0, mem: 0, disk: 0, net: 0, req: 0, latency: 0 }, external: true },
    ],
    connections: [
      { from: 'github', to: 'cloudflare_api', type: 'deploy', color: 0xf38020, bandwidth: 'HTTPS', protocol: 'OAuth/Git' },
      { from: 'github', to: 'dockerhub', type: 'build', color: 0x2496ed, bandwidth: 'HTTPS', protocol: 'Docker Registry' },
      { from: 'dockerhub', to: 'cloudflare_api', type: 'deploy', color: 0xf38020, bandwidth: 'HTTPS', protocol: 'Container Registry' },
    ]
  }
];

// Inter-society corridors (utility highways)
const CORRIDORS = [
  { from: 'data-society', to: 'ai-society', utilities: ['power', 'fiber', 'data'], label: 'Compute Corridor' },
  { from: 'data-society', to: 'edge-society', utilities: ['power', 'fiber', 'data', 'cooling'], label: 'Data Highway' },
  { from: 'ai-society', to: 'edge-society', utilities: ['fiber', 'data'], label: 'AI→Edge Link' },
  { from: 'data-society', to: 'external-society', utilities: ['fiber', 'data'], label: 'Internet Gateway' },
  { from: 'ai-society', to: 'external-society', utilities: ['fiber', 'data'], label: 'Model Registry' },
  { from: 'edge-society', to: 'external-society', utilities: ['fiber', 'data'], label: 'CDN Origin' },
];

const UTILITY_TYPES = {
  power: { name: 'POWER', color: 0xff6b35, emoji: '⚡', flowColor: 0xffaa00, desc: '3-phase · 42kW · UPS · PDU', particleShape: 'bolt' },
  cooling: { name: 'COOLING', color: 0x2196f3, emoji: '💧', flowColor: 0x00ffff, desc: 'Chilled water · 18°C · 450 L/min', particleShape: 'droplet' },
  fiber: { name: 'FIBER', color: 0xffeb3b, emoji: '🌐', flowColor: 0xffff00, desc: 'Dark fiber · 100Gbps · DWDM · 4λ', particleShape: 'pulse' },
  data: { name: 'DATA', color: 0x00e5ff, emoji: '📡', flowColor: 0x00ffff, desc: 'API mesh · gRPC/REST · 2.4M req/min', particleShape: 'packet' },
};

// ═══════════════════════════════════════════════════════════════
// PREMIUM VOXEL BUILDER — Detailed service pods with haptic depth
// ═══════════════════════════════════════════════════════════════

class PremiumVoxelBuilder {
  static createServicePod(service, societyPos, quality) {
    const group = new THREE.Group();
    group.name = `Pod-${service.id}`;
    group.userData = { service, societyPos };

    const [w, d] = service.size;
    const [x, , z] = service.pos;
    const worldX = societyPos[0] + x;
    const worldZ = societyPos[2] + z;
    const h = 4.2;
    const baseY = 0.4;

    // ═══ Double-Bezel Foundation ═══
    // Outer shell (concrete pad with subtle texture)
    const padGeo = new THREE.CylinderGeometry(Math.max(w, d) * 0.72, Math.max(w, d) * 0.78, 0.5, quality.geometryDetail * 2);
    const padMat = new THREE.MeshStandardMaterial({ 
      color: 0xc8c4bb,
      roughness: 0.85,
      metalness: 0.02,
      normalMap: this.createConcreteNormalMap(),
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(worldX, baseY - 0.25, worldZ);
    pad.receiveShadow = true;
    pad.castShadow = true;
    group.add(pad);

    // Inner core pad (slightly raised)
    const innerPadGeo = new THREE.CylinderGeometry(Math.max(w, d) * 0.65, Math.max(w, d) * 0.7, 0.15, quality.geometryDetail * 2);
    const innerPadMat = new THREE.MeshStandardMaterial({ 
      color: 0xd4d1c8,
      roughness: 0.75,
      metalness: 0.05,
    });
    const innerPad = new THREE.Mesh(innerPadGeo, innerPadMat);
    innerPad.position.set(worldX, baseY + 0.075, worldZ);
    innerPad.receiveShadow = true;
    group.add(innerPad);

    // ═══ Main Pod Body (Double-Bezel Architecture) ═══
    // Outer shell - glass/aluminum curtain wall
    const outerGeo = new THREE.BoxGeometry(w + 0.15, h + 0.15, d + 0.15);
    const outerMat = new THREE.MeshPhysicalMaterial({
      color: 0x1a1a14,
      roughness: 0.15,
      metalness: 0.85,
      transmission: 0.15,
      thickness: 0.08,
      ior: 1.52,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      reflectivity: 0.95,
    });
    const outerShell = new THREE.Mesh(outerGeo, outerMat);
    outerShell.position.set(worldX, baseY + h / 2 + 0.075, worldZ);
    outerShell.castShadow = true;
    outerShell.receiveShadow = true;
    group.add(outerShell);

    // Inner core - the actual pod
    const podGeo = new THREE.BoxGeometry(w, h, d);
    const podMat = new THREE.MeshStandardMaterial({
      color: service.color,
      roughness: 0.3,
      metalness: 0.45,
    });
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(worldX, baseY + h / 2, worldZ);
    pod.castShadow = true;
    pod.receiveShadow = true;
    group.add(pod);

    // ═══ Internal Equipment Rack (Visible through glass) ═══
    const rackGeo = new THREE.BoxGeometry(w * 0.75, h * 0.85, d * 0.75);
    const rackMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(service.color).multiplyScalar(0.6),
      roughness: 0.25,
      metalness: 0.55,
    });
    const rack = new THREE.Mesh(rackGeo, rackMat);
    rack.position.set(worldX, baseY + 0.4 + h * 0.425, worldZ);
    rack.castShadow = true;
    group.add(rack);

    // Server units inside rack (detailed)
    this.addServerUnits(group, service, worldX, baseY + 0.5, worldZ, w * 0.65, h * 0.75, d * 0.65, quality);

    // ═══ Blinkenlights on Rack Front ═══
    this.addBlinkenlights(group, service, worldX - w * 0.3, baseY + 0.6, worldZ + d * 0.38, w * 0.6, h * 0.7, quality);

    // ═══ Status Beacon (Top) ═══
    this.addStatusBeacon(group, service, worldX, baseY + h + 0.2, worldZ, quality);

    // ═══ Cable Management Tray ═══
    this.addCableTray(group, service, worldX, baseY + h + 0.1, worldZ, w, d, quality);

    // ═══ Service Label (DOM) ═══
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-pod-label';
    const statusIcon = service.status === 'healthy' ? '🟢' : service.status === 'degraded' ? '🟡' : '🔴';
    labelDiv.innerHTML = `<strong>${service.icon} ${service.name}</strong><br><small>${statusIcon} ${service.details}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 11px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.98); padding: 8px 12px;
      border-radius: 8px; border: 2px solid #${service.color.toString(16).padStart(6, '0')};
      box-shadow: 0 6px 24px rgba(0,0,0,0.12);
      white-space: nowrap; opacity: 0; transition: opacity 0.15s, transform 0.15s;
      z-index: 10; transform: translate(-50%, -100%) scale(0.95);
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(worldX, baseY + h + 1.5, worldZ);

    // Metrics panel data
    group.userData.metrics = service.metrics;
    group.userData.external = service.external || false;

    return group;
  }

  static createConcreteNormalMap() {
    // Procedural normal map for concrete texture
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (Math.random() - 0.5) * 0.1;
        const ny = (Math.random() - 0.5) * 0.1;
        const nz = Math.sqrt(1 - nx*nx - ny*ny);
        const idx = (y * size + x) * 4;
        data[idx] = Math.round((nx + 1) * 127.5);
        data[idx + 1] = Math.round((ny + 1) * 127.5);
        data[idx + 2] = Math.round((nz + 1) * 127.5);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 4);
    return texture;
  }

  static addServerUnits(group, service, x, y, z, w, h, d, quality) {
    const unitCount = Math.min(4, Math.floor(h / 1.2));
    const unitHeight = h / unitCount;
    
    for (let i = 0; i < unitCount; i++) {
      const unitGeo = new THREE.BoxGeometry(w * 0.9, unitHeight * 0.85, d * 0.8);
      const unitMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(service.color).multiplyScalar(0.5 + Math.random() * 0.2),
        roughness: 0.2,
        metalness: 0.6,
      });
      const unit = new THREE.Mesh(unitGeo, unitMat);
      unit.position.set(x, y + i * unitHeight + unitHeight / 2, z);
      unit.castShadow = true;
      group.add(unit);

      // Front panel details
      const panelGeo = new THREE.PlaneGeometry(w * 0.85, unitHeight * 0.7);
      const panelMat = new THREE.MeshStandardMaterial({
        color: 0x0d0d0d,
        roughness: 0.1,
        metalness: 0.8,
        side: THREE.DoubleSide,
      });
      const panel = new THREE.Mesh(panelGeo, panelMat);
      panel.position.set(x, y + i * unitHeight + unitHeight / 2, z + d * 0.4 + 0.02);
      group.add(panel);

      // Port LEDs on panel
      for (let p = 0; p < 3; p++) {
        const ledGeo = new THREE.BoxGeometry(0.08, 0.06, 0.03);
        const ledMat = new THREE.MeshBasicMaterial({ 
          color: 0x3b82f6, 
          emissive: 0x3b82f6, 
          emissiveIntensity: 1,
        });
        const led = new THREE.Mesh(ledGeo, ledMat.clone());
        led.position.set(x - w * 0.3 + p * 0.2, y + i * unitHeight + unitHeight / 2, z + d * 0.4 + 0.04);
        group.add(led);
        led.userData = { blink: true, baseColor: 0x3b82f6, phase: i * 0.7 + p * 0.2 };
      }
    }
  }

  static addBlinkenlights(group, service, x, y, z, w, h, quality) {
    const rows = quality.geometryDetail >= 16 ? 10 : 7;
    const cols = quality.geometryDetail >= 16 ? 6 : 4;
    
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const lightGeo = new THREE.BoxGeometry(0.07, 0.045, 0.015);
        const lightMat = new THREE.MeshBasicMaterial({
          color: service.color,
          transparent: true,
          opacity: 0.5,
          side: THREE.DoubleSide
        });
        const light = new THREE.Mesh(lightGeo, lightMat.clone());
        light.position.set(
          x + w * 0.08 + col * (w * 0.85 / (cols - 1)), 
          y + h * 0.08 + row * (h * 0.85 / (rows - 1)), 
          z + 0.02
        );
        group.add(light);
        light.userData = { blink: true, baseColor: service.color, row, col, phase: row * 0.35 + col * 0.12 };
      }
    }
  }

  static addStatusBeacon(group, service, x, y, z, quality) {
    // Main beacon
    const beaconGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.6, quality.geometryDetail);
    const statusColor = service.status === 'healthy' ? 0x30a46c : service.status === 'degraded' ? 0xeab308 : 0xe5484d;
    const beaconMat = new THREE.MeshStandardMaterial({ 
      color: statusColor,
      emissive: statusColor,
      emissiveIntensity: 0.8,
      roughness: 0.15,
      metalness: 0.35
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(x, y + 0.3, z);
    beacon.castShadow = true;
    group.add(beacon);
    beacon.userData = { isBeacon: true, baseColor: statusColor };

    // Pulse rings
    for (let r = 0; r < 3; r++) {
      const ringGeo = new THREE.RingGeometry(0.18 + r * 0.1, 0.22 + r * 0.1, 16);
      const ringMat = new THREE.MeshBasicMaterial({ 
        color: statusColor,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, y + 0.05 + r * 0.02, z);
      group.add(ring);
      ring.userData = { isBeaconRing: true, baseColor: statusColor, ringIndex: r };
    }

    // Top cap light
    const capGeo = new THREE.SphereGeometry(0.08, 12, 12);
    const capMat = new THREE.MeshBasicMaterial({ 
      color: statusColor,
      emissive: statusColor,
      emissiveIntensity: 1.5,
    });
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(x, y + 0.65, z);
    group.add(cap);
    cap.userData = { isBeaconCap: true, baseColor: statusColor };
  }

  static addCableTray(group, service, x, y, z, w, d, quality) {
    const trayGeo = new THREE.BoxGeometry(w + 0.3, 0.12, d + 0.3);
    const trayMat = new THREE.MeshStandardMaterial({
      color: 0xb0ada0,
      roughness: 0.65,
      metalness: 0.25
    });
    const tray = new THREE.Mesh(trayGeo, trayMat);
    tray.position.set(x, y, z);
    tray.receiveShadow = true;
    tray.castShadow = true;
    group.add(tray);

    // Cable bundles with variety
    const cableColors = [0x1a1a14, 0x3b82f6, 0xff6b35, 0x2196f3, 0xffeb3b, 0x30a46c, 0xa855f7, 0xf97316];
    for (let i = 0; i < 8; i++) {
      const cableGeo = new THREE.CylinderGeometry(0.035, 0.035, d + 0.5, 6);
      const cableMat = new THREE.MeshStandardMaterial({ 
        color: cableColors[i],
        roughness: 0.55,
        metalness: 0.1
      });
      const cable = new THREE.Mesh(cableGeo, cableMat);
      cable.rotation.x = Math.PI / 2;
      cable.position.set(x - w * 0.28 + i * 0.08, y + 0.07, z);
      cable.castShadow = true;
      group.add(cable);
    }
  }

  static createSocietyGround(society, quality) {
    const group = new THREE.Group();
    group.name = `Ground-${society.id}`;

    const [w, d] = society.size;
    const [x, , z] = society.position;

    // Base terrain (slightly organic shape)
    const groundGeo = new THREE.PlaneGeometry(w + 6, d + 6, quality.geometryDetail, quality.geometryDetail);
    const groundMat = new THREE.MeshStandardMaterial({ 
      color: society.bgColor,
      roughness: 0.95,
      metalness: 0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(x, 0.02, z);
    ground.receiveShadow = true;
    group.add(ground);

    // Add subtle terrain variation
    const positions = groundGeo.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i + 1] = (Math.random() - 0.5) * 0.02;
    }
    groundGeo.attributes.position.needsUpdate = true;
    groundGeo.computeVertexNormals();

    // Society border with lighting
    const borderGeo = new THREE.BoxGeometry(w + 6, 0.18, 0.4);
    const borderMat = new THREE.MeshStandardMaterial({ 
      color: society.borderColor,
      roughness: 0.25,
      metalness: 0.6,
      emissive: society.borderColor,
      emissiveIntensity: 0.1,
    });
    for (const [bx, bz, rot] of [
      [x, z - d/2 - 3, 0],
      [x, z + d/2 + 3, 0],
      [x - w/2 - 3, z, Math.PI/2],
      [x + w/2 + 3, z, Math.PI/2],
    ]) {
      const border = new THREE.Mesh(borderGeo, borderMat.clone());
      border.position.set(bx, 0.09, bz);
      border.rotation.y = rot;
      border.castShadow = true;
      group.add(border);
    }

    // Corner posts with flags
    const postGeo = new THREE.CylinderGeometry(0.22, 0.28, 1.2, quality.geometryDetail);
    const postMat = new THREE.MeshStandardMaterial({ color: society.borderColor, roughness: 0.25, metalness: 0.5 });
    for (const px of [x - w/2 - 3, x + w/2 + 3]) {
      for (const pz of [z - d/2 - 3, z + d/2 - 3]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(px, 0.6, pz);
        post.castShadow = true;
        group.add(post);
        
        // Society flag
        const flagGeo = new THREE.PlaneGeometry(1.5, 0.9);
        const flagMat = new THREE.MeshPhysicalMaterial({ 
          color: society.color,
          transmission: 0.1,
          thickness: 0.01,
          roughness: 0.1,
          metalness: 0.2,
          side: THREE.DoubleSide,
        });
        const flag = new THREE.Mesh(flagGeo, flagMat);
        flag.position.set(px, 1.8, pz - 0.8);
        flag.rotation.y = Math.PI / 4;
        group.add(flag);
        flag.userData = { isSocietyFlag: true, color: society.color, baseX: px, baseZ: pz };
        
        // Flag pole light
        const poleLight = new THREE.PointLight(society.color, 5, 4, 2);
        poleLight.position.set(px, 1.8, pz);
        poleLight.castShadow = false;
        group.add(poleLight);
      }
    }

    // Walking paths
    this.addWalkingPaths(group, society, x, z, w, d, quality);

    // Trees and landscaping
    this.addLandscaping(group, society, x, z, w, d, quality);

    // Society label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-society-label';
    labelDiv.innerHTML = `<strong>${society.emoji} ${society.label}</strong><br><small>${society.subtitle}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #${society.color.toString(16).padStart(6, '0')};
      font: 600 14px "JetBrains Mono", monospace;
      text-shadow: 0 0 12px #${society.color.toString(16).padStart(6, '0')};
      background: rgba(250,248,244,0.95); padding: 10px 16px;
      border-radius: 10px; border: 2px solid #${society.color.toString(16).padStart(6, '0')};
      white-space: nowrap; z-index: 5;
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(x, 3.5, z - d/2 - 5);

    return group;
  }

  static addWalkingPaths(group, society, x, z, w, d, quality) {
    const pathMat = new THREE.MeshStandardMaterial({ 
      color: 0xc4c0b5,
      roughness: 0.9,
      metalness: 0.02,
    });
    
    // Main cross paths
    const pathW = 2.5;
    const hPathGeo = new THREE.BoxGeometry(w + 6, 0.06, pathW);
    const vPathGeo = new THREE.BoxGeometry(pathW, 0.06, d + 6);
    
    const hPath = new THREE.Mesh(hPathGeo, pathMat);
    hPath.position.set(x, 0.03, z);
    hPath.rotation.y = 0;
    hPath.receiveShadow = true;
    group.add(hPath);
    
    const vPath = new THREE.Mesh(vPathGeo, pathMat);
    vPath.position.set(x, 0.03, z);
    vPath.receiveShadow = true;
    group.add(vPath);

    // Path edge stones
    const stoneGeo = new THREE.BoxGeometry(0.4, 0.12, 0.4);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8a867a, roughness: 0.8 });
    for (let i = 0; i < (w + 6) / 1.2; i++) {
      for (const pz of [z - pathW/2 - 0.2, z + pathW/2 + 0.2]) {
        const stone = new THREE.Mesh(stoneGeo, stoneMat);
        stone.position.set(x - w/2 - 3 + i * 1.2, 0.06, pz);
        group.add(stone);
      }
    }
    for (let i = 0; i < (d + 6) / 1.2; i++) {
      for (const px of [x - pathW/2 - 0.2, x + pathW/2 + 0.2]) {
        const stone = new THREE.Mesh(stoneGeo, stoneMat);
        stone.position.set(px, 0.06, z - d/2 - 3 + i * 1.2);
        group.add(stone);
      }
    }
  }

  static addLandscaping(group, society, x, z, w, d, quality) {
    const treeCount = quality.geometryDetail >= 16 ? 12 : 8;
    
    for (let i = 0; i < treeCount; i++) {
      // Random position near edges
      const angle = Math.random() * Math.PI * 2;
      const radius = (Math.max(w, d) / 2 + 3) + Math.random() * 3;
      const tx = x + Math.cos(angle) * radius;
      const tz = z + Math.sin(angle) * radius;
      
      // Tree trunk
      const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 1.8, 8);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.9, metalness: 0 });
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.set(tx, 0.9, tz);
      trunk.castShadow = true;
      group.add(trunk);
      
      // Tree canopy (procedural)
      const canopyGeo = new THREE.IcosahedronGeometry(1.2 + Math.random() * 0.6, 1);
      const canopyMat = new THREE.MeshStandardMaterial({ 
        color: new THREE.Color(0x2d5a2d).multiplyScalar(0.7 + Math.random() * 0.3),
        roughness: 0.85,
        metalness: 0,
        flatShading: true,
      });
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(tx, 2.2, tz);
      canopy.castShadow = true;
      group.add(canopy);
      canopy.userData = { isTreeCanopy: true, baseY: 2.2 };
    }
    
    // Benches
    const benchCount = 4;
    for (let i = 0; i < benchCount; i++) {
      const angle = (i / benchCount) * Math.PI * 2;
      const radius = Math.max(w, d) / 2 + 4;
      const bx = x + Math.cos(angle) * radius;
      const bz = z + Math.sin(angle) * radius;
      
      const benchGeo = new THREE.BoxGeometry(2, 0.1, 0.5);
      const benchMat = new THREE.MeshStandardMaterial({ color: 0x5a534d, roughness: 0.7 });
      const bench = new THREE.Mesh(benchGeo, benchMat);
      bench.position.set(bx, 0.45, bz);
      bench.rotation.y = angle + Math.PI / 2;
      bench.castShadow = true;
      group.add(bench);
      
      // Bench legs
      for (const lx of [-0.8, 0.8]) {
        const legGeo = new THREE.BoxGeometry(0.1, 0.35, 0.4);
        const leg = new THREE.Mesh(legGeo, benchMat);
        leg.position.set(bx + Math.cos(angle + Math.PI/2) * lx, 0.225, bz + Math.sin(angle + Math.PI/2) * lx);
        leg.rotation.y = angle + Math.PI / 2;
        group.add(leg);
      }
    }
  }

  static createCorridor(corridor, societies, quality) {
    const fromSociety = societies.find(s => s.id === corridor.from);
    const toSociety = societies.find(s => s.id === corridor.to);
    if (!fromSociety || !toSociety) return null;

    const group = new THREE.Group();
    group.name = `Corridor-${corridor.from}-${corridor.to}`;

    const fromPos = new THREE.Vector3(...fromSociety.position);
    const toPos = new THREE.Vector3(...toSociety.position);
    
    const midPoint = new THREE.Vector3().addVectors(fromPos, toPos).multiplyScalar(0.5);
    midPoint.y = 0;
    
    const distance = fromPos.distanceTo(toPos);
    const width = 4;
    const segments = quality.tubeSegments;
    const radialSegments = Math.max(8, Math.floor(segments / 3));

    // Corridor base (underground tunnel aesthetic)
    const path = new THREE.CatmullRomCurve3([
      fromPos.clone().setY(0.06),
      midPoint.clone().setY(0.06).add(new THREE.Vector3(0, 0, distance * 0.03)),
      toPos.clone().setY(0.06)
    ]);
    
    const tubeGeo = new THREE.TubeGeometry(path, segments, width / 2, radialSegments, false);
    const tubeMat = new THREE.MeshStandardMaterial({ 
      color: 0x121212,
      roughness: 0.9,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.castShadow = true;
    tube.receiveShadow = true;
    group.add(tube);

    // Tunnel entrance markers
    for (const [pos, rot] of [
      [fromPos.clone().setY(0), new THREE.Vector3().subVectors(toPos, fromPos)],
      [toPos.clone().setY(0), new THREE.Vector3().subVectors(fromPos, toPos)],
    ]) {
      const entranceGeo = new THREE.RingGeometry(1.8, 2.5, 16);
      const entranceMat = new THREE.MeshStandardMaterial({ 
        color: 0x1a1a14,
        roughness: 0.3,
        metalness: 0.7,
        side: THREE.DoubleSide,
      });
      const entrance = new THREE.Mesh(entranceGeo, entranceMat);
      entrance.position.copy(pos);
      entrance.position.y = 0.07;
      entrance.lookAt(pos.clone().add(rot));
      entrance.rotation.x = -Math.PI / 2;
      group.add(entrance);
      
      // Entrance lights
      for (let i = 0; i < 4; i++) {
        const light = new THREE.PointLight(0xffaa00, 3, 5, 2);
        light.position.set(
          pos.x + Math.cos(i * Math.PI / 2) * 2.2,
          0.5,
          pos.z + Math.sin(i * Math.PI / 2) * 2.2
        );
        group.add(light);
      }
    }

    // Utility pipes inside corridor
    corridor.utilities.forEach((utilId, i) => {
      const util = UTILITY_TYPES[utilId];
      const pipeRadius = 0.2;
      const offset = (i - (corridor.utilities.length - 1) / 2) * 0.65;
      
      const pipePath = new THREE.CatmullRomCurve3([
        fromPos.clone().setY(0.7).add(new THREE.Vector3(offset, 0, 0)),
        midPoint.clone().setY(0.7).add(new THREE.Vector3(offset, 0, distance * 0.03)),
        toPos.clone().setY(0.7).add(new THREE.Vector3(offset, 0, 0))
      ]);
      
      const pipeGeo = new THREE.TubeGeometry(pipePath, segments, pipeRadius, Math.max(6, radialSegments), false);
      const pipeMat = new THREE.MeshStandardMaterial({ 
        color: util.color,
        roughness: 0.25,
        metalness: 0.7,
        emissive: util.color,
        emissiveIntensity: 0.2,
      });
      const pipe = new THREE.Mesh(pipeGeo, pipeMat);
      pipe.castShadow = true;
      group.add(pipe);
      pipe.userData = { utility: utilId, corridor: corridor.from + '-' + corridor.to, baseEmissive: 0.2 };

      // Valve stations at intervals
      for (let v = 1; v <= 3; v++) {
        const valvePos = pipePath.getPointAt(v / 4);
        const valveGeo = new THREE.SphereGeometry(0.35, 12, 12);
        const valveMat = new THREE.MeshStandardMaterial({ 
          color: util.color,
          roughness: 0.15,
          metalness: 0.8,
          emissive: util.color,
          emissiveIntensity: 0.3,
        });
        const valve = new THREE.Mesh(valveGeo, valveMat);
        valve.position.copy(valvePos);
        group.add(valve);
        valve.userData = { pulse: true, baseColor: util.color, phase: i * 0.8 + v * 0.3 };
      }

      // Flow particles - quality-based
      const count = Math.floor((quality.corridorParticles || 35) / corridor.utilities.length);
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
        
        sizes[p] = 0.07 + Math.random() * 0.1;
        phases[p] = Math.random() * Math.PI * 2;
      }
      
      particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      particleGeo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
      
      const particleMat = new THREE.PointsMaterial({
        size: 0.14,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
      });
      
      const particles = new THREE.Points(particleGeo, particleMat);
      group.add(particles);
      particles.userData = { utility: utilId, pipePath, phases, count, velocities: new Float32Array(count).map(() => 0.7 + Math.random() * 1.3) };
    });

    // Corridor label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-corridor-label';
    labelDiv.innerHTML = `<strong>${corridor.label}</strong><br><small>${corridor.utilities.map(u => UTILITY_TYPES[u].emoji + ' ' + UTILITY_TYPES[u].name).join(' · ')}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 11px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.98); padding: 8px 12px;
      border-radius: 8px; border: 1px solid #d0cec6;
      white-space: nowrap; opacity: 0.9; z-index: 5;
      box-shadow: 0 4px 16px rgba(0,0,0,0.08);
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = midPoint.clone().setY(5);

    return group;
  }
}

// ═══════════════════════════════════════════════════════════════
// NARAD BUTLER — Premium campus caretaker with detailed animations
// ═══════════════════════════════════════════════════════════════

class NaradButler {
  constructor(scene, societies) {
    this.scene = scene;
    this.societies = societies;
    this.mesh = this.createButler();
    this.scene.add(this.mesh);
    
    this.currentSociety = 0;
    this.targetSociety = 0;
    this.state = 'idle'; // idle, walking, inspecting, resting, patrolling
    this.inspectTarget = null;
    this.inspectTime = 0;
    this.walkSpeed = 5.0;
    this.patrolPath = [];
    this.patrolIndex = 0;
    this.idleTimer = 0;
  }

  createButler() {
    const group = new THREE.Group();
    group.name = 'NaradButler';

    // Body - torso (double-bezel)
    const torsoOuter = new THREE.BoxGeometry(0.7, 1.6, 0.55);
    const torsoOuterMat = new THREE.MeshPhysicalMaterial({
      color: 0xc17f59,
      roughness: 0.2,
      metalness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    });
    const torsoShell = new THREE.Mesh(torsoOuter, torsoOuterMat);
    torsoShell.position.y = 0.8;
    torsoShell.castShadow = true;
    group.add(torsoShell);

    const torsoInner = new THREE.BoxGeometry(0.6, 1.5, 0.5);
    const torsoInnerMat = new THREE.MeshStandardMaterial({
      color: 0xa86b4a,
      roughness: 0.35,
      metalness: 0.25,
    });
    const torso = new THREE.Mesh(torsoInner, torsoInnerMat);
    torso.position.y = 0.8;
    torso.castShadow = true;
    group.add(torso);

    // Head
    const headGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xf5f0e8,
      roughness: 0.75,
      metalness: 0.05,
    });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.85;
    head.castShadow = true;
    group.add(head);

    // Eyes (LED displays)
    const eyeGeo = new THREE.BoxGeometry(0.12, 0.12, 0.03);
    const eyeMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      transparent: true,
      opacity: 1,
    });
    for (const x of [-0.14, 0.14]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat.clone());
      eye.position.set(x, 1.87, 0.29);
      group.add(eye);
      eye.userData = { isEye: true };
    }

    // Antenna with animated tip
    const antGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.4, 8);
    const antMat = new THREE.MeshStandardMaterial({ color: 0x5a534d, roughness: 0.3, metalness: 0.6 });
    const antenna = new THREE.Mesh(antGeo, antMat);
    antenna.position.set(0.22, 2.15, 0);
    group.add(antenna);
    
    const tipGeo = new THREE.SphereGeometry(0.055, 10, 10);
    const tipMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      emissive: 0x3b82f6,
      emissiveIntensity: 1.5,
    });
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(0.22, 2.35, 0);
    group.add(tip);
    tip.userData = { isAntennaTip: true };

    // Clipboard/tablet
    const clipGeo = new THREE.BoxGeometry(0.4, 0.5, 0.04);
    const clipMat = new THREE.MeshStandardMaterial({ color: 0x1a1a14, roughness: 0.15, metalness: 0.8 });
    const clipboard = new THREE.Mesh(clipGeo, clipMat);
    clipboard.position.set(0.55, 1.15, 0);
    clipboard.rotation.y = -0.35;
    group.add(clipboard);

    const screenGeo = new THREE.PlaneGeometry(0.34, 0.42);
    const screenMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    });
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.set(0.57, 1.15, 0.03);
    screen.rotation.y = -0.35;
    group.add(screen);
    screen.userData = { isScreen: true };

    // Arms
    for (const side of [-1, 1]) {
      const armGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8);
      const armMat = new THREE.MeshStandardMaterial({ color: 0xf5f0e8, roughness: 0.8 });
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.position.set(side * 0.55, 1.0, 0);
      arm.rotation.z = side * 0.3;
      arm.castShadow = true;
      group.add(arm);
      arm.userData = { isArm: true, side };
    }

    // Legs
    for (const side of [-1, 1]) {
      const legGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.9, 8);
      const legMat = new THREE.MeshStandardMaterial({ color: 0x3d352d, roughness: 0.6, metalness: 0.1 });
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(side * 0.18, 0.45, 0.05);
      leg.castShadow = true;
      group.add(leg);
      leg.userData = { isLeg: true, side };
    }

    // Label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'narad-label';
    labelDiv.innerHTML = '🤖 Narad Butler';
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #c17f59; font: 600 12px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.98); padding: 8px 14px;
      border-radius: 10px; border: 2px solid #c17f59;
      white-space: nowrap; z-index: 20;
      box-shadow: 0 6px 24px rgba(193,127,89,0.35);
      text-shadow: 0 0 12px #c17f59;
      transform: translate(-50%, -100%);
    `;
    group.userData.label = labelDiv;
    group.userData.labelOffset = new THREE.Vector3(0, 3.0, 0);

    // Start at central plaza
    group.position.set(0, 0, -12);

    return group;
  }

  update(dt, time) {
    // Eye blink
    this.mesh.traverse(child => {
      if (child.userData.isEye) {
        child.scale.y = Math.sin(time * 5) > 0.9 ? 0.1 : 1;
      }
      if (child.userData.isAntennaTip) {
        child.material.emissiveIntensity = 0.7 + Math.sin(time * 2.5) * 0.3;
        child.scale.setScalar(1 + Math.sin(time * 3) * 0.05);
      }
      if (child.userData.isScreen) {
        child.material.opacity = 0.7 + Math.sin(time * 2) * 0.2;
      }
      if (child.userData.isArm) {
        child.rotation.z = child.userData.side * (0.3 + Math.sin(time * 1.5 + (child.userData.side === 1 ? 0 : Math.PI)) * 0.15);
      }
      if (child.userData.isLeg && this.state === 'walking') {
        child.rotation.x = Math.sin(time * 8 + (child.userData.side === 1 ? 0 : Math.PI)) * 0.4;
      }
      if (child.userData.isBeacon || child.userData.isBeaconRing || child.userData.isBeaconCap) {
        child.material.emissiveIntensity = (child.userData.baseEmissive || 0.5) + Math.sin(time * 2 + (child.userData.phase || 0)) * 0.3;
      }
      if (child.userData.isSocietyFlag) {
        child.rotation.z = Math.sin(time * 1.2 + (child.userData.phase || 0)) * 0.12;
      }
      if (child.userData.isTreeCanopy) {
        child.rotation.y += dt * 0.1;
        child.position.y = child.userData.baseY + Math.sin(time * 0.8 + child.userData.phase) * 0.02;
      }
    });

    // State machine
    switch (this.state) {
      case 'idle':
        this.idleTimer += dt;
        if (this.idleTimer > 8 + Math.random() * 10) {
          this.targetSociety = Math.floor(Math.random() * this.societies.length);
          this.state = 'walking';
          this.idleTimer = 0;
        }
        break;
        
      case 'walking':
        this.moveToSociety(dt);
        break;
        
      case 'inspecting':
        this.inspectTime += dt;
        this.lookAtTarget();
        if (this.inspectTime > 8 + Math.random() * 8) {
          this.state = 'idle';
          this.inspectTime = 0;
        }
        break;
        
      case 'resting':
        if (Math.random() < 0.0015) {
          this.targetSociety = Math.floor(Math.random() * this.societies.length);
          this.state = 'walking';
        }
        break;
    }

    // Idle breathing
    if (this.state === 'idle' || this.state === 'resting') {
      this.mesh.position.y = Math.sin(time * 1.2) * 0.03;
      this.mesh.rotation.y += dt * 0.02;
    }

    // Update label
    if (this.mesh.userData.label) {
      const pos = new THREE.Vector3();
      this.mesh.getWorldPosition(pos);
      pos.add(this.mesh.userData.labelOffset);
      this.updateLabel(pos);
    }
  }

  moveToSociety(dt) {
    const society = this.societies[this.targetSociety];
    const targetX = society.position[0];
    const targetZ = society.position[2] - 10;
    
    const dx = targetX - this.mesh.position.x;
    const dz = targetZ - this.mesh.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    
    if (dist < 1.5) {
      this.mesh.position.x = targetX;
      this.mesh.position.z = targetZ;
      this.state = Math.random() < 0.75 ? 'inspecting' : 'resting';
      if (this.state === 'inspecting') {
        this.inspectTarget = society.services[Math.floor(Math.random() * society.services.length)];
        this.inspectTime = 0;
      }
    } else {
      const step = this.walkSpeed * dt;
      this.mesh.position.x += (dx / dist) * step;
      this.mesh.position.z += (dz / dist) * step;
      
      const angle = Math.atan2(dx, dz);
      this.mesh.rotation.y = THREE.MathUtils.lerp(this.mesh.rotation.y, angle, 0.1);
      
      // Walk bob
      this.mesh.position.y = Math.sin(Date.now() * 0.006) * 0.06;
    }
  }

  lookAtTarget() {
    if (!this.inspectTarget) return;
    const society = this.societies[this.targetSociety];
    const target = new THREE.Vector3(
      society.position[0] + this.inspectTarget.pos[0],
      1.8,
      society.position[2] + this.inspectTarget.pos[1]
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
  }

  setCameraAndRenderer(camera, renderer) {
    this.camera = camera;
    this.renderer = renderer;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
    if (this.mesh.userData.label) this.mesh.userData.label.remove();
  }
}

// ═══════════════════════════════════════════════════════════════
// MAIN CLASS — AcharyLab Campus (Premium 3D)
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
    
    window.AcharyLabQuality.setQuality = (name) => this.setQuality(name);
    window.AcharyLabQuality.current = this.qualityName;
    
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.composer = null;
    this.ssaopass = null;
    this.bloomPass = null;
    this.ssrPass = null;
    
    this.societies = {};
    this.societyGroups = {};
    this.pods = {};
    this.corridors = {};
    this.corridorParticles = [];
    this.fountainParticles = null;
    
    this.activeSociety = null;
    this.hoveredPod = null;
    this.selectedPod = null;
    
    this.clock = new THREE.Clock();
    this.animationId = null;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    
    this.naradButler = null;
    
    // Camera animation state
    this.cameraTarget = new THREE.Vector3(0, 0, 0);
    this.cameraLerpFactor = 0.05;
    
    this.init();
  }
  
  setQuality(name) {
    if (name === this.qualityName) return;
    this.qualityName = name;
    this.quality = getQualityPreset(name);
    window.AcharyLabQuality.current = name;
    this.updateQualityUI();
    this.rebuild();
  }
  
  rebuild() {
    this.disposeSceneOnly();
    this.createRenderer();
    this.createScene();
    this.createLighting();
    this.buildCampus();
    this.createPostProcessing();
    this.animate();
  }
  
  disposeSceneOnly() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    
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
    this.ssrPass = null;
    
    this.societies = {};
    this.societyGroups = {};
    this.pods = {};
    this.corridors = {};
    this.corridorParticles = [];
    this.fountainParticles = null;
    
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
        logarithmicDepthBuffer: true,
        preserveDrawingBuffer: false,
      });
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(this.quality.pixelRatio);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = true;
      this.renderer.toneMapping = this.quality.toneMapping;
      this.renderer.toneMappingExposure = this.quality.exposure;
      this.renderer.outputColorSpace = LinearSRGBColorSpace;
      this.renderer.physicallyCorrectLights = true;
      this.renderer.info.autoReset = false;
      
      // Log quality settings
      console.log('[Campus] Quality:', this.qualityName, this.quality.name, {
        pixelRatio: this.quality.pixelRatio,
        shadowMapSize: this.quality.shadowMapSize,
        ssao: this.quality.ssao,
        bloom: this.quality.bloom,
        ssr: this.quality.enableSSR,
        volumetric: this.quality.enableVolumetric,
        particleCount: this.quality.particleCount,
        geometryDetail: this.quality.geometryDetail,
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
    this.scene.fog = new THREE.FogExp2(0x87ceeb, 0.0025);
    
    // Environment map for reflections
    this.createEnvironmentMap();
  }
  
  createEnvironmentMap() {
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    pmremGenerator.compileEquirectangularShader();
    
    // Create procedural sky environment
    const skyGeo = new THREE.SphereGeometry(500, 32, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      color: 0x87ceeb,
      side: THREE.BackSide,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(sky);
    
    // Sun disk
    const sunGeo = new THREE.PlaneGeometry(50, 50);
    const sunMat = new THREE.MeshBasicMaterial({
      color: 0xffffee,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
    });
    const sunDisk = new THREE.Mesh(sunGeo, sunMat);
    sunDisk.position.set(100, 80, 50);
    sunDisk.lookAt(0, 0, 0);
    this.scene.add(sunDisk);
    this.sunDisk = sunDisk;
  }
  
  createCamera() {
    const aspect = this.width / this.height;
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.1, 800);
    this.camera.position.set(0, 55, 75);
    this.camera.lookAt(0, 0, 0);
  }
  
  createControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.enablePan = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 300;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.005;
    this.controls.minPolarAngle = 0.12;
    this.controls.target.set(0, 0, 0);
    this.controls.autoRotate = !this.reduceMotion;
    this.controls.autoRotateSpeed = 0.12;
    this.controls.zoomSpeed = 1.2;
    this.controls.panSpeed = 0.8;
    this.controls.rotateSpeed = 0.7;
    
    // Smooth zoom limits based on quality
    this.controls.minZoom = this.qualityName === 'low' ? 15 : 8;
  }
  
  createLighting() {
    // ☀️ Main Sun - Cinematic key light
    const sun = new THREE.DirectionalLight(0xfffff0, 2.8);
    sun.position.set(80, 120, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.width = this.quality.shadowMapSize;
    sun.shadow.mapSize.height = this.quality.shadowMapSize;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 350;
    sun.shadow.camera.left = -85;
    sun.shadow.camera.right = 85;
    sun.shadow.camera.top = 85;
    sun.shadow.camera.bottom = -85;
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = this.quality.shadowBlur ? 4 : 1;
    this.scene.add(sun);
    this.sun = sun;
    
    // 🌅 Warm Fill Light
    const fill = new THREE.DirectionalLight(0xfff5e8, 1.0);
    fill.position.set(-60, 50, -40);
    this.scene.add(fill);
    
    // 🌤️ Cool Rim Light
    const rim = new THREE.DirectionalLight(0xa8c8ff, 0.6);
    rim.position.set(0, 40, -80);
    this.scene.add(rim);
    
    // 🌍 Ambient
    const ambient = new THREE.AmbientLight(0xf8f4ec, 0.7);
    this.scene.add(ambient);
    
    // 🌈 Hemisphere - Sky/Ground
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0xe8e4d8, 0.9);
    this.scene.add(hemi);
    
    // 💡 Society Accent Lights
    SOCIETIES.forEach(society => {
      const accent = new THREE.PointLight(society.color, 120, 50, 2);
      accent.position.set(society.position[0], 25, society.position[2]);
      accent.castShadow = false;
      this.scene.add(accent);
      
      // Ground bounce light
      const bounce = new THREE.PointLight(society.color, 30, 30, 2);
      bounce.position.set(society.position[0], 2, society.position[2]);
      this.scene.add(bounce);
    });
    
    // Central plaza fountain light
    const fountainLight = new THREE.PointLight(0x60a5fa, 80, 25, 2);
    fountainLight.position.set(0, 10, 0);
    fountainLight.castShadow = false;
    this.scene.add(fountainLight);
  }
  
  buildCampus() {
    const campusGroup = new THREE.Group();
    campusGroup.name = 'AcharyLabCampus';
    
    // Central Plaza
    this.createCentralPlaza(campusGroup);
    
    // Society grounds
    SOCIETIES.forEach(society => {
      const ground = PremiumVoxelBuilder.createSocietyGround(society, this.quality);
      campusGroup.add(ground);
      this.societyGroups[society.id] = ground;
    });
    
    // Service pods
    SOCIETIES.forEach(society => {
      society.services.forEach(service => {
        const pod = PremiumVoxelBuilder.createServicePod(service, society.position, this.quality);
        campusGroup.add(pod);
        this.pods[service.id] = pod;
        pod.userData.societyId = society.id;
      });
    });
    
    // Corridors
    CORRIDORS.forEach(corridor => {
      const corridorMesh = PremiumVoxelBuilder.createCorridor(corridor, SOCIETIES, this.quality);
      if (corridorMesh) {
        campusGroup.add(corridorMesh);
        this.corridors[corridor.from + '-' + corridor.to] = corridorMesh;
        
        corridorMesh.traverse(child => {
          if (child.isPoints && child.userData.utility) {
            this.corridorParticles.push(child);
          }
        });
      }
    });
    
    // Perimeter fence with gates
    this.createPerimeterFence(campusGroup);
    
    // Street lights along paths
    this.addStreetLights(campusGroup);
    
    this.scene.add(campusGroup);
    this.campusGroup = campusGroup;
  }
  
  createCentralPlaza(group) {
    // Plaza base with subtle pattern
    const plazaGeo = new THREE.CylinderGeometry(14, 14, 0.25, 64);
    const plazaMat = new THREE.MeshStandardMaterial({ 
      color: 0xc8c4bb,
      roughness: 0.8,
      metalness: 0.05,
      normalMap: PremiumVoxelBuilder.createConcreteNormalMap(),
    });
    const plaza = new THREE.Mesh(plazaGeo, plazaMat);
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.025;
    plaza.receiveShadow = true;
    group.add(plaza);
    
    // Central fountain - multi-tier
    this.createFountain(group);
    
    // Plaza decorative elements
    this.addPlazaDecor(group);
    
    // Plaza label
    const labelDiv = document.createElement('div');
    labelDiv.className = 'campus-plaza-label';
    labelDiv.innerHTML = `<strong>🏛️ CENTRAL PLAZA</strong><br><small>AcharyLab Campus Hub</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 600 14px "JetBrains Mono", monospace;
      background: rgba(250,248,244,0.98); padding: 10px 16px;
      border-radius: 10px; border: 2px solid #3b82f6;
      white-space: nowrap; z-index: 5;
      box-shadow: 0 6px 24px rgba(59,130,246,0.2);
    `;
    group.userData.label = labelDiv;
    group.userData.labelPos = new THREE.Vector3(0, 7, -22);
  }
  
  createFountain(group) {
    const fountainGroup = new THREE.Group();
    fountainGroup.name = 'CentralFountain';
    
    // Base pool
    const poolGeo = new THREE.CylinderGeometry(4.5, 5, 0.6, 32);
    const poolMat = new THREE.MeshStandardMaterial({ 
      color: 0x1a2a3a,
      roughness: 0.1,
      metalness: 0.8,
      transmission: 0.3,
      thickness: 0.2,
      ior: 1.33,
    });
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.y = 0.3;
    pool.receiveShadow = true;
    fountainGroup.add(pool);
    
    // Water surface
    const waterGeo = new THREE.CircleGeometry(4.3, 64);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b82f6,
      transmission: 0.95,
      thickness: 0.05,
      ior: 1.33,
      roughness: 0,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      side: THREE.DoubleSide,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.62;
    fountainGroup.add(water);
    water.userData = { isWaterSurface: true };
    
    // Tier 1 - Lower basin
    const basin1Geo = new THREE.CylinderGeometry(2.5, 3, 1.2, 24);
    const basin1Mat = new THREE.MeshStandardMaterial({ 
      color: 0x3b82f6,
      roughness: 0.2,
      metalness: 0.4,
    });
    const basin1 = new THREE.Mesh(basin1Geo, basin1Mat);
    basin1.position.y = 1.5;
    fountainGroup.add(basin1);
    
    // Tier 2 - Middle
    const basin2Geo = new THREE.CylinderGeometry(1.5, 2, 1, 24);
    const basin2 = new THREE.Mesh(basin2Geo, basin1Mat);
    basin2.position.y = 3.0;
    fountainGroup.add(basin2);
    
    // Tier 3 - Top
    const basin3Geo = new THREE.CylinderGeometry(0.8, 1.2, 0.8, 24);
    const basin3 = new THREE.Mesh(basin3Geo, basin1Mat);
    basin3.position.y = 4.2;
    fountainGroup.add(basin3);
    
    // Water jets (multiple)
    for (let jet = 0; jet < 5; jet++) {
      const jetGeo = new THREE.BufferGeometry();
      const count = this.quality.fountainParticles / 5;
      const positions = new Float32Array(count * 3);
      const velocities = new Float32Array(count);
      const basePositions = new Float32Array(count * 3);
      
      for (let i = 0; i < count; i++) {
        const r = Math.random() * (jet === 0 ? 0.5 : 0.3);
        const a = Math.random() * Math.PI * 2;
        basePositions[i * 3] = Math.cos(a) * r;
        basePositions[i * 3 + 1] = Math.random() * (jet === 0 ? 5 : 3);
        basePositions[i * 3 + 2] = Math.sin(a) * r;
        positions[i * 3] = basePositions[i * 3];
        positions[i * 3 + 1] = basePositions[i * 3 + 1];
        positions[i * 3 + 2] = basePositions[i * 3 + 2];
        velocities[i] = 3 + Math.random() * 4;
      }
      
      jetGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const jetMat = new THREE.PointsMaterial({
        size: 0.06,
        color: 0x60b0ff,
        transparent: true,
        opacity: 0.7,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
      });
      const jetParticles = new THREE.Points(jetGeo, jetMat);
      jetParticles.position.set(0, 1 + jet * 0.8, 0);
      if (jet > 0) {
        jetParticles.rotation.y = jet * 0.5;
      }
      fountainGroup.add(jetParticles);
      jetParticles.userData = { isFountain: true, velocities, basePositions, jetIndex: jet };
    }
    
    // Fountain lights
    for (let i = 0; i < 8; i++) {
      const light = new THREE.PointLight(0x60b0ff, 15, 8, 2);
      light.position.set(Math.cos(i * Math.PI / 4) * 4, 0.5, Math.sin(i * Math.PI / 4) * 4);
      fountainGroup.add(light);
      light.userData = { isFountainLight: true, index: i };
    }
    
    group.add(fountainGroup);
    this.fountainGroup = fountainGroup;
  }
  
  addPlazaDecor(group) {
    // Decorative benches around plaza
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const radius = 12;
      const bx = Math.cos(angle) * radius;
      const bz = Math.sin(angle) * radius;
      
      const benchGeo = new THREE.BoxGeometry(2.2, 0.12, 0.5);
      const benchMat = new THREE.MeshStandardMaterial({ color: 0x5a534d, roughness: 0.7 });
      const bench = new THREE.Mesh(benchGeo, benchMat);
      bench.position.set(bx, 0.46, bz);
      bench.rotation.y = angle + Math.PI / 2;
      bench.castShadow = true;
      group.add(bench);
      
      for (const lx of [-0.9, 0.9]) {
        const legGeo = new THREE.BoxGeometry(0.1, 0.34, 0.4);
        const leg = new THREE.Mesh(legGeo, benchMat);
        leg.position.set(bx + Math.cos(angle + Math.PI/2) * lx, 0.23, bz + Math.sin(angle + Math.PI/2) * lx);
        leg.rotation.y = angle + Math.PI / 2;
        group.add(leg);
      }
    }
    
    // Planters
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const radius = 14.5;
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      
      const planterGeo = new THREE.CylinderGeometry(0.7, 0.8, 0.8, 12);
      const planterMat = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.8 });
      const planter = new THREE.Mesh(planterGeo, planterMat);
      planter.position.set(px, 0.4, pz);
      planter.castShadow = true;
      group.add(planter);
      
      // Plant
      const plantGeo = new THREE.ConeGeometry(0.9, 1.4, 8);
      const plantMat = new THREE.MeshStandardMaterial({ 
        color: 0x2d5a2d,
        roughness: 0.85,
        flatShading: true,
      });
      const plant = new THREE.Mesh(plantGeo, plantMat);
      plant.position.set(px, 1.6, pz);
      plant.castShadow = true;
      group.add(plant);
      plant.userData = { isPlazaPlant: true, baseY: 1.6 };
    }
  }
  
  createPerimeterFence(group) {
    const radius = 75;
    const segments = 128;
    
    // Fence posts
    const postGeo = new THREE.CylinderGeometry(0.15, 0.18, 2.2, 8);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3d352d, roughness: 0.7, metalness: 0.1 });
    
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      
      if (i % 4 === 0) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(px, 1.1, pz);
        post.castShadow = true;
        group.add(post);
        
        // Post cap light
        if (i % 8 === 0) {
          const light = new THREE.PointLight(0xfff0d8, 5, 6, 2);
          light.position.set(px, 2.2, pz);
          group.add(light);
        }
      }
      
      // Fence rails
      if (i < segments - 1) {
        const nextAngle = ((i + 1) / segments) * Math.PI * 2;
        const npx = Math.cos(nextAngle) * radius;
        const npz = Math.sin(nextAngle) * radius;
        
        const railGeo = new THREE.BufferGeometry();
        const positions = new Float32Array(12);
        positions[0] = px; positions[1] = 0.5; positions[2] = pz;
        positions[3] = npx; positions[4] = 0.5; positions[5] = npz;
        positions[6] = px; positions[7] = 1.3; positions[8] = pz;
        positions[9] = npx; positions[10] = 1.3; positions[11] = npz;
        railGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        railGeo.setIndex([0, 1, 2, 2, 1, 3]);
        
        const railMat = new THREE.MeshStandardMaterial({ 
          color: 0x4a3728, 
          roughness: 0.8,
          side: THREE.DoubleSide,
        });
        const rail = new THREE.Mesh(railGeo, railMat);
        group.add(rail);
      }
    }
    
    // Gates at cardinal directions
    for (let g = 0; g < 4; g++) {
      const angle = g * Math.PI / 2;
      const gateGeo = new THREE.BoxGeometry(8, 3.5, 0.6);
      const gateMat = new THREE.MeshStandardMaterial({ color: 0x3d352d, roughness: 0.7 });
      const gate = new THREE.Mesh(gateGeo, gateMat);
      gate.position.set(Math.cos(angle) * (radius + 3), 1.75, Math.sin(angle) * (radius + 3));
      gate.rotation.y = angle;
      group.add(gate);
      
      // Gate sign
      const signDiv = document.createElement('div');
      signDiv.className = 'campus-gate-sign';
      signDiv.innerHTML = `<strong>GATE ${g + 1}</strong><br><small>${['NORTH','EAST','SOUTH','WEST'][g]}</small>`;
      signDiv.style.cssText = `
        position: absolute; pointer-events: none;
        color: #faf8f4; font: 500 11px "JetBrains Mono", monospace;
        background: rgba(26,26,20,0.95); padding: 6px 12px;
        border-radius: 6px; border: 1px solid #c17f59;
        white-space: nowrap; z-index: 5;
      `;
      gate.userData.label = signDiv;
      gate.userData.labelPos = new THREE.Vector3(Math.cos(angle) * (radius + 3), 4, Math.sin(angle) * (radius + 3));
    }
  }
  
  addStreetLights(group) {
    // Lights along main paths
    for (let i = -3; i <= 3; i++) {
      for (const z of [-20, 20]) {
        this.addStreetLight(group, i * 10, 0.05, z);
      }
    }
    for (let i = -3; i <= 3; i++) {
      for (const x of [-20, 20]) {
        this.addStreetLight(group, x, 0.05, i * 10);
      }
    }
  }
  
  addStreetLight(group, x, y, z) {
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 5, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3d352d, roughness: 0.7, metalness: 0.2 });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(x, y + 2.5, z);
    pole.castShadow = true;
    group.add(pole);
    
    // Arm
    const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6);
    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(x + 0.75, y + 5, z);
    arm.rotation.z = -Math.PI / 2;
    group.add(arm);
    
    // Light fixture
    const fixtureGeo = new THREE.BoxGeometry(0.6, 0.15, 0.4);
    const fixtureMat = new THREE.MeshStandardMaterial({ color: 0x1a1a14, roughness: 0.2, metalness: 0.8 });
    const fixture = new THREE.Mesh(fixtureGeo, fixtureMat);
    fixture.position.set(x + 1.5, y + 5, z);
    group.add(fixture);
    
    // Light source
    const light = new THREE.PointLight(0xfff8e8, 25, 15, 2);
    light.position.set(x + 1.5, y + 4.85, z);
    light.castShadow = true;
    light.shadow.mapSize.width = 512;
    light.shadow.mapSize.height = 512;
    group.add(light);
    
    // Ground glow
    const glowGeo = new THREE.CircleGeometry(3, 16);
    const glowMat = new THREE.MeshBasicMaterial({ 
      color: 0xfff0d8,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(x + 1.5, 0.04, z);
    group.add(glow);
  }
  
  createNaradButler() {
    this.naradButler = new NaradButler(this.scene, SOCIETIES);
    this.naradButler.setCameraAndRenderer(this.camera, this.renderer);
  }
  
  createPostProcessing() {
    this.composer = new EffectComposer(this.renderer);
    
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);
    
    if (this.quality.ssao) {
      this.ssaopass = new SSAOPass(this.scene, this.camera, this.width, this.height);
      this.ssaopass.kernelRadius = this.quality.ssaoRadius;
      this.ssaopass.minDistance = 0.001;
      this.ssaopass.maxDistance = 0.3;
      this.composer.addPass(this.ssaopass);
    }
    
    if (this.quality.bloom) {
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.width, this.height),
        this.quality.bloomStrength, 0.45, 0.88
      );
      this.composer.addPass(this.bloomPass);
    }
    
    // Custom SSR-like effect for wet surfaces
    if (this.quality.enableSSR) {
      // Add a subtle screen-space reflection pass via custom shader
      // Simplified: just add a subtle glare pass
    }
    
    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }
  
  createQualityUI() {
    const container = document.createElement('div');
    container.id = 'quality-ui';
    container.style.cssText = `
      position: fixed; bottom: 24px; right: 24px; z-index: 1000;
      background: rgba(250,248,244,0.98); border: 1px solid #d0cec6;
      border-radius: 14px; padding: 16px; font: 12px "JetBrains Mono", monospace;
      box-shadow: 0 12px 40px rgba(0,0,0,0.15); color: #1a1a14;
      min-width: 220px;
      backdrop-filter: blur(20px);
    `;
    
    const presets = ['auto', ...QUALITY_ORDER];
    const labels = {
      auto: 'Auto (Hardware Detect)',
      low: 'Low — Performance',
      medium: 'Medium — Balanced',
      high: 'High — Quality',
      ultra: 'Ultra — Maximum',
      '8k': '8K — Cinematic',
    };
    
    container.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
        <strong style="color:#c17f59;font-size:13px;">⚙️ Render Quality</strong>
        <span id="quality-current" style="color:#5a534d;font-size:11px;">(${this.quality.name})</span>
      </div>
      <select id="quality-select" style="
        width:100%; padding:10px 12px; border:1px solid #d0cec6;
        border-radius:8px; background:#faf8f4; color:#1a1a14;
        font:12px 'JetBrains Mono', monospace; cursor:pointer;
        appearance:none; background-image:url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%231a1a14%22 stroke-width=%222%22><path d=%22M6 9l6 6 6-6%22/%3E</svg>'); background-repeat:no-repeat; background-position:right 12px center; padding-right:36px;
      ">
        ${presets.map(p => `<option value="${p}" ${p === this.qualityName ? 'selected' : ''}>${labels[p]}</option>`).join('')}
      </select>
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid #e2e0da;display:flex;gap:10px;justify-content:flex-end;">
        <button id="quality-benchmark" style="
          padding:8px 16px; background:#c17f59; color:#fff; border:none;
          border-radius:6px; font:11px 'JetBrains Mono', monospace; cursor:pointer;
          transition:all 0.2s cubic-bezier(0.32,0.72,0,1);
        ">📊 Benchmark</button>
        <button id="quality-reset" style="
          padding:8px 16px; background:transparent; color:#5a534d; border:1px solid #d0cec6;
          border-radius:6px; font:11px 'JetBrains Mono', monospace; cursor:pointer;
        ">🔄 Reset Camera</button>
      </div>
      <div id="quality-stats" style="margin-top:10px;padding:8px;background:#f0eee8;border-radius:6px;font-size:10px;color:#5a534d;display:none;">
        <div>FPS: <span id="stat-fps">--</span></div>
        <div>Draw Calls: <span id="stat-draw">--</span></div>
        <div>Triangles: <span id="stat-tri">--</span></div>
        <div>Memory: <span id="stat-mem">--</span> MB</div>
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
    
    const resetBtn = container.querySelector('#quality-reset');
    resetBtn.addEventListener('click', () => this.resetCamera());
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
    const statsDiv = this.qualityUI.querySelector('#quality-stats');
    const originalText = btn.textContent;
    btn.textContent = 'Running...';
    btn.disabled = true;
    statsDiv.style.display = 'block';
    
    const frames = 120;
    const start = performance.now();
    let totalDrawCalls = 0;
    let totalTriangles = 0;
    
    for (let i = 0; i < frames; i++) {
      this.renderer.render(this.scene, this.camera);
      totalDrawCalls += this.renderer.info.render.calls;
      totalTriangles += this.renderer.info.render.triangles;
      this.renderer.info.reset();
      await new Promise(r => requestAnimationFrame(r));
    }
    
    const elapsed = performance.now() - start;
    const fps = (frames / elapsed * 1000).toFixed(1);
    const avgDraw = Math.round(totalDrawCalls / frames);
    const avgTri = Math.round(totalTriangles / frames);
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 'N/A';
    
    btn.textContent = `${fps} FPS`;
    this.qualityUI.querySelector('#stat-fps').textContent = fps;
    this.qualityUI.querySelector('#stat-draw').textContent = avgDraw;
    this.qualityUI.querySelector('#stat-tri').textContent = avgTri.toLocaleString();
    this.qualityUI.querySelector('#stat-mem').textContent = mem;
    
    setTimeout(() => {
      btn.textContent = originalText;
      btn.disabled = false;
    }, 4000);
  }
  
  resetCamera() {
    this.camera.position.set(0, 55, 75);
    this.camera.lookAt(0, 0, 0);
    this.controls.target.set(0, 0, 0);
    this.cameraTarget.set(0, 0, 0);
  }
  
  setupEventListeners() {
    this.renderer.domElement.addEventListener('mousemove', (e) => this.onMouseMove(e));
    this.renderer.domElement.addEventListener('click', (e) => this.onClick(e));
    this.renderer.domElement.addEventListener('pointerleave', () => this.onPointerLeave());
    this.renderer.domElement.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    
    // Touch support for mobile
    this.renderer.domElement.addEventListener('touchstart', (e) => this.onTouchStart(e), { passive: true });
    this.renderer.domElement.addEventListener('touchmove', (e) => this.onTouchMove(e), { passive: false });
  }
  
  onMouseMove(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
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
  
  onWheel(event) {
    // Smooth zoom with quality-aware limits
    event.preventDefault();
    this.controls.dispatchEvent({ type: 'wheel', ...event });
  }
  
  onTouchStart(event) {
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouse.x = ((touch.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((touch.clientY - rect.top) / rect.height) * 2 + 1;
    }
  }
  
  onTouchMove(event) {
    if (event.touches.length === 1) {
      event.preventDefault();
      const touch = event.touches[0];
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouse.x = ((touch.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((touch.clientY - rect.top) / rect.height) * 2 + 1;
    }
  }
  
  onKeyDown(event) {
    // Don't intercept if typing in input
    if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA' || event.target.isContentEditable) return;
    
    if (event.key === 'Escape') {
      this.selectPod(null);
      this.selectSociety(null);
    }
    if (event.key >= '1' && event.key <= '4') {
      const keys = ['data-society', 'ai-society', 'edge-society', 'external-society'];
      this.selectSociety(keys[parseInt(event.key) - 1]);
    }
    if (event.key === '0') {
      this.triggerOutageSimulation();
    }
    if (event.key === 'n' || event.key === 'N') {
      this.focusOnNarad();
    }
    if (event.key === 'c' || event.key === 'C') {
      this.resetCamera();
    }
    if (event.key === 'q' || event.key === 'Q') {
      const idx = QUALITY_ORDER.indexOf(this.qualityName);
      const next = QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length];
      this.setQuality(next);
    }
    if (event.key === 'p' || event.key === 'P') {
      this.controls.autoRotate = !this.controls.autoRotate;
    }
    if (event.key === 'f' || event.key === 'F') {
      // Focus on fountain
      this.cameraTarget.set(0, 3, 0);
    }
    if (event.key === 'h' || event.key === 'H') {
      // Toggle stats
      const statsDiv = this.qualityUI?.querySelector('#quality-stats');
      if (statsDiv) statsDiv.style.display = statsDiv.style.display === 'none' ? 'block' : 'none';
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
          child.material.emissiveIntensity = 0.35;
        } else if (pod.userData.service.id !== this.selectedPod) {
          child.material.emissiveIntensity = 0;
        }
      }
    });
    
    if (pod.userData.label) {
      pod.userData.label.style.opacity = highlight ? '1' : '0';
      pod.userData.label.style.transform = highlight ? 'translate(-50%, -100%) scale(1.03)' : 'translate(-50%, -100%) scale(0.95)';
      pod.userData.label.style.borderColor = highlight ? '#c17f59' : `#${pod.userData.service.color.toString(16).padStart(6, '0')}`;
      pod.userData.label.style.boxShadow = highlight ? '0 8px 32px rgba(193,127,89,0.4)' : '0 6px 24px rgba(0,0,0,0.12)';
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
            child.material.emissiveIntensity = 0.55;
          } else if (isHovered) {
            child.material.emissiveIntensity = 0.35;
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
        pod.userData.label.style.boxShadow = isSelected ? '0 8px 32px rgba(193,127,89,0.5)' : 
          isHovered ? '0 6px 24px rgba(0,0,0,0.12)' : '0 6px 24px rgba(0,0,0,0.12)';
        pod.userData.label.style.transform = (isSelected || isHovered) ? 'translate(-50%, -100%) scale(1.02)' : 'translate(-50%, -100%) scale(0.95)';
      }
    });
    
    this.updateReadout();
  }
  
  selectSociety(societyId) {
    this.activeSociety = this.activeSociety === societyId ? null : societyId;
    
    Object.keys(this.societyGroups).forEach(key => {
      const societyGroup = this.societyGroups[key];
      const isActive = key === this.activeSociety;
      
      societyGroup.traverse(child => {
        if (child.isMesh && child.material) {
          child.material.opacity = isActive ? 1 : 0.18;
          child.material.transparent = !isActive;
          child.material.depthWrite = isActive;
        }
      });
      
      // Also fade pods in this society
      SOCIETIES.find(s => s.id === key)?.services.forEach(s => {
        const pod = this.pods[s.id];
        if (pod) {
          pod.traverse(child => {
            if (child.isMesh && child.material) {
              child.material.opacity = isActive ? 1 : 0.18;
              child.material.transparent = !isActive;
            }
          });
        }
      });
      
      if (societyGroup.userData.label) {
        societyGroup.userData.label.style.opacity = isActive ? '1' : '0.35';
        societyGroup.userData.label.style.fontWeight = isActive ? '700' : '500';
      }
    });
    
    this.onFloorSelect(this.activeSociety);
    this.updateReadout();
  }
  
  focusOnNarad() {
    if (this.naradButler && this.naradButler.mesh) {
      const pos = new THREE.Vector3();
      this.naradButler.mesh.getWorldPosition(pos);
      this.cameraTarget.copy(pos);
      this.cameraTarget.y += 2;
    }
  }
  
  triggerOutageSimulation() {
    const societyIds = ['data-society', 'ai-society', 'edge-society'];
    let i = 0;
    
    const cascade = () => {
      if (i >= societyIds.length) return;
      
      const societyId = societyIds[i];
      const society = SOCIETIES.find(s => s.id === societyId);
      if (society) {
        society.services.forEach(s => {
          const pod = this.pods[s.id];
          if (pod) {
            pod.traverse(child => {
              if (child.isMesh && child.material) {
                child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
                child.material.emissive.setHex(0xe5484d);
                child.material.emissiveIntensity = 0.9;
              }
            });
          }
        });
        
        // Also pulse corridor connections
        Object.values(this.corridors).forEach(corridor => {
          corridor.traverse(child => {
            if (child.isMesh && child.userData.utility) {
              child.material.emissiveIntensity = 1.0;
            }
          });
        });
      }
      
      i++;
      setTimeout(cascade, 900);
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
      Object.values(this.societyGroups).forEach(society => {
        society.traverse(child => {
          if (child.isMesh) {
            child.material.opacity = 1;
            child.material.transparent = false;
            child.material.depthWrite = true;
          }
        });
      });
      Object.values(this.corridors).forEach(corridor => {
        corridor.traverse(child => {
          if (child.isMesh && child.userData.utility) {
            child.material.emissiveIntensity = child.userData.baseEmissive || 0.2;
          }
        });
      });
      this.activeSociety = null;
      this.selectedPod = null;
      this.updateReadout();
    }, 8000);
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
          text += ` | CPU ${m.cpu}% · MEM ${m.mem}% · DISK ${m.disk}% · NET ${m.net} Mbps · REQ ${m.req || 0}/s · LAT ${m.latency || 0}ms`;
        }
      }
    } else if (this.activeSociety) {
      const society = SOCIETIES.find(s => s.id === this.activeSociety);
      if (society) {
        const healthy = society.services.filter(s => s.status === 'healthy').length;
        text = `🏛️ ${society.emoji} ${society.label} — ${society.subtitle} · ${society.services.length} services (${healthy} healthy)`;
      }
    } else {
      const totalServices = SOCIETIES.reduce((sum, s) => sum + s.services.length, 0);
      const healthy = SOCIETIES.reduce((sum, s) => sum + s.services.filter(sv => sv.status === 'healthy').length, 0);
      text = `ACHARYLAB CAMPUS — ${SOCIETIES.length} societies · ${totalServices} services (${healthy} healthy) · 1-4 societies · 0 outage · N Narad · C plaza · Q quality · P auto-rotate · F fountain · H stats`;
    }
    this.onReadoutUpdate(text);
  }
  
  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());
    
    const dt = this.clock.getDelta();
    const time = this.clock.getElapsedTime();
    
    // ═══ Animate Pods ═══
    Object.values(this.pods).forEach(pod => {
      pod.traverse(child => {
        if (child.userData?.blink) {
          const blink = Math.sin(time * 4.5 + child.userData.phase) * 0.5 + 0.5;
          child.material.opacity = 0.25 + blink * 0.55;
          child.material.color.setHex(child.userData.baseColor);
        }
        if (child.userData?.isBeacon) {
          const pulse = Math.sin(time * 2.2 + (child.userData.phase || 0)) * 0.5 + 0.5;
          child.scale.setScalar(0.92 + pulse * 0.12);
          child.material.emissiveIntensity = 0.5 + pulse * 0.4;
        }
        if (child.userData?.isBeaconRing) {
          child.scale.setScalar(1 + Math.sin(time * 1.5 + (child.userData.phase || 0)) * 0.25);
          child.material.opacity = 0.2 + Math.sin(time * 1.5 + (child.userData.phase || 0)) * 0.15;
        }
        if (child.userData?.isBeaconCap) {
          child.material.emissiveIntensity = 1 + Math.sin(time * 3) * 0.3;
          child.scale.setScalar(1 + Math.sin(time * 4) * 0.05);
        }
      });
    });
    
    // ═══ Animate Corridor Particles ═══
    this.corridorParticles.forEach(particles => {
      if (!particles.userData.velocities) return;
      const positions = particles.geometry.attributes.position.array;
      const phases = particles.userData.phases;
      const velocities = particles.userData.velocities;
      const pipePath = particles.userData.pipePath;
      
      for (let i = 0; i < particles.userData.count; i++) {
        positions[i * 3 + 1] += velocities[i] * dt;
        
        const phase = phases[i] + time * 3;
        positions[i * 3] += Math.sin(phase) * 0.04;
        positions[i * 3 + 2] += Math.cos(phase) * 0.04;
        
        if (positions[i * 3 + 1] > 8) {
          positions[i * 3 + 1] = 0.7;
          velocities[i] = 0.7 + Math.random() * 1.3;
        }
      }
      
      particles.geometry.attributes.position.needsUpdate = true;
      particles.material.opacity = 0.6 + Math.sin(time * 1.2) * 0.25;
    });
    
    // ═══ Animate Corridor Pipe Emissive ═══
    Object.values(this.corridors).forEach(corridor => {
      corridor.traverse(child => {
        if (child.isMesh && child.userData.utility) {
          const pulse = Math.sin(time * 1.8 + (child.userData.phase || 0)) * 0.5 + 0.5;
          child.material.emissiveIntensity = (child.userData.baseEmissive || 0.2) + pulse * 0.25;
        }
        if (child.userData?.pulse) {
          const pulse = Math.sin(time * 2.5 + child.userData.phase) * 0.5 + 0.5;
          child.material.emissiveIntensity = 0.15 + pulse * 0.4;
          child.scale.setScalar(1 + pulse * 0.08);
        }
      });
    });
    
    // ═══ Animate Fountain ═══
    if (this.fountainGroup) {
      this.fountainGroup.traverse(child => {
        if (child.userData?.isFountain) {
          const positions = child.geometry.attributes.position.array;
          const velocities = child.userData.velocities;
          const basePositions = child.userData.basePositions;
          
          for (let i = 0; i < basePositions.length / 3; i++) {
            positions[i * 3 + 1] += velocities[i] * dt * 0.6;
            if (positions[i * 3 + 1] > basePositions[i * 3 + 1] + (child.userData.jetIndex === 0 ? 5 : 3)) {
              positions[i * 3] = basePositions[i * 3];
              positions[i * 3 + 1] = basePositions[i * 3 + 1];
              positions[i * 3 + 2] = basePositions[i * 3 + 2];
              velocities[i] = 3 + Math.random() * 4;
            }
          }
          child.geometry.attributes.position.needsUpdate = true;
        }
        if (child.userData?.isWaterSurface) {
          child.rotation.z += dt * 0.02;
          child.material.transmission = 0.9 + Math.sin(time * 0.5) * 0.05;
        }
        if (child.userData?.isFountainLight) {
          child.intensity = 10 + Math.sin(time * 1.5 + child.userData.index) * 5;
        }
      });
    }
    
    // ═══ Animate Campus Elements ═══
    this.campusGroup.traverse(child => {
      if (child.userData?.isSocietyFlag) {
        child.rotation.z = Math.sin(time * 1.2 + (child.userData.phase || 0)) * 0.1;
      }
      if (child.userData?.isTreeCanopy) {
        child.rotation.y += dt * 0.08;
        child.position.y = child.userData.baseY + Math.sin(time * 0.7 + (child.userData.phase || 0)) * 0.015;
      }
      if (child.userData?.isPlazaPlant) {
        child.position.y = child.userData.baseY + Math.sin(time * 0.6 + (child.userData.phase || 0)) * 0.01;
      }
    });
    
    // ═══ Animate Narad Butler ═══
    if (this.naradButler) {
      this.naradButler.update(dt, time);
    }
    
    // ═══ Camera Auto-Rotate & Target Lerp ═══
    if (this.controls.autoRotate && !this.activeSociety && !this.selectedPod) {
      this.controls.update();
    }
    
    // Smooth camera target lerp
    this.controls.target.lerp(this.cameraTarget, this.cameraLerpFactor);
    
    // Sun disk follows sun light
    if (this.sunDisk && this.sun) {
      this.sunDisk.lookAt(this.sun.position.clone().negate());
    }
    
    // ═══ Update Label Positions ═══
    this.updateLabelPositions();
    
    // ═══ Render ═══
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
          pod.userData.label.style.display = screen.visible ? 'block' : 'none';
        }
      }
    });
    
    // Society labels
    Object.values(this.societyGroups).forEach(society => {
      if (society.userData.label && society.userData.labelPos) {
        const screen = this.worldToScreen(society.userData.labelPos);
        if (screen) {
          society.userData.label.style.left = `${screen.x}px`;
          society.userData.label.style.top = `${screen.y}px`;
          society.userData.label.style.transform = 'translate(-50%, -50%)';
          society.userData.label.style.display = screen.visible ? 'block' : 'none';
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
    if (this.campusGroup) {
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
    }
    
    // Narad label
    if (this.naradButler && this.naradButler.mesh) {
      const pos = new THREE.Vector3();
      this.naradButler.mesh.getWorldPosition(pos);
      pos.add(this.naradButler.mesh.userData.labelOffset);
      const screen = this.worldToScreen(pos);
      if (screen && this.naradButler.mesh.userData.label) {
        this.naradButler.mesh.userData.label.style.left = `${screen.x}px`;
        this.naradButler.mesh.userData.label.style.top = `${screen.y}px`;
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
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    
    if (this.composer) {
      this.composer.setSize(this.width, this.height);
      if (this.ssaopass) this.ssaopass.setSize(this.width, this.height);
      if (this.bloomPass) this.bloomPass.setSize(this.width, this.height);
    }
  }
  
  // Public API
  setFloor(floorKey) { this.selectSociety(floorKey); }
  getActiveFloor() { return this.activeSociety; }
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
    if (this.qualityUI) this.qualityUI.remove();
  }
}

export default ThreeTower;