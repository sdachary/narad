/**
 * AcharyLab Tower — True 3D Infrastructure Building
 * Three.js + React Three Fiber patterns adapted for vanilla ES modules
 * Renders directly in the shell's view-floor section (no iframe)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ACESFilmicToneMapping, LinearSRGBColorSpace } from 'three';

const FLOOR_DATA = {
  oradb: {
    label: 'DATA TIER',
    subtitle: 'oradb · 140.245.227.176',
    color: 0x3b82f6,
    services: [
      { name: 'PostgreSQL 16', type: 'database', color: 0x2563eb, position: [-1.5, 0, -1.5] },
      { name: 'PostgREST', type: 'api', color: 0x059669, position: [-0.5, 0, -1.5] },
      { name: 'Redis', type: 'cache', color: 0xdc2626, position: [0.5, 0, -1.5] },
      { name: 'Better-Auth', type: 'auth', color: 0x7c3aed, position: [1.5, 0, -1.5] },
      { name: 'Mail-Relay', type: 'service', color: 0xf59e0b, position: [-1.5, 0, -0.5] },
      { name: 'Sampada API', type: 'app', color: 0x22c55e, position: [-0.5, 0, -0.5] },
      { name: 'Bepara API', type: 'api', color: 0x0d9488, position: [0.5, 0, -0.5] },
      { name: 'Sadhan Server', type: 'app', color: 0x6366f1, position: [1.5, 0, -0.5] },
      { name: 'Gatus', type: 'monitoring', color: 0xeab308, position: [-1.5, 0, 0.5] },
    ]
  },
  oradev: {
    label: 'AI TIER',
    subtitle: 'oradev · 68.233.97.153',
    color: 0x7c3aed,
    services: [
      { name: 'MCP Hub', type: 'ai', color: 0xf59e0b, position: [-1.5, 0, -1.5] },
      { name: 'ttyd', type: 'terminal', color: 0x22c55e, position: [-0.5, 0, -1.5] },
      { name: 'Pi-hole', type: 'dns', color: 0x3498db, position: [0.5, 0, -1.5] },
      { name: 'Unbound', type: 'dns', color: 0xa78bfa, position: [1.5, 0, -1.5] },
      { name: 'Tailscale', type: 'network', color: 0x059669, position: [-1.5, 0, -0.5] },
      { name: 'fail2ban', type: 'security', color: 0x94a3b8, position: [-0.5, 0, -0.5] },
      { name: 'step-ca', type: 'security', color: 0x16a34a, position: [0.5, 0, -0.5] },
      { name: 'coturn', type: 'network', color: 0xf97316, position: [1.5, 0, -0.5] },
    ]
  },
  cloudflare: {
    label: 'EDGE TIER',
    subtitle: 'Cloudflare Pages · 10 apps',
    color: 0xf38020,
    services: [
      { name: 'Chitragupta', type: 'app', color: 0xf97316, position: [-1.5, 0, -1.5] },
      { name: 'Bepara', type: 'app', color: 0x3b82f6, position: [-0.5, 0, -1.5] },
      { name: 'Udhyam', type: 'app', color: 0xeab308, position: [0.5, 0, -1.5] },
      { name: 'Sampada', type: 'app', color: 0xa855f7, position: [1.5, 0, -1.5] },
      { name: 'Sadhan', type: 'app', color: 0x6366f1, position: [-1.5, 0, -0.5] },
      { name: 'Vishwakarma', type: 'app', color: 0x0d9488, position: [-0.5, 0, -0.5] },
      { name: 'Darpan', type: 'app', color: 0xef4444, position: [0.5, 0, -0.5] },
      { name: 'Prayog', type: 'app', color: 0x06b6d4, position: [1.5, 0, -0.5] },
      { name: 'Portfolio', type: 'app', color: 0xf8fafc, position: [1.5, 0, 0.5] },
    ]
  },
  external: {
    label: 'EXTERNAL',
    subtitle: 'Rooftop Plant Room',
    color: 0x64748b,
    services: [
      { name: 'GitHub', type: 'scm', color: 0x181717, position: [-1, 0, 1] },
      { name: 'Notion', type: 'saas', color: 0xffffff, position: [1, 0, 1] },
    ]
  }
};

const UTILITY_RISERS = [
  { name: 'power', color: 0xff6b35, pos: [-0.8, -0.8], label: 'Power — Compute' },
  { name: 'water', color: 0x2196f3, pos: [0.8, -0.8], label: 'Water — Data/API' },
  { name: 'fiber', color: 0xffeb3b, pos: [0.8, 0.8], label: 'Fiber — Network/DNS' },
  { name: 'cooling', color: 0x00e5ff, pos: [-0.8, 0.8], label: 'Cooling — Monitoring' }
];

export class ThreeTower {
  constructor(options = {}) {
    this.container = options.container;
    this.onFloorSelect = options.onFloorSelect || (() => {});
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
    this.risers = {};
    this.activeFloor = null;
    this.hoveredFloor = null;
    this.clock = new THREE.Clock();
    this.animationId = null;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    this.floorHeight = 4;
    this.floorSpacing = 0.5;
    this.baseY = 0;
    this.coreRadius = 0.6;
    
    this.init();
  }
  
  async init() {
    this.createRenderer();
    this.createScene();
    this.createCamera();
    this.createControls();
    this.createLighting();
    this.createBuilding();
    this.createPostProcessing();
    this.setupEventListeners();
    this.animate();
    
    // Handle resize
    window.addEventListener('resize', () => this.onResize());
  }
  
  createRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.createCanvas(),
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setSize(this.width, this.height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.outputColorSpace = LinearSRGBColorSpace;
      this.renderer.physicallyCorrectLights = true;
    } catch (e) {
      console.error('[ThreeTower] WebGLRenderer creation failed:', e);
      this.showError('WebGL not supported in this browser');
      return;
    }
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.physicallyCorrectLights = true;
  }
  
  createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    this.container.appendChild(canvas);
    return canvas;
  }
  
  showError(message) {
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = `
      position: absolute; inset: 0; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 16px;
      background: var(--bg-primary, #03050a); color: var(--fg-muted, #8c8c90);
      font: 400 14px var(--font-mono, monospace); padding: 24px; text-align: center;
    `;
    errorDiv.innerHTML = `
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>
      </svg>
      <p>${message}</p>
      <small>Three.js / WebGL initialization failed</small>
    `;
    this.container.appendChild(errorDiv);
  }
  
  createScene() {
    this.scene = new THREE.Scene();
    // Light theme: Butler warm light (cream background)
    this.scene.background = new THREE.Color(0xfaf8f4);
    this.scene.fog = new THREE.FogExp2(0xfaf8f4, 0.015);
  }
  
  createCamera() {
    const aspect = this.width / this.height;
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 200);
    this.camera.position.set(18, 12, 18);
    this.camera.lookAt(0, 6, 0);
  }
  
  createControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.enablePan = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 50;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minPolarAngle = 0.15;
    this.controls.target.set(0, 6, 0);
    this.controls.autoRotate = !this.reduceMotion;
    this.controls.autoRotateSpeed = 0.3;
  }
  
  createLighting() {
    // Sun (directional) with cascaded shadows - warm daylight
    const sun = new THREE.DirectionalLight(0xfff8e7, 3.0);
    sun.position.set(30, 40, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 80;
    sun.shadow.camera.left = -25;
    sun.shadow.camera.right = 25;
    sun.shadow.camera.top = 25;
    sun.shadow.camera.bottom = -25;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.sun = sun;
    
    // Ambient fill - warm light
    const ambient = new THREE.AmbientLight(0xf5f0e8, 1.2);
    this.scene.add(ambient);
    
    // Hemisphere light for sky/ground - sky blue / warm ground
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0xf0ebe0, 0.8);
    this.scene.add(hemi);
    
    // Interior point lights per floor (added during building creation)
  }
  
  createBuilding() {
    const buildingGroup = new THREE.Group();
    buildingGroup.name = 'AcharyLabTower';
    
    // Foundation
    this.createFoundation(buildingGroup);
    
    // Core with utility risers
    this.createCore(buildingGroup);
    
    // Floors
    const floorKeys = Object.keys(FLOOR_DATA);
    floorKeys.forEach((floorKey, index) => {
      const y = this.baseY + index * (this.floorHeight + this.floorSpacing) + this.floorHeight / 2;
      const floor = this.createFloor(floorKey, FLOOR_DATA[floorKey], index, y);
      floor.position.y = y;
      this.floors[floorKey] = floor;
      buildingGroup.add(floor);
    });
    
    // Rooftop plant room (external)
    const roofY = this.baseY + 3 * (this.floorHeight + this.floorSpacing) + this.floorHeight / 2 + 2;
    const roof = this.createRoof(roofY);
    roof.position.y = roofY;
    this.floors.external = roof;
    buildingGroup.add(roof);
    
    // Exterior signage
    this.createSignage(buildingGroup);
    
    this.scene.add(buildingGroup);
    this.buildingGroup = buildingGroup;
  }
  
  createFoundation(group) {
    const geo = new THREE.BoxGeometry(14, 1.5, 11);
    const mat = new THREE.MeshStandardMaterial({ 
      color: 0xe8e6df, 
      roughness: 0.85, 
      metalness: 0.05 
    });
    const foundation = new THREE.Mesh(geo, mat);
    foundation.position.y = -0.75;
    foundation.receiveShadow = true;
    group.add(foundation);
    
    // Footings
    const footingGeo = new THREE.CylinderGeometry(0.6, 0.8, 1.5, 8);
    const footingMat = new THREE.MeshStandardMaterial({ color: 0xd0cec6, roughness: 0.8 });
    for (const x of [-6.5, 6.5]) {
      for (const z of [-5, 5]) {
        const footing = new THREE.Mesh(footingGeo, footingMat);
        footing.position.set(x, -1.5, z);
        group.add(footing);
      }
    }
  }
  
  createCore(group) {
    const coreGroup = new THREE.Group();
    coreGroup.name = 'Core';
    
    // Core structure - light concrete
    const coreGeo = new THREE.BoxGeometry(2.4, this.floorHeight * 3 + 2, 2.4);
    const coreMat = new THREE.MeshStandardMaterial({ 
      color: 0xd0cec6, 
      roughness: 0.7, 
      metalness: 0.1,
      transparent: true,
      opacity: 0.4
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = this.floorHeight * 1.5 + 1;
    coreGroup.add(core);
    
    // Utility risers
    UTILITY_RISERS.forEach(riser => {
      const riserGroup = this.createUtilityRiser(riser);
      riserGroup.position.set(riser.pos[0], this.floorHeight * 1.5 + 1, riser.pos[1]);
      coreGroup.add(riserGroup);
      this.risers[riser.name] = riserGroup;
    });
    
    // Core floors dividers - light separators
    for (let i = 1; i <= 3; i++) {
      const dividerGeo = new THREE.RingGeometry(1.2, 1.3, 32);
      const dividerMat = new THREE.MeshBasicMaterial({ 
        color: 0xb8b6ae, 
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.4
      });
      const divider = new THREE.Mesh(dividerGeo, dividerMat);
      divider.rotation.x = -Math.PI / 2;
      divider.position.y = i * this.floorHeight + this.floorSpacing * i;
      coreGroup.add(divider);
    }
    
    group.add(coreGroup);
  }
  
  createUtilityRiser(riser) {
    const group = new THREE.Group();
    group.name = `Riser-${riser.name}`;
    
    // Main pipe - colored but not emissive for light theme
    const pipeGeo = new THREE.CylinderGeometry(0.15, 0.15, this.floorHeight * 3 + 2, 16);
    const pipeMat = new THREE.MeshStandardMaterial({ 
      color: riser.color,
      roughness: 0.4,
      metalness: 0.3,
    });
    const pipe = new THREE.Mesh(pipeGeo, pipeMat);
    pipe.castShadow = true;
    pipe.receiveShadow = true;
    group.add(pipe);
    pipe.userData = { riserName: riser.name, baseEmissive: 0, baseColor: riser.color };
    
    // Flow indicator rings
    for (let i = 0; i < 12; i++) {
      const ringGeo = new THREE.TorusGeometry(0.18, 0.02, 8, 16);
      const ringMat = new THREE.MeshBasicMaterial({ 
        color: riser.color,
        transparent: true,
        opacity: 0.5
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -1.5 + i * 0.5;
      group.add(ring);
      ring.userData = { riserName: riser.name, ringIndex: i, baseY: ring.position.y };
    }
    
    // Label - dark ink for light theme
    const labelDiv = document.createElement('div');
    labelDiv.className = 'riser-label';
    labelDiv.textContent = riser.label;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none; 
      color: #1a1a14;
      font: 500 11px "JetBrains Mono", monospace;
      text-transform: uppercase; letter-spacing: 0.08em;
    `;
    group.userData.label = labelDiv;
    
    return group;
  }
  
  createFloor(floorKey, data, index, y) {
    const group = new THREE.Group();
    group.name = `Floor-${floorKey}`;
    group.userData = { floorKey, floorData: data };
    
    // Floor slab - light warm gray
    const slabGeo = new THREE.BoxGeometry(13, 0.4, 10);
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
    
    // Ceiling - cream
    const ceilGeo = new THREE.BoxGeometry(13, 0.2, 10);
    const ceilMat = new THREE.MeshStandardMaterial({ 
      color: 0xfaf8f4, 
      roughness: 0.9 
    });
    const ceil = new THREE.Mesh(ceilGeo, ceilMat);
    ceil.position.y = this.floorHeight / 2 - 0.1;
    group.add(ceil);
    
    // Curtain wall (perimeter)
    this.createCurtainWall(group, floorKey);
    
    // Interior services
    data.services.forEach(svc => {
      const svcMesh = this.createServiceRoom(svc);
      svcMesh.position.set(svc.position[0], 1.5, svc.position[1]);
      group.add(svcMesh);
    });
    
    // Floor label - dark ink
    const labelDiv = document.createElement('div');
    labelDiv.className = 'floor-label';
    labelDiv.innerHTML = `<strong>${data.label}</strong><br><small>${data.subtitle}</small>`;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 12px "JetBrains Mono", monospace;
      text-align: right;
    `;
    group.userData.label = labelDiv;
    
    return group;
  }
  
  createCurtainWall(group, floorKey) {
    const data = FLOOR_DATA[floorKey];
    const color = new THREE.Color(data.color);
    
    // Mullion material - light warm aluminum
    const mullionMat = new THREE.MeshStandardMaterial({
      color: 0xc8c6bf,
      roughness: 0.3,
      metalness: 0.5
    });
    
    // Glass material - light tinted for light theme
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: color.clone().multiplyScalar(0.15),
      transmission: 0.92,
      thickness: 0.012,
      ior: 1.5,
      roughness: 0,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      side: THREE.DoubleSide
    });
    
    const bayWidth = 1.8;
    const bayCount = 7;
    const startX = -6.5;
    const startZ = -5;
    
    for (let bx = 0; bx < bayCount; bx++) {
      for (let bz = 0; bz < 2; bz++) { // front and back
        const x = startX + bx * bayWidth;
        const z = startZ + bz * 10;
        
        // Mullions (vertical)
        const mullionGeo = new THREE.BoxGeometry(0.08, this.floorHeight, 0.12);
        const mullion = new THREE.Mesh(mullionGeo, mullionMat);
        mullion.position.set(x, this.floorHeight / 2, z);
        mullion.castShadow = true;
        group.add(mullion);
        
        // Glass panes
        const glassGeo = new THREE.BoxGeometry(1.6, this.floorHeight - 0.4, 0.02);
        const glass = new THREE.Mesh(glassGeo, glassMat);
        glass.position.set(x, this.floorHeight / 2, z + (bz === 0 ? 0.06 : -0.06));
        glass.castShadow = true;
        group.add(glass);
      }
    }
    
    // Corner mullions
    for (const corner of [
      [-6.5, -5], [6.5, -5], [-6.5, 5], [6.5, 5]
    ]) {
      const cornerGeo = new THREE.BoxGeometry(0.12, this.floorHeight, 0.12);
      const cornerMesh = new THREE.Mesh(cornerGeo, mullionMat);
      cornerMesh.position.set(corner[0], this.floorHeight / 2, corner[1]);
      cornerMesh.castShadow = true;
      group.add(cornerMesh);
    }
  }
  
  createServiceRoom(svc) {
    const group = new THREE.Group();
    group.name = `Service-${svc.name}`;
    
    // Rack - colored but no emissive for light theme
    const rackGeo = new THREE.BoxGeometry(1.2, 3, 0.8);
    const rackMat = new THREE.MeshStandardMaterial({ 
      color: svc.color, 
      roughness: 0.35, 
      metalness: 0.4,
    });
    const rack = new THREE.Mesh(rackGeo, rackMat);
    rack.castShadow = true;
    group.add(rack);
    
    // Blinkenlights - softer for light theme
    const lightsGeo = new THREE.PlaneGeometry(1.1, 2.8);
    const lightsMat = new THREE.MeshBasicMaterial({
      color: svc.color,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide
    });
    for (let i = 0; i < 6; i++) {
      const light = new THREE.Mesh(lightsGeo, lightsMat.clone());
      light.position.set(0.61, -1.2 + i * 0.5, 0);
      light.rotation.y = Math.PI / 2;
      group.add(light);
      light.userData = { blinkIndex: i, baseColor: svc.color };
    }
    
    // Status LED - green for light theme
    const ledGeo = new THREE.SphereGeometry(0.08, 8, 8);
    const ledMat = new THREE.MeshBasicMaterial({ 
      color: 0x30a46c,
      transparent: true,
      opacity: 1
    });
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0.61, 1.4, 0);
    group.add(led);
    led.userData = { isLED: true };
    
    // Service label - dark ink
    const labelDiv = document.createElement('div');
    labelDiv.className = 'service-label';
    labelDiv.textContent = svc.name;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14; font: 500 10px "JetBrains Mono", monospace;
      white-space: nowrap;
    `;
    group.userData.label = labelDiv;
    
    return group;
  }
  
  createRoof(y) {
    const group = new THREE.Group();
    group.name = 'Roof-PlantRoom';
    
    // Roof slab - light stone
    const slabGeo = new THREE.BoxGeometry(13, 0.5, 10);
    const slabMat = new THREE.MeshStandardMaterial({ 
      color: 0xe8e6df, 
      roughness: 0.8 
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.y = -0.25;
    group.add(slab);
    
    // Mechanical penthouse - light concrete
    const pentGeo = new THREE.BoxGeometry(8, 3, 6);
    const pentMat = new THREE.MeshStandardMaterial({ 
      color: 0xd0cec6, 
      roughness: 0.6 
    });
    const penthouse = new THREE.Mesh(pentGeo, pentMat);
    penthouse.position.y = 1.5;
    group.add(penthouse);
    
    // Louvers - warm gray
    const louverGeo = new THREE.BoxGeometry(0.3, 2.5, 5.5);
    const louverMat = new THREE.MeshStandardMaterial({ color: 0xb8b6ae });
    for (let i = 0; i < 8; i++) {
      const louver = new THREE.Mesh(louverGeo, louverMat);
      louver.position.set(-3.5 + i * 0.9, 2.5, 0);
      group.add(louver);
    }
    
    // Rooftop equipment (GitHub, Notion)
    FLOOR_DATA.external.services.forEach((svc, i) => {
      const equip = this.createRooftopEquipment(svc);
      equip.position.set(i === 0 ? -2 : 2, 3.5, 0);
      group.add(equip);
    });
    
    return group;
  }
  
  createRooftopEquipment(svc) {
    const group = new THREE.Group();
    
    if (svc.name === 'GitHub') {
      // Satellite dish array - dark for contrast on light theme
      const dishGeo = new THREE.ConeGeometry(0.6, 1.2, 16);
      const dishMat = new THREE.MeshStandardMaterial({ 
        color: 0x1a1a14, 
        roughness: 0.3, 
        metalness: 0.7 
      });
      for (let i = 0; i < 3; i++) {
        const dish = new THREE.Mesh(dishGeo, dishMat);
        dish.position.set((i - 1) * 1.2, 0.5, 0);
        dish.rotation.x = -Math.PI / 6;
        group.add(dish);
      }
      // Mast
      const mastGeo = new THREE.CylinderGeometry(0.08, 0.08, 2, 8);
      const mastMat = new THREE.MeshStandardMaterial({ color: 0x5a534d });
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.y = -1;
      group.add(mast);
    } else {
      // Notion - radar dome - white with subtle tint
      const domeGeo = new THREE.SphereGeometry(0.7, 16, 16);
      const domeMat = new THREE.MeshStandardMaterial({ 
        color: 0xffffff, 
        roughness: 0.2, 
        metalness: 0.1,
        transparent: true,
        opacity: 0.25
      });
      const dome = new THREE.Mesh(domeGeo, domeMat);
      group.add(dome);
      // Rings - subtle
      for (let r = 0; r < 3; r++) {
        const ringGeo = new THREE.TorusGeometry(0.8 + r * 0.3, 0.03, 8, 16);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0x5a534d, opacity: 0.15 });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.5 + r * 0.3;
        group.add(ring);
      }
    }
    
    const labelDiv = document.createElement('div');
    labelDiv.className = 'roof-label';
    labelDiv.textContent = svc.name;
    labelDiv.style.cssText = `
      position: absolute; pointer-events: none;
      color: #1a1a14;
      font: 500 11px "JetBrains Mono", monospace;
      text-align: center;
    `;
    group.userData.label = labelDiv;
    
    return group;
  }
  
  createSignage(group) {
    const floors = ['oradb', 'oradev', 'cloudflare'];
    floors.forEach((floorKey, i) => {
      const data = FLOOR_DATA[floorKey];
      const y = this.baseY + i * (this.floorHeight + this.floorSpacing) + this.floorHeight / 2;
      
      const signGeo = new THREE.BoxGeometry(1.2, 2.5, 0.15);
      const signMat = new THREE.MeshStandardMaterial({ 
        color: data.color, 
        roughness: 0.3,
        metalness: 0.2
      });
      const sign = new THREE.Mesh(signGeo, signMat);
      sign.position.set(7, y, 0);
      sign.castShadow = true;
      group.add(sign);
      
      // Label as DOM overlay - dark ink
      const labelDiv = document.createElement('div');
      labelDiv.className = 'signage-label';
      labelDiv.textContent = data.label;
      labelDiv.style.cssText = `
        position: absolute; pointer-events: none;
        color: #1a1a14;
        font: 500 11px "JetBrains Mono", monospace;
        writing-mode: vertical-rl; text-orientation: mixed;
      `;
      sign.userData.label = labelDiv;
    });
  }
  
  createPostProcessing() {
    this.composer = new EffectComposer(this.renderer);
    
    // Render pass
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);
    
    // SSAO - subtle for light theme
    this.ssaopass = new SSAOPass(this.scene, this.camera, this.width, this.height);
    this.ssaopass.kernelRadius = 6;
    this.ssaopass.minDistance = 0.001;
    this.ssaopass.maxDistance = 0.08;
    this.ssaopass.output = SSAOPass.OUTPUT.Default;
    this.composer.addPass(this.ssaopass);
    
    // Bloom - very subtle for light theme (no emissive materials)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.2,  // strength (reduced)
      0.3,  // radius
      0.9   // threshold (higher)
    );
    this.composer.addPass(this.bloomPass);
    
    // Output pass (tone mapping)
    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }
  
  setupEventListeners() {
    // Raycasting for floor/service selection
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    
    this.renderer.domElement.addEventListener('mousemove', (e) => this.onMouseMove(e));
    this.renderer.domElement.addEventListener('click', (e) => this.onClick(e));
    this.renderer.domElement.addEventListener('pointerleave', () => this.onPointerLeave());
    
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    
    // Floor buttons (will be created by parent)
  }
  
  onMouseMove(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
    // Check floor intersection
    const floorMeshes = [];
    Object.values(this.floors).forEach(floor => {
      floor.traverse(child => {
        if (child.isMesh && child.userData.floorKey) {
          floorMeshes.push(child);
        }
      });
    });
    
    const intersects = this.raycaster.intersectObjects(floorMeshes, false);
    
    if (intersects.length > 0) {
      const floorKey = intersects[0].object.userData.floorKey;
      if (floorKey && floorKey !== this.hoveredFloor) {
        this.hoveredFloor = floorKey;
        this.highlightFloor(floorKey, true);
      }
    } else if (this.hoveredFloor) {
      this.highlightFloor(this.hoveredFloor, false);
      this.hoveredFloor = null;
    }
  }
  
  onClick(event) {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
    const floorMeshes = [];
    Object.values(this.floors).forEach(floor => {
      floor.traverse(child => {
        if (child.isMesh && child.userData.floorKey) {
          floorMeshes.push(child);
        }
      });
    });
    
    const intersects = this.raycaster.intersectObjects(floorMeshes, false);
    
    if (intersects.length > 0) {
      const floorKey = intersects[0].object.userData.floorKey;
      if (floorKey) {
        this.selectFloor(floorKey);
      }
    }
  }
  
  onPointerLeave() {
    if (this.hoveredFloor) {
      this.highlightFloor(this.hoveredFloor, false);
      this.hoveredFloor = null;
    }
  }
  
  onKeyDown(event) {
    if (event.key === 'Escape') {
      this.selectFloor(null);
    }
    if (event.key >= '1' && event.key <= '4') {
      const keys = ['oradb', 'oradev', 'cloudflare', 'external'];
      this.selectFloor(keys[parseInt(event.key) - 1]);
    }
    if (event.key === '0') {
      this.triggerOutageSimulation();
    }
  }
  
  highlightFloor(floorKey, highlight) {
    const floor = this.floors[floorKey];
    if (!floor) return;
    
    floor.traverse(child => {
      if (child.isMesh) {
        if (highlight) {
          child.material.emissive = child.material.emissive || new THREE.Color(0x1a1a14);
          child.material.emissiveIntensity = 0.25;
        } else {
          child.material.emissiveIntensity = 0;
        }
      }
    });
    
    // Update label
    if (floor.userData.label) {
      floor.userData.label.style.opacity = highlight ? '1' : '0.7';
      floor.userData.label.style.transform = highlight ? 'scale(1.02)' : 'scale(1)';
    }
  }
  
  selectFloor(floorKey) {
    this.activeFloor = this.activeFloor === floorKey ? null : floorKey;
    
    Object.keys(this.floors).forEach(key => {
      const floor = this.floors[key];
      const isActive = key === this.activeFloor;
      
      floor.traverse(child => {
        if (child.isMesh) {
          child.material.opacity = isActive ? 1 : 0.15;
          child.material.transparent = !isActive;
          if (!isActive) {
            child.material.depthWrite = false;
          } else {
            child.material.depthWrite = true;
          }
        }
      });
      
      if (floor.userData.label) {
        floor.userData.label.style.opacity = isActive ? '1' : '0';
        floor.userData.label.style.fontWeight = isActive ? '700' : '400';
      }
    });
    
    this.onFloorSelect(this.activeFloor);
    this.updateReadout();
  }
  
  triggerOutageSimulation() {
    // Cascading failure animation - red tint for light theme
    const floors = ['oradb', 'oradev', 'cloudflare'];
    let i = 0;
    
    const cascade = () => {
      if (i >= floors.length) return;
      
      const floor = this.floors[floors[i]];
      if (floor) {
        floor.traverse(child => {
          if (child.isMesh) {
            child.material.emissive = child.material.emissive || new THREE.Color(0x000000);
            child.material.emissive.setHex(0xe5484d);
            child.material.emissiveIntensity = 1.0;
          }
        });
        
        // Dim other floors
        floors.slice(0, i).forEach(fk => {
          const f = this.floors[fk];
          if (f) f.traverse(c => { if (c.isMesh) c.material.opacity = 0.3; });
        });
      }
      
      i++;
      setTimeout(cascade, 1500);
    };
    
    cascade();
    
    // Reset after
    setTimeout(() => {
      Object.values(this.floors).forEach(floor => {
        floor.traverse(child => {
          if (child.isMesh) {
            child.material.opacity = 1;
            child.material.transparent = false;
            child.material.depthWrite = true;
            if (child.material.emissive) {
              child.material.emissiveIntensity = child.userData.baseEmissive || 0;
            }
          }
        });
      });
      this.activeFloor = null;
      this.updateReadout();
    }, 6000);
  }
  
  updateReadout() {
    // Callback to parent for readout update
    if (this.onReadoutUpdate) {
      let text = '';
      if (this.activeFloor) {
        const data = FLOOR_DATA[this.activeFloor];
        text = `🔍 ${data.label} — ${data.subtitle}`;
      } else {
        text = 'ACHARYLAB TOWER — Click a floor to explore · 0 for outage sim';
      }
      this.onReadoutUpdate(text);
    }
  }
  
  animate() {
    this.animationId = requestAnimationFrame(() => this.animate());
    
    const dt = this.clock.getDelta();
    const time = this.clock.getElapsedTime();
    
    // Animate utility risers
    Object.values(this.risers).forEach(riserGroup => {
      const riserName = riserGroup.userData.riserName;
      const riserData = UTILITY_RISERS.find(r => r.name === riserName);
      if (!riserData) return;
      
      // Pulse main pipe - animate color intensity for light theme
      const pipe = riserGroup.children[0];
      if (pipe && pipe.material.color) {
        const pulse = Math.sin(time * 3 + riserData.pos[0] * 2) * 0.5 + 0.5;
        const baseColor = new THREE.Color(riserData.color);
        const brightColor = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.3);
        pipe.material.color.lerp(brightColor, pulse * 0.3);
      }
      
      // Animate flow rings
      riserGroup.children.forEach((child, i) => {
        if (child.userData && child.userData.ringIndex !== undefined) {
          const ringIndex = child.userData.ringIndex;
          const baseY = child.userData.baseY;
          const wave = Math.sin(time * 4 + ringIndex * 0.5) * 0.5 + 0.5;
          child.position.y = baseY + Math.sin(time * 3 + i * 0.3) * 0.15;
          child.material.opacity = 0.3 + wave * 0.4;
        }
      });
    });
    
    // Blinkenlights
    Object.values(this.floors).forEach(floor => {
      floor.traverse(child => {
        if (child.userData && child.userData.blinkIndex !== undefined) {
          const blink = Math.sin(time * 2 + child.userData.blinkIndex) * 0.5 + 0.5;
          child.material.opacity = 0.3 + blink * 0.5;
        }
        if (child.userData && child.userData.isLED) {
          const pulse = Math.sin(time * 4) * 0.5 + 0.5;
          child.material.opacity = 0.5 + pulse * 0.5;
        }
      });
    });
    
    // Status LED pulse
    Object.values(this.floors).forEach(floor => {
      floor.traverse(child => {
        if (child.userData && child.userData.isLED) {
          const pulse = Math.sin(time * 3) * 0.5 + 0.5;
          child.scale.setScalar(0.9 + pulse * 0.2);
        }
      });
    });
    
    // Camera auto-rotate
    if (this.controls.autoRotate && !this.activeFloor) {
      this.controls.update();
    }
    
    // Update label positions (DOM overlays)
    this.updateLabelPositions();
    
    // Render
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
  
  updateLabelPositions() {
    const projector = new THREE.Vector3();
    
    Object.values(this.floors).forEach(floor => {
      if (floor.userData.label) {
        const center = new THREE.Vector3();
        floor.getWorldPosition(center);
        center.y += 2.5;
        projector.setFromMatrixPosition(floor.matrixWorld);
        projector.y += 2.5;
        
        const screen = this.worldToScreen(center);
        if (screen) {
          floor.userData.label.style.left = `${screen.x}px`;
          floor.userData.label.style.top = `${screen.y}px`;
          floor.userData.label.style.transform = 'translate(-50%, -100%)';
        }
      }
      
      // Service labels
      floor.traverse(child => {
        if (child.userData && child.userData.label && !child.userData.floorKey) {
          const center = new THREE.Vector3();
          child.getWorldPosition(center);
          const screen = this.worldToScreen(center);
          if (screen) {
            child.userData.label.style.left = `${screen.x}px`;
            child.userData.label.style.top = `${screen.y - 20}px`;
          }
        }
      });
    });
    
    // Riser labels
    Object.values(this.risers).forEach(riser => {
      if (riser.userData.label) {
        const center = new THREE.Vector3();
        riser.getWorldPosition(center);
        const screen = this.worldToScreen(center);
        if (screen) {
          riser.userData.label.style.left = `${screen.x}px`;
          riser.userData.label.style.top = `${screen.y}px`;
        }
      }
    });
    
    // Signage labels
    this.buildingGroup.traverse(child => {
      if (child.userData && child.userData.label && child.userData.label.className === 'signage-label') {
        const center = new THREE.Vector3();
        child.getWorldPosition(center);
        const screen = this.worldToScreen(center);
        if (screen) {
          child.userData.label.style.left = `${screen.x + 20}px`;
          child.userData.label.style.top = `${screen.y}px`;
        }
      }
    });
    
    // Roof labels
    if (this.floors.external) {
      this.floors.external.traverse(child => {
        if (child.userData && child.userData.label && child.userData.label.className === 'roof-label') {
          const center = new THREE.Vector3();
          child.getWorldPosition(center);
          const screen = this.worldToScreen(center);
          if (screen) {
            child.userData.label.style.left = `${screen.x}px`;
            child.userData.label.style.top = `${screen.y - 25}px`;
          }
        }
      });
    }
  }
  
  worldToScreen(worldPos) {
    const vec = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = (vec.x + 1) / 2 * rect.width;
    const y = (-vec.y + 1) / 2 * rect.height;
    
    // Check if behind camera
    const dir = new THREE.Vector3().subVectors(worldPos, this.camera.position).normalize();
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    if (dir.dot(camDir) < 0) return null;
    
    return { x: vec.x * rect.width + rect.left, y: -vec.y * rect.height + rect.top };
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
  
  dispose() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    
    this.renderer.dispose();
    this.scene.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach(m => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    
    if (this.composer) this.composer.dispose();
  }
  
  // Public API
  setFloor(floorKey) {
    this.selectFloor(floorKey);
  }
  
  getActiveFloor() {
    return this.activeFloor;
  }
  
  onFloorSelect(callback) {
    this.onFloorSelect = callback;
  }
  
  onReadoutUpdate(callback) {
    this.onReadoutUpdate = callback;
  }
}

export default ThreeTower;