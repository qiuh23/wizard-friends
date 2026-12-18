import { BREAKPOINTS, MEDIA_QUERIES } from './breakpoints.js';
import * as THREE from 'three';
import { cardImage, loadedCardImage } from './card-art.js';
import { TRUMP_COLORS, trumpStyle } from './trump-style.js';
import { cardFaceCanvas, loadCardFace, onCardFaceReady, preloadCardFaces } from './card-face.js';
import { lerp, playedCardRect, tableLayoutMode, tableLayoutProfile } from './table-layout.js';
import { winner } from './game.js';
import { frameScheduler } from './frame-scheduler.js';
import { readLowGraphics, saveLowGraphics, SlowFrameAdviser } from './graphics-quality.js';
import { WizardTableAssets } from './rendering/wizard-assets.mjs';
import { SpecialFigurines, SPECIAL_FIGURINE_SCALE } from './rendering/special-figurines.mjs';
import { layoutMobileProps } from './rendering/mobile-table-props.mjs';
import { frameTableCamera, projectedFeltBounds, projectedAstrolabeBounds, TABLE_DEPTH_SCALE } from './rendering/table-framing.mjs';
import { layoutHomeTableProps } from './rendering/home-table-props.mjs';
import { isPhoneRenderTarget, updateDrawingBuffer, configureCardSampling } from './rendering/render-quality.mjs';
import { createWizardEnvironment, setMaterialEnvironment } from './rendering/wizard-environment.mjs';
import { createSoftDiscTexture, createTableRipples, createTableSparkles } from './rendering/wizard-effects.mjs';
import { CARD_FACE_Y, createCardGeometry, createCardEdgeMaterial, createCardFaceMaterial, createSpecialCardSheen, createCardRimMaterial } from './rendering/card-geometry.mjs';
import { createTableArchitecture } from './rendering/table-architecture.mjs';
import { createTableTelemetry } from './rendering/table-telemetry.mjs';
import { createStudyBackdrop } from './rendering/wizard-backdrop.mjs';

const motionMedia = matchMedia('(prefers-reduced-motion: reduce)');
const wizardSpark = new THREE.Color('#7ae0ff'), jesterSpark = new THREE.Color('#e69cd6');
// Called after renderer.render. Never run a bake or texture upload in its RAF.
function idleSlice() {
  return new Promise(resolve => {
    if (globalThis.requestIdleCallback) globalThis.requestIdleCallback(resolve, { timeout: 180 });
    else setTimeout(resolve, 16);
  });
}

function roundDecorations(table, options) {
  const state = table.mode === 'game' ? table.state : null;
  const suit = state && Object.hasOwn(TRUMP_COLORS, state.trump) ? state.trump : null;
  const players = state?.players;
  const counts = table.trickCounts ??= [];
  counts.length = players?.length ?? 0;
  if (counts.length) {
    let self = 0;
    while (self < counts.length && players[self].id !== table.viewer) self++;
    if (self === counts.length) self = 0;
    for (let seat = 0; seat < counts.length; seat++) counts[seat] = players[(self + seat) % counts.length].won ?? 0;
  }
  options.trumpSuit = suit;
  options.trumpColor = suit && suit !== 'none' ? TRUMP_COLORS[suit] : null;
  options.round = state?.round ?? 0;
  options.completedTricks = state?.completedTricks ?? 0;
  options.trickCounts = counts;
}

function activeEffects(table) {
  return table.figurines?.hasActiveAuras || table.sparkles?.hasActive || table.ripples?.hasActiveRipples;
}
function frameGameTable(camera, width, height) {
  const { landscape } = tableLayoutProfile(width, height);
  frameTableCamera(camera, width, height, { compact: landscape === 1 });
  if (landscape > 0 && landscape < 1) {
    const compact = new THREE.PerspectiveCamera();
    frameTableCamera(compact, width, height, { compact: true });
    camera.fov = lerp(camera.fov, compact.fov, landscape);
    camera.position.lerp(compact.position, landscape);
    camera.quaternion.slerp(compact.quaternion, landscape);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}
export const TABLE_CARD_Y = .382;
export const TABLE_VIEW_ANGLE = 58;
const heroCameraHeight = 7.3, heroCameraDepth = 10.2;
const heroCameraRadius = Math.hypot(heroCameraHeight, heroCameraDepth);
const heroCameraElevation = Math.atan2(heroCameraHeight, heroCameraDepth);

function setCardEnvironment(table, texture) {
  if (table.cardEnvironment === texture) return;
  table.cardEnvironment = texture;
  if (table.trumpEdge) setMaterialEnvironment(table.trumpEdge.material, texture);
  if (table.trumpFace) setMaterialEnvironment(table.trumpFace.material, texture);
  for (const { userData } of table.cards.values()) {
    setMaterialEnvironment(userData.edge.material, texture);
    setMaterialEnvironment(userData.face.material, texture);
  }
}

export class TableScene {
  constructor({ onInvalidate, onQualitySuggestion } = {}) {
    this.onInvalidate = onInvalidate;
    this.low = readLowGraphics();
    this.phoneQuality = isPhoneRenderTarget({coarse:matchMedia('(pointer: coarse)').matches,
      width:globalThis.screen?.width,height:globalThis.screen?.height});
    this.qualityAdviser = new SlowFrameAdviser();
    this.qualityAdviser.reset(performance.now(), 5000);
    this.onQualitySuggestion = onQualitySuggestion;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#101a1e', .033);
    this.camera = new THREE.PerspectiveCamera(43, 1, .1, 80);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.4;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.textures = new Map(); this.cards = new Map(); this.flames = []; this.candles = [];
    this.layoutSnapshot = null;
    this.refreshRenderCapabilities();
    this.mode = 'hero'; this.key = ''; this.frame = 0; this.homeOverlayOpen = this.gameOverlayOpen = false;
    this.proceduralTextures = {};
    this.figurines = new SpecialFigurines({ canRequest: () => !this.assets.suspended && !this.low,
      lod: this.low ? 'low' : 'high', sharedTextures: this.proceduralTextures, onReady: () => {
      this.syncFigurines();
      this.shadersPending = true;
      this.requestDraw();
    } });
    this.heroPointer = new THREE.Vector2();
    this.heroParallax = new THREE.Vector2();
    this.trumpMotion = !motionMedia.matches;
    this.drawFrame = frameScheduler.add(time => {
      if (this.lost || !this.host?.isConnected || document.hidden || this.gameOverlayOpen) return null;
      this.drawing = true;
      const ready = !this.lost && this.host?.isConnected && !this.host.classList.contains('ready');
      try {
        // Apply WebGL geometry only inside the frame that will draw it. Until
        // then the readable HTML fallback remains visible on the first paint.
        if (ready) {
          this.host.classList.add('ready'); document.body.classList.add('has-webgl');
          this.resizePending = true;
        }
        if (this.resizePending) this.resize();
        const delay = this.animate(time);
        this.startBackgroundWork();
        // Advisory failure must never interrupt the table or its demand-driven queue.
        try {
          const eligible = !this.low && this.mode === 'game' && !this.paused && !this.lost && !this.gameOverlayOpen
            && this.assets?.status === 'ready' && !document.hidden && document.hasFocus();
          if (this.qualityAdviser.sample(time, delay, eligible)) this.onQualitySuggestion?.(time);
        } catch { /* Optional advice only. */ }
        if (ready) this.onInvalidate?.();
        return delay;
      } finally { this.drawing = false; }
    }, { priority: 10 });
    this.observer = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      const key = box && `${box.width}:${box.height}`;
      if (key === this.observedSize) return;
      this.observedSize = key;
      this.requestResize();
    });
    const hemisphere = new THREE.HemisphereLight('#d8ded9', '#334139', 1.65);
    this.scene.add(hemisphere);
    const light = new THREE.DirectionalLight('#ffe6c2', 1.6);
    // Broad non-shadowing fill. Candle point lights supply the warm local pools.
    light.position.set(-4, 9, 4); light.castShadow = false;
    this.scene.add(light);
    const rim = new THREE.DirectionalLight('#c5d7df', .65); rim.position.set(5, 4, -6); this.scene.add(rim);
    this.legacyLights = [hemisphere, light, rim];
    this.buildTable();
    this.buildTrump();
    this.environment = createWizardEnvironment({ THREE, scene: this.scene, renderer: this.renderer });
    this.environment.setLow(this.low);
    this.ripples = createTableRipples({ THREE, scene: this.scene });
    this.sparkles = createTableSparkles({ THREE, scene: this.scene });
    this.assets = new WizardTableAssets(this, {
      sharedTextures: this.proceduralTextures, yieldCore: true, yieldStep: idleSlice,
    });
    this.assets.suspend();
    this.environmentPending = this.shadersPending = true;
    this.onInteraction = () => {
      if (this.host && !this.paused && !this.gameOverlayOpen) this.requestDraw();
    };
    document.addEventListener('pointerover', this.onInteraction);
    document.addEventListener('click', this.onInteraction);
    // A DPR/zoom/monitor change can leave the CSS content rectangle unchanged.
    this.onViewportResize = () => this.requestResize();
    globalThis.addEventListener('resize', this.onViewportResize);
    this.onFocusChange = () => {
      this.qualityAdviser.reset(performance.now(), 2000);
      if (document.hidden) {
        this.assets.suspend();
        this.facesPending = true;
        this.frame = 0;
      }
    };
    this.onHeroPointerMove = event => {
      if (event.pointerType === 'touch' || !this.canParallax()) return;
      const clamp = value => THREE.MathUtils.clamp(value, -1, 1);
      this.heroPointer.set(clamp(2 * event.clientX / globalThis.innerWidth - 1),
        clamp(1 - 2 * event.clientY / globalThis.innerHeight));
      this.requestDraw();
    };
    this.onHeroPointerExit = () => {
      this.heroPointer.set(0, 0);
      if (this.heroParallaxApplied) this.requestDraw();
    };
    globalThis.addEventListener('pointermove', this.onHeroPointerMove, { passive: true });
    globalThis.addEventListener('blur', this.onHeroPointerExit);
    document.addEventListener('mouseleave', this.onHeroPointerExit);
    globalThis.addEventListener('blur', this.onFocusChange);
    globalThis.addEventListener('focus', this.onFocusChange);
    document.addEventListener('visibilitychange', this.onFocusChange);
    this.onContextLost = e => {
      e.preventDefault(); this.lost = true; this.host?.classList.remove('ready');
      document.body.classList.remove('has-webgl');
      this.drawFrame.cancel();
      this.assets.suspend();
      this.onInvalidate?.();
    };
    this.onContextRestored = () => {
      this.refreshRenderCapabilities();
      // Render-target pixels were lost. Bake again on the new context, after its first frame.
      this.environment.dispose();
      this.environment = createWizardEnvironment({ THREE, scene: this.scene, renderer: this.renderer });
      this.environment.setLow(this.low);
      this.renderedScene = false;
      this.lost = false;
      this.environmentPending = this.shadersPending = this.facesPending = true;
      for (const texture of this.textures.values()) delete texture.userData.warmedVersion;
      this.requestResize();
      this.onInvalidate?.();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
    this.onMotionChange = () => {
      this.trumpMotion = !motionMedia.matches;
      if (motionMedia.matches) {
        this.resetHeroParallax();
        this.figurines.update({ reducedMotion: true });
        this.sparkles.update({ reducedMotion: true });
      }
      this.cardsDirty = true;
      this.requestDraw();
    };
    motionMedia.addEventListener?.('change', this.onMotionChange);
  }
  canWarm() {
    return this.renderedScene && this.host?.isConnected && !this.disposed && !this.lost &&
      !this.paused && !this.gameOverlayOpen && !document.hidden;
  }
  startBackgroundWork() {
    if (!this.canWarm()) return;
    if (this.assets.suspended && !this.resuming) {
      this.resuming = true;
      this.assetLoad = idleSlice().then(() => {
        this.resuming = false;
        if (!this.canWarm()) return false;
        const pending = this.assets.resume();
        if (!this.low) this.figurineLoad = this.figurines.load();
        return this.loadAssets(pending);
      });
    }
    if (this.facesPending && !this.warmingFaces) void this.prewarmCardFaces();
    if (!this.low && this.environmentPending && !this.baking) {
      this.baking = true;
      void idleSlice().then(() => {
        this.baking = false;
        if (!this.canWarm() || this.low) return;
        this.environmentPending = false;
        try {
          this.environment.ensure();
        } catch (error) {
          console.warn('Wizard environment unavailable, keeping the tabletop lights.', error);
        }
        this.shadersPending = true;
        this.requestDraw();
      });
    }
    if (this.shadersPending && !this.compiling && (this.low || !this.environmentPending)) {
      this.compiling = true;
      void idleSlice().then(async () => {
        if (!this.canWarm()) return;
        this.shadersPending = false;
        await this.warmShaders();
      }).finally(() => {
        this.compiling = false;
        if (this.shadersPending && this.canWarm()) this.requestDraw();
      });
    }
  }
  async prewarmCardFaces() {
    this.warmingFaces = true;
    try {
      await idleSlice();
      if (!this.canWarm()) return;
      // This is the fixed artwork catalog. Only the current public view and
      // the viewer's own exposed hand are eligible for actual GPU uploads.
      void preloadCardFaces(() => this.canWarm());
      while (this.facesPending && this.canWarm()) {
        this.facesPending = false;
        const state = this.state;
        if (!state) return;
        const cards = state.trick.map(entry => entry.card);
        if (state.reveal) cards.push(state.reveal);
        if (this.viewer && !state.foresightActive) {
          const self = state.players.find(player => player.id === this.viewer);
          if (self?.hand) cards.push(...self.hand);
        }
        for (const card of cards) {
          if (this.facesPending || !this.canWarm()) break;
          const cached = this.textures.get(cardImage(card));
          if (cached && cached.userData.warmedVersion === cached.version) continue;
          const texture = this.face(card);
          if (texture.userData.faceReady) {
            this.renderer.initTexture(texture);
            texture.userData.warmedVersion = texture.version;
          }
          await idleSlice();
        }
      }
    } catch { /* A visible card can still upload on first use. */ }
    finally { this.warmingFaces = false; }
  }
  async loadAssets(pending = this.assets.load()) {
    const installed = await pending;
    if (installed) {
      this.shadersPending = true;
      this.requestDraw();
    }
    return installed;
  }
  async warmShaders() {
    const compile = this.renderer.compileAsync ?? this.renderer.compile;
    if (this.disposed || this.lost || !compile) return;
    try {
      const proxy = new THREE.Group();
      const addMesh = mesh => {
        const copy = new THREE.Mesh(mesh.geometry, mesh.material);
        copy.receiveShadow = mesh.receiveShadow;
        proxy.add(copy);
      };
      if (this.cardGeometry) {
        this.warmCardRim ??= new THREE.Mesh(this.cardGeometry.rim, createCardRimMaterial(THREE));
        this.warmCardRim.receiveShadow = true;
        addMesh(this.warmCardRim);
        addMesh(this.trumpEdge);
        // The played-card edge does not receive shadows, unlike the hero edge.
        this.warmEdge ??= createCardEdgeMaterial(THREE);
        this.warmFace ??= createCardFaceMaterial(THREE, this.cardGeometry, this.cardGeometry.paper, this.scene.environment);
        this.warmEdge.transparent = this.warmFace.transparent = true;
        setMaterialEnvironment(this.warmEdge, this.scene.environment);
        setMaterialEnvironment(this.warmFace, this.scene.environment);
        proxy.add(new THREE.Mesh(this.trumpEdge.geometry, this.warmEdge));
        proxy.add(new THREE.Mesh(this.cardGeometry.face, this.warmFace));
        this.warmSheens ??= ['wizard', 'jester', 'trump'].map(kind => createSpecialCardSheen(THREE, kind));
        for (const material of this.warmSheens) proxy.add(new THREE.Mesh(this.cardGeometry.face, material));
      }
      for (const mesh of this.ripples?.meshes ?? []) addMesh(mesh);
      if (this.sparkles && !this.low) {
        const { geometry, material } = this.sparkles.points;
        proxy.add(new THREE.Points(geometry, material));
      }
      if (this.figurines) {
        this.figurines.setEnvironment(this.scene.environment);
        this.warmAura ??= this.figurines.createAura('wizard');
        if (this.warmAura) addMesh(this.warmAura);
        for (const [kind, source] of this.low ? [] : this.figurines.sources) {
          const { root } = this.figurines.prepareTemplate(kind, source);
          root.traverse(mesh => { if (mesh.isMesh) addMesh(mesh); });
        }
      }
      // Three's compile traverses even hidden meshes. Keep telemetry in the
      // actual scene to preserve instancing on chip wells and seat channels.
      await compile.call(this.renderer, this.scene, this.camera);
      if (this.disposed || this.lost) return;
      if (this.host === null || this.gameOverlayOpen || this.paused || document.hidden) {
        this.shadersPending = true;
        return;
      }
      await compile.call(this.renderer, proxy, this.camera, this.scene);
    } catch { /* The renderer can compile on demand, including after a context loss. */ }
  }
  refreshRenderCapabilities() {
    const context=this.renderer.getContext();
    this.maxDrawingBufferDimension=Math.min(this.renderer.capabilities.maxTextureSize,context.getParameter(context.MAX_RENDERBUFFER_SIZE));
    this.maximumAnisotropy=this.renderer.capabilities.getMaxAnisotropy();
    for(const texture of this.textures.values())configureCardSampling(texture,
      {low:this.low,phone:this.phoneQuality,maxAnisotropy:this.maximumAnisotropy});
  }
  material(color, options = {}) { return new THREE.MeshStandardMaterial({ color, roughness: .7, ...options }); }
  mesh(geometry, material, x, y, z, parent = this.scene) {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x,y,z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  buildTable() {
    this.architecture = createTableArchitecture(this.scene);
    const { brass, surfaces } = this.architecture;
    this.tableSurface = surfaces;
    this.telemetry = createTableTelemetry(this.scene);
    this.surround = this.mesh(new THREE.PlaneGeometry(90,90),this.material('#0a1719',{roughness:.95}),0,-.42,0);
    this.surround.rotation.x = -Math.PI / 2;
    this.surround.visible = false;
    const lineMat = new THREE.MeshBasicMaterial({color:'#d4b76c', transparent:true, opacity:.35, depthWrite:false, toneMapped:false, side:THREE.DoubleSide});
    this.trumpRingMaterial = lineMat;
    this.tableInlay = new THREE.Group(); this.scene.add(this.tableInlay);
    for (const radius of [2.25,2.38,2.8]) {
      const ring = this.mesh(new THREE.RingGeometry(radius,radius+.03,96),lineMat,0,.354,0,this.tableInlay);
      ring.rotation.x=-Math.PI/2;
    }
    for(let i=0;i<12;i++){
      const angle=i*Math.PI/6;
      const rune=this.mesh(new THREE.OctahedronGeometry(.07),brass,Math.cos(angle)*2.58,.36,Math.sin(angle)*2.58,this.tableInlay);
      rune.scale.y=.1;
    }
    this.candle(-4.65,-1.7,1.15, brass);
    this.candle(4.60,-1.8,.85,brass);
    this.candle(-4.55,-2.35,.7,brass);
    this.candle(4.55,-2.5,1.35,brass);
    const book = this.book = new THREE.Group(); book.position.set(-5,.5225,1.55); book.rotation.y=.25; this.scene.add(book);
    this.mesh(new THREE.BoxGeometry(1.2,.18,1.7),this.material('#b3a080'),0,0,0,book);
    for (const y of [-.13,.13]) this.mesh(new THREE.BoxGeometry(1.3,.065,1.8),this.material('#402128'),0,y,0,book);
    this.mesh(new THREE.BoxGeometry(.15,.04,1.75),brass,.35,.18,0,book);
    this.orbStand = new THREE.Group(); this.orbStand.position.set(4.8,-.045,1.5); this.scene.add(this.orbStand);
    this.mesh(new THREE.CylinderGeometry(.48,.6,.15,32),brass,0,.48,0,this.orbStand);
    this.orb = this.mesh(new THREE.SphereGeometry(.43,28,20),this.material('#65aaac',{metalness:.4,roughness:.13,emissive:'#183b44',emissiveIntensity:1}),0,.96,0,this.orbStand);
    const orbLight = new THREE.PointLight('#9bc9c4',2,4); orbLight.position.set(0,1.3,0); this.orbStand.add(orbLight);
    this.legacyLights.push(orbLight);
    this.coins = new THREE.Group(); this.coins.position.set(3.85,-.0175,2.6); this.scene.add(this.coins);
    // One turned profile forms both rims and the relief rings, inside the
    // original .32 × .045 envelope used by the portrait layout.
    const coinFace = [[0,.018], [.103,.018], [.105,.021], [.110,.021], [.112,.018],
      [.138,.018], [.143,.0225], [.151,.0225], [.158,.020], [.16,.0155]];
    const coinProfile = [...coinFace.map(([x,y]) => [x,-y]), ...coinFace.slice().reverse()];
    const coinGeometry = new THREE.LatheGeometry(coinProfile.map(([x,y]) => new THREE.Vector2(x,y)), 20);
    this.coinMaterial = this.material('#d8b35a', { metalness: .85, roughness: .24, envMapIntensity: 1.45 });
    for(let i=0;i<7;i++){
      const coin=this.mesh(coinGeometry,this.coinMaterial,(i%3)*.28,.4+Math.floor(i/3)*.05,(i%2)*.2,this.coins);
      coin.rotation.z=(i%2)*.08;
    }
    // A physical deck with fine alternating layers, rather than a flat rectangle.
    this.deck = new THREE.Group(); this.deck.position.set(-3.7,0,1); this.scene.add(this.deck);
    const slab = new THREE.BoxGeometry(.85,.025,1.28);
    const paper = this.material('#e8deca'), binding = this.material('#183933');
    for (let i=0; i<8; i++) this.mesh(slab, i%2 ? paper : binding, 0,.3725+i*.028,0,this.deck);
    const back=this.mesh(new THREE.PlaneGeometry(.78,1.21),this.material('#254d49'),0,.58,0,this.deck);
    back.rotation.x=-Math.PI/2;
    this.deckLayers = [...this.deck.children];
    this.deckBounds = new THREE.Box3();
    this.deckCorner = new THREE.Vector3();
    this.tableProps = [this.book, this.orbStand, this.coins, this.deck, ...this.candles].map(group => {
      group.position.z *= TABLE_DEPTH_SCALE;
      return { group, position: group.position.clone(), scale: group.scale.clone() };
    });
    const positions = [], outerPositions = [];
    for (let i = 0; i < 80; i++) {
      const x = Math.sin(i * 43) * 7, z = Math.cos(i * 17) * 5;
      positions.push(x, .5 + (i % 19) / 5, z);
      if (Math.hypot(x, z) >= 3.5) outerPositions.push(x, .45 + (i % 19) / 38, z);
    }
    const dustMap = createSoftDiscTexture(THREE, 32);
    const dust = (points, opacity) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const cloud = new THREE.Points(geometry, new THREE.PointsMaterial({
        map: dustMap, color: '#f2cf88', size: .075, opacity, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
      this.scene.add(cloud);
      return cloud;
    };
    this.dust = dust(positions, .55);
    this.outerDust = dust(outerPositions, .16);
    this.outerDust.visible = false;
    const contact = document.createElement('canvas'); contact.width = 128; contact.height = 192;
    const ctx = contact.getContext('2d');
    ctx.fillStyle = '#000'; ctx.shadowColor = '#000'; ctx.shadowBlur = 7;
    ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
    ctx.beginPath(); ctx.roundRect(9, 10, 110, 168, 5); ctx.fill();
    this.contactShadowTexture = new THREE.CanvasTexture(contact);
    this.backdrop = createStudyBackdrop({ THREE, scene: this.scene });
  }
  candle(x,z,height,brass) {
    const group = new THREE.Group(); group.position.set(x,0,z); this.scene.add(group); this.candles.push(group);
    this.mesh(new THREE.CylinderGeometry(.29,.39,.12,24),brass,0,.42,0,group);
    this.mesh(new THREE.CylinderGeometry(.09,.15,.5,18),brass,0,.7,0,group);
    this.mesh(new THREE.CylinderGeometry(.24,.15,.12,24),brass,0,.96,0,group);
    this.mesh(new THREE.CylinderGeometry(.13,.15,height,20),this.material('#d6bb87'),0,1+height/2,0,group);
    const flame=this.mesh(new THREE.SphereGeometry(.09,12,12),new THREE.MeshBasicMaterial({color:'#ffe7a5'}),0,1.1+height,0,group);
    flame.scale.set(.7,1.8,.7);
    const point=new THREE.PointLight('#ffb45b',14,7); point.position.copy(flame.position); group.add(point);
    this.legacyLights.push(point);
    this.flames.push({flame,point,offset:x});
    const glowCanvas=document.createElement('canvas'); glowCanvas.width=64; glowCanvas.height=64;
    const ctx=glowCanvas.getContext('2d'), gradient=ctx.createRadialGradient(32,32,0,32,32,32);
    gradient.addColorStop(0,'rgba(255,191,85,.6)');gradient.addColorStop(.2,'rgba(255,141,45,.16)');gradient.addColorStop(1,'rgba(255,140,30,0)');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
    const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(glowCanvas),blending:THREE.AdditiveBlending,depthWrite:false}));
    glow.position.copy(flame.position);glow.scale.set(1.5,1.5,1);group.add(glow);
  }
  face(card) {
    const key=cardImage(card);
    if(!this.textures.has(key)){
      const canvas = cardFaceCanvas(card);
      const texture = new THREE.CanvasTexture(canvas);
      texture.userData.faceReady = !!loadedCardImage(card);
      if (!texture.userData.faceReady) {
        const unsubscribe = onCardFaceReady(card, () => {
          texture.userData.faceReady = true; texture.needsUpdate = true;
          this.facesPending = true;
          this.requestDraw?.();
        });
        texture.addEventListener('dispose', unsubscribe);
      }
      texture.colorSpace=THREE.SRGBColorSpace;
      configureCardSampling(texture,{low:this.low,phone:this.phoneQuality,maxAnisotropy:this.maximumAnisotropy ?? this.renderer.capabilities.getMaxAnisotropy()});
      this.textures.set(key,texture);
    }
    const texture = this.textures.get(key);
    if (!texture.userData.faceReady) loadCardFace(card).catch(() => {});
    return texture;
  }
  buildTrump() {
    this.trump = new THREE.Group();
    this.trump.name = 'floating-trump';
    this.trumpCard = new THREE.Group();
    this.trump.add(this.trumpCard);
    const geometry = this.cardGeometry ??= createCardGeometry({ THREE });
    this.trumpEdge = this.mesh(geometry.body, createCardEdgeMaterial(THREE), 0, 0, 0, this.trumpCard);
    const faceMaterial = createCardFaceMaterial(THREE, geometry, null, this.scene.environment);
    this.trumpFace = this.mesh(geometry.face, faceMaterial, 0, 0, .0165, this.trumpCard);
    this.trumpBackFace = this.mesh(geometry.face, faceMaterial, 0, 0, -.0165, this.trumpCard);
    this.trumpBackFace.rotation.y = Math.PI;
    const foil = createSpecialCardSheen(THREE);
    this.trumpFoil = [1, -1].map(side => {
      const mesh = this.mesh(geometry.face, foil, 0, 0, side * .0173, this.trumpCard);
      mesh.rotation.y = side === 1 ? 0 : Math.PI;
      mesh.visible = mesh.castShadow = mesh.receiveShadow = false;
      return mesh;
    });
    this.scene.add(this.trump);
    const glow = this.heroRuneGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: createSoftDiscTexture(THREE, 64, [186, 224, 245, 1]), transparent: true,
        opacity: .09, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
    glow.name = 'HeroRuneGlow';
    glow.position.y = .3545;
    glow.visible = false;
    glow.userData.isContactShadow = true;
    this.scene.add(glow);
  }
  updateTrump(state) {
    const card = this.mode === 'hero' ? { kind: 'wizard', id: 'sample-wizard' } : state.options?.deckMode === 'mono' ? null : state.reveal;
    // In-game reveals share the DOM layer with 2D. Keep the existing hero mesh
    // on the home page, and never draw a second copy underneath a reveal.
    this.trump.visible = this.mode === 'hero' && Boolean(card);
    if (card) {
      const texture = this.face(card);
      if (this.trumpFace.material.map !== texture) {
        this.trumpFace.material.map = texture;
        this.trumpFace.material.needsUpdate = true;
      }
    }
  }
  updateDeck(state) {
    // Public deal size is enough. Each mono player draws from a separate pack.
    const mono = state?.options?.deckMode === 'mono';
    const dealt = state?.cardsPerRound ?? state?.round ?? 0;
    const used = mono ? dealt / 15 : (dealt * (state?.players?.length ?? 0) + Number(!!state?.reveal)) / 60;
    const ratio = THREE.MathUtils.clamp(1-used,0,1);
    if (this.deck.userData.remainingRatio === ratio) return;
    this.deck.userData.remainingRatio = ratio;
    const height = .35 + .65*ratio;
    for (let i=0; i<this.deckLayers.length; i++) {
      const layer = this.deckLayers[i];
      layer.scale.y = height;
      layer.position.y = .36 + (i===8 ? .213 : .0125+i*.028)*height;
    }
    this.assets?.groundCasket?.();
  }
  attach(host, state, { deferResize = false, serverClockOffset = 0 } = {}) {
    if (!host) {
      this.observer.disconnect();
      this.drawFrame.cancel();
      this.assets?.suspend?.();
      this.host?.classList.remove('ready');
      this.renderer.domElement.remove();
      this.host = this.state = this.canvasLayout = null;
      this.renderedScene = false;
      this.setLayoutSnapshot(null);
      this.telemetry?.sync(null);
      this.frame = 0;
      this.key = this.layoutKey = null;
      return;
    }
    if(host!==this.host){
      this.observer.disconnect();this.host=host;host.append(this.renderer.domElement);this.observer.observe(host);
    }
    const paused = !!state?.lifecycle?.paused;
    if (this.paused !== paused) this.frame = 0;
    this.paused = paused;
    if (paused) this.assets?.suspend?.();
    const previous = this.state;
    this.state = state;
    // The last trick can go straight from play to settlement.
    if (!['trickEnd', 'roundEnd', 'finished'].includes(state?.phase)) this.pendingTrickRipple = false;
    else if (!paused && !this.low && !motionMedia.matches && previous?.phase === 'play' &&
      previous.round === state.round && previous.completedTricks + 1 === state.completedTricks) {
      this.pendingTrickRipple = true;
    }
    if (state && this.heroParallax) this.resetHeroParallax();
    this.mode = !state ? 'hero' : ['lobby','rules'].includes(state.phase) ? 'lobby' : 'game';
    this.serverClockOffset = serverClockOffset;
    this.telemetry?.sync(this.mode === 'game' ? state : null, this.viewer, this.animationTime);
    if (this.tableInlay) this.tableInlay.visible = !this.telemetry?.root.visible;
    if (this.deckLayers) this.updateDeck(state);
    this.foresight = Boolean(state?.foresightActive);
    this.surround.visible = this.mode === 'game';
    this.trumpStyle = this.mode === 'game' ? trumpStyle(state) : null;
    this.trumpRingMaterial.color.set(this.trumpStyle?.color ?? '#ae8f51');
    this.facesPending = !!state;
    this.trumpRingMaterial.opacity = this.mode === 'game' ? .22 : .35;
    this.updateTrump(state);
    const sample=[{kind:'number',suit:'blue',rank:13,id:'sample-blue'},{kind:'number',suit:'red',rank:7,id:'sample-red'}];
    const cards = this.mode === 'hero' ? sample.map((card,player)=>({card,player})) : this.mode === 'game' ? state.trick : [];
    const newKey = this.mode === 'game' ? `${state.round}-${state.completedTricks}-${state.trump}-${cards.map(x=>x.card.id).join(',')}-${state.phase}` : this.mode;
    if(newKey!==this.key){
      this.key=newKey;this.updateCards(cards,state);
    }
    for (const group of this.cards.values()) group.visible = true;
    this.cardsDirty = true;
    if (deferResize) this.requestResize(); else this.resize();
  }
  updateCards(entries,state) {
    this.cardLayoutKey = null;
    const currentWinner = this.mode === 'game' && entries.length
      ? winner(entries, state.trump, state.options.deckMode) : null;
    const keys=new Set(entries.map(x=>x.card.id));
    for(const [id,group] of this.cards) if(!keys.has(id)){
      this.figurines.release(group.userData.figurine);
      this.figurines.releaseAura(group.userData.figurineAura);
      this.scene.remove(group);
      const shadow = group.userData.shadow;
      if (shadow) { this.scene.remove(shadow); shadow.geometry.dispose(); shadow.material.dispose(); }
      group.traverse(obj=>{
        if (obj.geometry && !this.cardGeometry?.resources.has(obj.geometry)) obj.geometry.dispose();
        obj.material?.dispose();
      });
      this.cards.delete(id);
    }
    entries.forEach(({card,player},i)=>{
      let group=this.cards.get(card.id);
      if(!group){
        group=new THREE.Group();
        const geometry = this.cardGeometry ??= createCardGeometry({ THREE });
        const edge = this.mesh(geometry.body, createCardEdgeMaterial(THREE), 0, CARD_FACE_Y - .017, 0, group);
        const environment = this.scene.environment ?? null;
        setMaterialEnvironment(edge.material, environment);
        edge.rotation.x = -Math.PI / 2;
        const material = createCardFaceMaterial(THREE, geometry, this.face(card), environment);
        const face = this.mesh(geometry.face, material, 0, CARD_FACE_Y, 0, group);
        edge.castShadow=face.castShadow=false;
        edge.receiveShadow=face.receiveShadow=false;
        face.rotation.x=-Math.PI/2;
        const rim = this.mesh(geometry.rim, createCardRimMaterial(THREE), 0, .021, 0, group);
        rim.rotation.x=-Math.PI/2; rim.castShadow=false;
        group.userData.rim=rim;
        const rimBack = this.mesh(geometry.rimBack, new THREE.MeshBasicMaterial({ color: '#0d2230',
          transparent: true, depthWrite: false, toneMapped: false, fog: false }), 0, .020, 0, group);
        rimBack.rotation.x=-Math.PI/2; rimBack.castShadow=false;
        group.userData.rimBack=rimBack;
        if (this.mode === 'game') {
          const figurine = this.figurines.create(card.kind, { lowPower: this.low });
          if (figurine) {
            const aura = this.figurines.createAura(card.kind);
            group.add(figurine, aura);
            group.userData.figurine = figurine;
            group.userData.figurineAura = aura;
          }
        }
        if (this.contactShadowTexture && this.mode === 'game') {
          const shadow = this.mesh(new THREE.PlaneGeometry(1.28,1.94),new THREE.MeshBasicMaterial({map:this.contactShadowTexture,transparent:true,opacity:.28,depthWrite:false}),0,.355,0);
          shadow.rotation.x=-Math.PI/2; shadow.castShadow=false;
          shadow.visible=this.mode==='game';
          group.userData.shadow=shadow;
        }
        group.position.set((i-entries.length/2)*1.1, motionMedia.matches? .43 : 2.8, 3.5);
        group.userData.face=face;group.userData.edge=edge;this.scene.add(group);this.cards.set(card.id,group);
      }
      const kind = card.kind === 'wizard' || card.kind === 'jester' ? card.kind
        : state?.trump && card.suit === state.trump ? 'trump' : null;
      const data = group.userData;
      if (data.sheen && data.sheen.material.name !== kind) {
        data.sheen.removeFromParent();
        data.sheen.material.dispose();
        data.sheen = null;
      }
      if (kind && !data.sheen) {
        const sheen = this.mesh(this.cardGeometry.face, createSpecialCardSheen(THREE, kind), 0, CARD_FACE_Y+.0008, 0, group);
        sheen.rotation.x = -Math.PI/2;
        sheen.castShadow = sheen.receiveShadow = false;
        sheen.visible = !this.low;
        sheen.material.uniforms.still.value = motionMedia.matches;
        data.sheen = sheen;
      }
      const isWinner=state && ['trickEnd','roundEnd','finished'].includes(state.phase) && state.lastWinner===player;
      const isLeading = currentWinner === player;
      group.userData.rim.visible = group.userData.rimBack.visible = isLeading;
      group.userData.rim.material.color.set(isWinner ? '#f5dfaf' : '#e6c486');
      group.userData.leading = isLeading;
      group.userData.card = card;
      group.userData.player=player;
      (group.userData.target ??= new THREE.Vector3()).set((i-(entries.length-1)/2)*(this.mode==='hero' ? 3.1 : 1.28),this.mode==='hero' ? .43 : TABLE_CARD_Y,this.mode==='hero' ? .65 : 1.4);
      group.userData.rotation=(i-(entries.length-1)/2)*(this.mode==='hero' ? -.14 : -.035);
      if(motionMedia.matches || this.homeOverlayOpen){group.position.copy(group.userData.target);group.rotation.y=group.userData.rotation;}
    });
  }
  syncFigurines() {
    for (const group of this.cards.values()) {
      const current = group.userData.figurine;
      if (!current) continue;
      const kind = current.userData.specialKind;
      if (current.userData.isGLBFigurine === (!this.low && this.figurines.hasModel(kind))) continue;
      const next = this.figurines.create(kind, { lowPower: this.low });
      next.position.copy(current.position);
      next.rotation.y = current.rotation.y;
      next.scale.copy(current.scale);
      next.visible = current.visible;
      this.figurines.release(current);
      group.add(next);
      group.userData.figurine = next;
    }
  }
  setLayoutSnapshot(snapshot) {
    this.layoutSnapshot = snapshot;
    this.snapshotForResize = snapshot;
  }
  frameGameTable(width, height) {
    frameGameTable(this.camera, width, height);
  }
  resize() {
    this.resizePending = false;
    if(!this.host)return;
    const element = this.renderer?.domElement;
    const snapshot = this.snapshotForResize;
    this.snapshotForResize = null;
    const supplied = snapshot?.host === this.host && snapshot.canvas === element ? snapshot.canvasRect : null;
    const bounds = supplied ?? (this.mode === 'game' ? element?.getBoundingClientRect() : null) ?? this.host.getBoundingClientRect();
    const {width,height} = bounds;
    if(!width||!height)return;
    this.canvasLayout = this.mode === 'game' ? { element, bounds } : null;
    const compact = this.host.closest('.table')?.dataset.layoutMode === 'strip';
    this.compact = compact;
    // Use the viewport breakpoint, not the shorter home canvas aspect ratio.
    // Only the props move inward; the original oblique hero camera is retained.
    this.homePortrait = this.mode === 'hero'
      && matchMedia(`${MEDIA_QUERIES.mobile} and (orientation:portrait)`).matches;
    const layoutKey = [width,height,compact,this.mode,this.foresight,this.low,this.homePortrait].join(':');
    const changed = layoutKey !== this.layoutKey;
    this.layoutKey = layoutKey;
    updateDrawingBuffer(this.renderer,{width,height,devicePixelRatio:globalThis.devicePixelRatio,
      low:this.low,phone:this.phoneQuality,maxDimension:this.maxDrawingBufferDimension});
    this.width = width; this.height = height;
    if (this.heroParallax && !this.canParallax()) this.resetHeroParallax();
    if (changed) {
    this.qualityAdviser?.reset(performance.now());
    this.camera.aspect=width/height;
    this.camera.clearViewOffset();
    this.trump.quaternion.identity();
    for (const surface of this.tableSurface) surface.visible = true;
    this.tableInlay.scale.set(1,1,1);

    if (this.mode === 'game') {
      const mobile = width <= BREAKPOINTS.mobileMax;
      if (this.frameGameTable) this.frameGameTable(width, height);
      else frameTableCamera(this.camera, width, height, { compact });
      this.tableInlay.scale.set(1,1,1);
      // Actual game cards are positioned only from their persistent DOM slots
      // in alignCardSeats(); resize must not requeue them by cards played so far.
      this.trump.scale.setScalar(mobile ? 1.4 : height <= 520 ? .65 : .95);
      this.trump.position.set(0, mobile ? 1.7 : height <= 520 ? .95 : 1.25, 0);
      if (this.foresight) {
        this.trump.scale.multiplyScalar(.85);
        this.trump.position.set(0, mobile ? 1.4 : .95, mobile ? 1.1 : 1.25);
      }
    } else {
      this.camera.fov = 43;
      this.camera.position.set(0,7.3,10.2);
      if (this.mode === 'lobby' && width <= BREAKPOINTS.mobileMax) this.camera.position.multiplyScalar(1.4);
      this.trump.scale.setScalar(1.5);
      this.trump.position.set(0, 1.9, 0);
    }
    this.trump.userData.baseHeight = this.trump.position.y;
    if (this.mode !== 'game') this.camera.lookAt(0,0,0);
    this.camera.updateProjectionMatrix();this.camera.updateMatrixWorld();
    }
    // Seats and reserved play slots may change without resizing the canvas.
    if (changed || (supplied && (compact || width <= BREAKPOINTS.tabletMax))) this.layoutDecorations(width, height);
    this.telemetry?.layout(this.camera, this.layoutSnapshot);
    this.updateAssetLighting();
    if (this.mode === 'game') { this.alignCardSeats(); this.alignTrump(); }
    this.cardsDirty = true;
    this.requestDraw();
  }
  requestDraw() {
    if (this.drawing || !this.host || this.gameOverlayOpen || this.lost || document.hidden) return;
    this.drawFrame?.request();
  }
  requestResize() { this.resizePending = true; this.requestDraw(); }
  canParallax() {
    return this.mode === 'hero' && !this.homePortrait && !this.low && !motionMedia.matches
      && !this.homeOverlayOpen && !this.paused && this.width > BREAKPOINTS.tabletMax;
  }
  resetHeroParallax() {
    this.heroPointer?.set(0, 0);
    this.heroParallax?.set(0, 0);
    if (!this.heroParallaxApplied) return false;
    this.heroParallaxApplied = false;
    this.camera.position.set(0, heroCameraHeight, heroCameraDepth);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.trumpCard.rotation.x = this.trumpCard.rotation.z = 0;
    return true;
  }
  updateHeroParallax() {
    if (!this.canParallax()) { this.resetHeroParallax(); return; }
    if (!this.heroParallax) return;
    const { x, y } = this.heroParallax.lerp(this.heroPointer, .08);
    if (Math.abs(x) + Math.abs(y) < 1e-5 && this.heroPointer.lengthSq() === 0) {
      this.resetHeroParallax();
      return;
    }
    const yaw = x * THREE.MathUtils.degToRad(1.10);
    const elevation = heroCameraElevation + y * THREE.MathUtils.degToRad(.75);
    const horizontalRadius = heroCameraRadius * Math.cos(elevation);
    this.camera.position.set(horizontalRadius * Math.sin(yaw), heroCameraRadius * Math.sin(elevation),
      horizontalRadius * Math.cos(yaw));
    this.camera.lookAt(0, 0, 0);
    this.trumpCard.rotation.x = -y * .020;
    this.trumpCard.rotation.z = -x * .016;
    this.heroParallaxApplied = true;
  }
  setHomeOverlayOpen(open) {
    if (this.homeOverlayOpen === open) return;
    this.homeOverlayOpen = open;
    this.frame = 0;
    if (!open || this.resetHeroParallax()) this.requestDraw();
  }
  setGameOverlayOpen(open) {
    if (this.gameOverlayOpen === open) return;
    this.gameOverlayOpen = open;
    this.frame = 0;
    if (open) {
      this.drawFrame?.cancel?.();
      this.assets?.suspend?.();
    } else {
      this.cardsDirty = this.facesPending = true;
      this.requestDraw();
    }
  }
  updateAssetLighting() {
    const texture = this.scene.environment;
    this.assets?.setEnvironment(texture);
    this.figurines?.setEnvironment?.(texture);
    setCardEnvironment(this, texture);
    if (this.coinMaterial) setMaterialEnvironment(this.coinMaterial, texture);
    const viewport = this.lightingOptions ??= {};
    viewport.width = this.width;
    viewport.height = this.height;
    viewport.homePortrait = this.homePortrait;
    viewport.compact = this.compact ?? (this.host?.closest?.('.table')?.dataset.layoutMode ??
      tableLayoutMode(globalThis.innerWidth ?? this.width, globalThis.innerHeight ?? this.height)) === 'strip';
    viewport.lowPower = this.low;
    viewport.mode = this.mode;
    if (this.backdrop) {
      this.backdrop.update(viewport);
      this.surround.visible = this.mode === 'game' && !this.backdrop.group.visible;
    }
    const paused = this.paused || this.homeOverlayOpen, reducedMotion = motionMedia.matches;
    const time = this.animationTime || 0;
    const hero = this.mode === 'hero' && !this.low;
    const trumpTime = this.trumpMotion ? time * .001 : 0;
    const heroGlow = hero && !reducedMotion && !paused
      ? .09 * (.5 - .5 * Math.sin(trumpTime * Math.PI / 2.4)) : 0;
    if (this.heroRuneGlow) {
      this.heroRuneGlow.visible = hero && !this.homePortrait;
      if (this.heroRuneGlow.visible && !paused) {
        this.heroRuneGlow.material.opacity = reducedMotion ? .09 : .08 + .07 * (heroGlow / .09);
      }
    }
    viewport.mode = this.mode === 'game' ? 'game' : 'hero';
    viewport.reducedMotion = reducedMotion;
    viewport.paused = paused;
    viewport.time = time;
    viewport.heroGlow = heroGlow;
    roundDecorations(this, viewport);
    return this.assets?.update(viewport);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.observer.disconnect(); this.drawFrame.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    motionMedia.removeEventListener?.('change', this.onMotionChange);
    globalThis.removeEventListener('resize', this.onViewportResize);
    globalThis.removeEventListener('blur', this.onFocusChange);
    globalThis.removeEventListener('focus', this.onFocusChange);
    document.removeEventListener('visibilitychange', this.onFocusChange);
    document.removeEventListener('pointerover', this.onInteraction);
    document.removeEventListener('click', this.onInteraction);
    globalThis.removeEventListener('pointermove', this.onHeroPointerMove);
    globalThis.removeEventListener('blur', this.onHeroPointerExit);
    document.removeEventListener('mouseleave', this.onHeroPointerExit);
    for (const { userData } of this.cards.values()) {
      this.figurines.release(userData.figurine);
      this.figurines.releaseAura(userData.figurineAura);
    }
    this.figurines.dispose();
    if (this.heroRuneGlow) {
      const glow = this.heroRuneGlow;
      glow.removeFromParent();
      glow.geometry.dispose();
      glow.material.map.dispose();
      glow.material.dispose();
    }
    setCardEnvironment(this, null);
    setMaterialEnvironment(this.coinMaterial, null);
    this.telemetry?.dispose();
    this.backdrop.dispose();
    this.environment.dispose();
    this.ripples.dispose();
    this.sparkles?.dispose();
    this.warmCardRim?.material.dispose();
    this.warmFace?.dispose();
    this.warmEdge?.dispose();
    this.warmSheens?.forEach(material => material.dispose());
    this.assets.dispose([...this.textures.values(), this.contactShadowTexture, ...this.cardGeometry.resources].filter(Boolean));
    for (const texture of new Set(Object.values(this.proceduralTextures ?? {}))) texture.dispose();
    this.renderer.dispose(); this.renderer.domElement.remove(); this.host = null;
  }
  deckScreenRect() {
    if (this.mode !== 'game' || !this.deck.visible || !this.host?.isConnected) return null;
    const canvas = this.renderer.domElement.getBoundingClientRect();
    const bounds = this.deckBounds.setFromObject(this.deck);
    let left = canvas.right, right = canvas.left, top = canvas.bottom, bottom = canvas.top;
    for (let i=0; i<8; i++) {
      const p = this.deckCorner.set(i&1 ? bounds.max.x : bounds.min.x, i&2 ? bounds.max.y : bounds.min.y,
        i&4 ? bounds.max.z : bounds.min.z).project(this.camera);
      const x = canvas.left+(p.x+1)*canvas.width/2, y = canvas.top+(1-p.y)*canvas.height/2;
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
    }
    left = Math.max(canvas.left,left); right = Math.min(canvas.right,right);
    top = Math.max(canvas.top,top); bottom = Math.min(canvas.bottom,bottom);
    return right > left && bottom > top ? { left,top,width:right-left,height:bottom-top } : null;
  }
  alignTrump() { this.trump.visible = false; }
  feltScreenBounds(width=this.width,height=this.height,compact=false) {
    if (this.feltBounds?.width === width && this.feltBounds.height === height) return this.feltBounds.rect;
    const camera = new THREE.PerspectiveCamera(43, width / height, .1, 80);
    frameGameTable(camera, width, height);
    const rect = projectedFeltBounds(camera, width, height);
    this.feltBounds = { width, height, rect, dial: projectedAstrolabeBounds(camera, width, height) };
    return rect;
  }
  astrolabeScreenRect(canvas) {
    if (this.mode !== 'game' || !this.host?.isConnected) return null;
    canvas ??= this.renderer?.domElement?.getBoundingClientRect?.();
    if (!canvas?.width || !canvas.height) return null;
    // The DOM pass runs before resize(), so use the same pending frame as the felt.
    this.feltScreenBounds(canvas.width, canvas.height);
    const dial = this.feltBounds.dial;
    return { left:canvas.left + dial.left, top:canvas.top + dial.top,
      right:canvas.left + dial.right, bottom:canvas.top + dial.bottom };
  }
  layoutDecorations(width, height) {
    for (const { group, position, scale } of this.tableProps) { group.position.copy(position); group.scale.copy(scale); group.visible = true; }
    if (this.homePortrait) { layoutHomeTableProps(this,width,height);return; }
    if (this.mode !== 'game') return;
    const table = this.host.closest('.table');
    const compact = table?.dataset.layoutMode === 'strip';
    // A single circular inlay follows the table plane; the camera supplies its
    // ellipse. Do not squash it again for short landscape or stretch portrait.
    this.trumpRingMaterial.opacity = compact ? .28 : .34;
    if (this.low) this.book.visible = this.coins.visible = false;
    if (width > BREAKPOINTS.tabletMax && !compact) {
      for (const { group } of this.tableProps) {
        const scale = this.candles.includes(group) ? .55 : .68;
        group.scale.multiplyScalar(scale);
        // Scale about the felt, including props with a nonzero local base.
        group.position.y = .36 + (group.position.y - .36) * scale;
      }
      return;
    }
    if (compact) {
      for (const group of [this.book, this.coins]) group.visible = !this.low && width >= BREAKPOINTS.mobileMax;
      this.orbStand.visible = !this.low;
    }
    for (const accent of this.assets?.accents ?? []) {
      accent.fits = true;
      accent.wrapper.scale.setScalar(1);
    }
    // Ground the imported candles, lantern and casket before measuring their meshes.
    const options = { mode:this.mode, width, height, compact, lowPower:this.low, homePortrait:this.homePortrait,
      reducedMotion:motionMedia.matches, paused:this.paused, time:this.animationTime || 0 };
    roundDecorations(this, options);
    this.assets?.update(options);
    layoutMobileProps(this, width, height, compact, table && typeof getComputedStyle === 'function' ? getComputedStyle(table) : {});
  }
  // Keep Three.js faces and their accessible DOM labels at the same stable seat.
  // Intersect the screen anchor with the felt plane instead of changing game indices.
  alignCardSeats() {
    if (!this.state || !this.host) return;
    const element = this.renderer.domElement;
    const table = this.host.closest('.table');
    if (!table) return;
    const snapshot = this.layoutSnapshot;
    const measured = this.canvasLayout?.element === element ? this.canvasLayout.bounds : null;
    const bounds = snapshot?.canvasRect;
    const matches = snapshot?.table === table && snapshot.host === this.host && snapshot.canvas === element && bounds?.width &&
      (!measured || ['left', 'top', 'width', 'height'].every(edge => measured[edge] === bounds[edge])) &&
      snapshot.viewer === this.viewer && snapshot.trickPlayers.size === this.cards.size &&
      [...this.cards].every(([id, group]) => snapshot.trickPlayers.get(id) === this.state.players[group.userData.player]?.id);
    const canvas = matches ? bounds : measured ?? element.getBoundingClientRect();
    if (!canvas.width) return;
    const self = Math.max(0,this.state.players.findIndex(p=>p.id===this.viewer));
    const anchors = [...this.cards].map(([id, group]) => {
      group.userData.layoutHidden = false;
      if (matches) {
        const anchor = snapshot.cards.get(id);
        if (anchor) return { group, id, ...anchor };
        group.visible = false;
        if (group.userData.shadow) group.userData.shadow.visible = false;
        group.userData.layoutHidden = true;
        return null;
      }
      const seat = (group.userData.player-self+this.state.players.length)%this.state.players.length;
      const node = table.querySelector(`.played[data-play-seat="${seat}"]`);
      if (!node?.querySelector('.card')) return null;
      const rect = playedCardRect(node);
      const offsets = ['--from-x','--from-y','--winner-dx','--winner-dy'].map(name => parseFloat(node.style.getPropertyValue(name)) || 0);
      const owner = table.querySelector(`.played[data-player="${this.state.players[group.userData.player].id}"]`);
      const angle = parseFloat(owner?.style.getPropertyValue('--table-angle')) || 0;
      return { group, id, ...rect, angle, offsets };
    }).filter(Boolean);
    const key = [this.layoutKey,canvas.left,canvas.top,canvas.width,canvas.height,
      ...anchors.flatMap(({id,x,y,width,angle,offsets}) => [id,x,y,width,angle,...offsets])].join(':');
    if (key === this.cardLayoutKey) return;
    this.cardLayoutKey = key;
    const {plane,ray,ndc,projected,origin} = this.seatProjection ??= {
      plane: new THREE.Plane(new THREE.Vector3(0,1,0),-TABLE_CARD_Y),
      ray: new THREE.Raycaster(), ndc: new THREE.Vector2(),
      projected: new THREE.Vector3(), origin: new THREE.Vector3(),
    };
    const pointAt = (x,y,out) => {
      ray.setFromCamera(ndc.set((x-canvas.left)/canvas.width*2-1,-(y-canvas.top)/canvas.height*2+1),this.camera);
      return ray.ray.intersectPlane(plane,out);
    };
    for (const { group, x, y, width: cardWidth, angle, offsets } of anchors) {
      const target = pointAt(x,y,group.userData.target);
      if (!target) continue;
      group.rotation.x=0;
      const edge = projected.set(1.1,0,0).add(target).project(this.camera);
      origin.copy(target).project(this.camera);
      const width = Math.abs(edge.x-origin.x)*canvas.width/2;
      let scale = Math.max(.1,cardWidth/Math.max(1,width));
      group.userData.rotation=THREE.MathUtils.degToRad(angle);
      // At the side of a wide phone the near corners spread outward. Fit the
      // actual projected quadrilateral, not just the centerline, to its slot.
      // Uniform scaling and a felt-plane intersection keep a real flat card.
      const cos=Math.cos(group.userData.rotation),sin=Math.sin(group.userData.rotation);
      const screen = point => {
        point.project(this.camera);
        return {x:canvas.left+(point.x+1)*canvas.width/2,y:canvas.top+(1-point.y)*canvas.height/2};
      };
      const bounds = () => {
        const corners=[];
        for(const cx of [-.55,.55])for(const cz of [-.83,.83])corners.push(screen(projected.set(cx*cos+cz*sin,CARD_FACE_Y,-cx*sin+cz*cos).multiplyScalar(scale).add(target)));
        const left=Math.min(...corners.map(p=>p.x)),right=Math.max(...corners.map(p=>p.x));
        return {width:right-left,x:(left+right)/2,y:(Math.min(...corners.map(p=>p.y))+Math.max(...corners.map(p=>p.y)))/2};
      };
      for(let pass=0;pass<3;pass++) {
        scale*=cardWidth/Math.max(1,bounds().width);
        const box=bounds(),center=screen(projected.copy(target));
        pointAt(center.x+x-box.x,center.y+y-box.y,target);
      }
      group.scale.setScalar(scale);
      origin.copy(target).project(this.camera);
      const from = group.userData.from ??= new THREE.Vector3();
      const collectTo = group.userData.collectTo ??= new THREE.Vector3();
      if (!pointAt(x+offsets[0],y+offsets[1],from)) from.copy(target);
      if (!pointAt(x+offsets[2],y+offsets[3],collectTo)) collectTo.copy(target);
      const raised = projected.set(0,1,0).add(target).project(this.camera);
      group.userData.liftPerPixel = 1 / Math.max(1, Math.abs(raised.y-origin.y)*canvas.height/2);
      (group.userData.baseScale ??= new THREE.Vector3()).copy(group.scale);
      if (!this.motion) group.position.copy(target);
    }
  }
  drawCards(sample = this.motion?.snapshot()) {
    if (this.mode !== 'game' || !this.motion) return;
    const motionEffects = !sample.finalTrickPeek && !this.low && !motionMedia.matches;
    const trump = this.trumpStyle;
    const rippleColor = trump && trump.suit !== 'none' ? trump.color : '#f5d388';
    for (const id of this.cards.keys()) {
      const group = this.cards.get(id), data = group.userData;
      if (data.layoutHidden) {
        if (data.shadow) data.shadow.visible = false;
        continue;
      }
      if (!data.from || !data.baseScale) continue;
      const sharedPose = sample.poses.get(id) || this.motion.pose(id, sample.time);
      let pose = sharedPose;
      if (motionMedia.matches && !sample.finalTrickPeek) {
        pose = data.stillPose ??= { enter:1, collect:0, lift:0, opacity:1 };
        pose.scale = this.motion.emphasisAt(id,sample.time);
      }
      group.position.lerpVectors(data.from, data.target, pose.enter);
      if (pose.collect) group.position.lerp(data.collectTo, pose.collect);
      group.position.y += pose.lift * data.liftPerPixel;
      const arc = motionEffects && pose.enter < 1 ? Math.sin(pose.enter * Math.PI) : 0;
      group.position.y += .26 * arc;
      if (data.arriving && pose.enter === 1 && !pose.collect && motionEffects && !this.paused && !this.gameOverlayOpen) {
        const time = sample.time ?? this.animationTime ?? 0;
        this.ripples?.trigger({ x: data.target.x, z: data.target.z, color: rippleColor, time });
        const card = data.card;
        if (card.kind === 'wizard') this.sparkles?.trigger(data.target, time, wizardSpark, true);
        else if (card.kind === 'jester') this.sparkles?.trigger(data.target, time, jesterSpark);
        else if (trump && trump.suit !== 'none' && card.suit === trump.suit) {
          this.sparkles?.trigger(data.target, time, this.trumpRingMaterial.color);
        }
      }
      if (!this.paused) data.arriving = pose.enter < 1 && motionEffects;
      if (data.leading && !this.low) group.position.y += .008 * (1 - pose.collect);
      group.scale.copy(data.baseScale).multiplyScalar(pose.scale);
      group.rotation.y = data.rotation + (1-pose.enter)*.12;
      group.rotation.x = .10 * arc;
      group.visible = pose.collect < 1;
      data.rimOpacity = pose.enter * pose.opacity;
      data.face.material.transparent = data.edge.material.transparent = true;
      data.face.material.opacity = data.edge.material.opacity = data.rimOpacity;
      if (data.sheen) data.sheen.material.uniforms.fade.value = data.rimOpacity;
      data.rim.material.opacity = data.rimBack.material.opacity = data.rimOpacity;
      if (data.figurine) {
        const miniature = sample.specialPoses?.get(id);
        const figurine=data.figurine;
        figurine.visible=Boolean(miniature?.visible && group.visible);
        if (!figurine.visible || pose.collect || !motionEffects || this.gameOverlayOpen) data.figurineAirborne = false;
        else if (miniature.y > .01) data.figurineAirborne = true;
        else if (data.figurineAirborne && miniature.y === 0 && !this.paused) {
          const time = sample.time ?? this.animationTime ?? 0;
          this.figurines.triggerAura(data.figurineAura, time);
          this.figurines.triggerReaction(figurine, time);
          data.figurineAirborne = false;
        }
        if (miniature) {
          const scale=SPECIAL_FIGURINE_SCALE;
          // Card-local placement: rise from its art and settle on the face at
          // y=.024, with a tiny separation to avoid depth flicker. Parenting also
          // keeps the figure attached during arrival, emphasis and collection.
          figurine.position.set(miniature.x,CARD_FACE_Y+.003+miniature.y,miniature.z);
          // Landing reactions own X/Z, while the shared pose owns yaw.
          figurine.rotation.y = miniature.turn;
          figurine.scale.set(scale*miniature.scale/Math.sqrt(miniature.squash),scale*miniature.scale*miniature.squash,scale*miniature.scale/Math.sqrt(miniature.squash));
        }
      }
      if (data.shadow) {
        data.shadow.position.set(group.position.x,.355,group.position.z);
        data.shadow.rotation.z=-group.rotation.y;
        data.shadow.scale.setScalar(data.baseScale.x * pose.scale * (1 + pose.lift*.004));
        data.shadow.material.opacity=.28 * pose.enter * pose.opacity / (1 + pose.lift*.035);
        data.shadow.visible=group.visible;
      }
    }
  }
  setLow(value) {
    this.low = Boolean(value);
    saveLowGraphics(this.low);
    this.shadersPending = this.facesPending = true;
    if (this.low) this.sparkles?.update({ lowPower: true });
    if (this.assets?.setLow) this.assetLoad = this.loadAssets(this.assets.setLow(this.low));
    this.environment.setLow(this.low);
    if (this.low && this.heroParallax) this.resetHeroParallax();
    if (this.figurines) {
      this.figurines.lod = this.low ? 'low' : 'high';
      if (this.low) this.figurines.update({ lowPower: true });
      else if (!this.assets?.suspended) this.figurineLoad = this.figurines.load();
      this.syncFigurines();
    }
    this.qualityAdviser?.reset(performance.now());
    for(const texture of this.textures.values())configureCardSampling(texture,
      {low:this.low,phone:this.phoneQuality,maxAnisotropy:this.maximumAnisotropy ?? this.renderer.capabilities.getMaxAnisotropy()});
    this.renderer.shadowMap.enabled=false;
    // Refresh cached shaders too, or the previous shadow map remains visible.
    this.scene.traverse(object => {
      if (object.material) object.material.needsUpdate = true;
    });
    this.resize();
    this.updateAssetLighting();
  }
  animate(time) {
    if (this.lost || document.hidden || !this.host?.isConnected || this.gameOverlayOpen) return null;
    const paused = this.paused || this.homeOverlayOpen;
    const sample = this.motion?.snapshot(time);
    const nextMotionDelay = !paused && !motionMedia.matches && Number.isFinite(sample?.nextDelay) ? sample.nextDelay : null;
    let interval = sample?.animating && !motionMedia.matches ? this.low ? 33 : 0 : this.low ? 50 : 33;
    const elapsed = Math.max(0, Math.min(100, time - (this.frame || time)));
    this.frame=time;
    if (!paused) this.animationTime = (this.animationTime || 0) + elapsed;
    const sceneTime = this.animationTime || 0;
    const rippleTime = sample?.time ?? sceneTime;
    const telemetryDelay = this.telemetry?.update(sceneTime, Date.now() + (this.serverClockOffset ?? 0), motionMedia.matches, this.low);
    const t=motionMedia.matches?0:sceneTime*.001;
    if (!this.assetLighting) for (const { flame, point, offset } of this.flames) {
      const animateFlame = !this.low && !motionMedia.matches;
      flame.scale.y = 1.7 + (animateFlame ? Math.sin(t * 1.7 + offset) * .06 : 0);
      point.intensity = (this.mode === 'game' ? 6 : 12) + (animateFlame ? Math.sin(t * 1.4 + offset) * .12 : 0);
    }
    this.dust.visible=!this.low && this.mode !== 'game';
    this.dust.rotation.y=t*.014;
    this.dust.position.y=Math.sin(t*.25)*.12;
    if (this.outerDust) {
      this.outerDust.visible = !this.low && this.mode === 'game' && this.width > BREAKPOINTS.tabletMax &&
        this.width > this.height && !this.compact;
      this.outerDust.rotation.y = this.dust.rotation.y;
      this.outerDust.position.y = Math.sin(t*.25)*.05;
    }
    this.orb.rotation.y=t*.2;
    if (this.trump.visible) {
      const animateTrump = this.trumpMotion && !motionMedia.matches;
      const trumpTime = animateTrump ? sceneTime * .001 : 0;
      this.trump.position.y = this.trump.userData.baseHeight + Math.sin(trumpTime * Math.PI / 2.4) * (animateTrump ? .07 * (this.mode === 'game' ? this.trump.scale.y : 1) : 0);
      this.trumpCard.rotation.y = this.mode === 'game' ? -.12 + Math.sin(trumpTime * .65) * .22 : -.25 + trumpTime * Math.PI / 8;
      if (this.trumpFoil) for (const foil of this.trumpFoil) {
        foil.visible = !this.low;
        foil.material.uniforms.still.value = !animateTrump;
      }
    }
    if (this.heroParallax) this.updateHeroParallax();
    if (!paused && (this.mode !== 'game' || !this.motion)) for (const group of this.cards.values()) {
      if (motionMedia.matches) { group.position.copy(group.userData.target); group.rotation.y = group.userData.rotation; continue; }
      group.position.lerp(group.userData.target,.19);
      group.rotation.y=THREE.MathUtils.lerp(group.rotation.y,group.userData.rotation,.15);
    }
    const effects = this.effectOptions ??= {};
    effects.lowPower = this.low;
    effects.reducedMotion = motionMedia.matches;
    effects.paused = paused || this.mode !== 'game';
    effects.time = rippleTime;
    this.ripples?.update(effects);
    this.sparkles?.update(effects);
    effects.paused = paused;
    this.figurines?.update(effects);
    if (this.cardsDirty || sample?.animating || this.cardsAnimating) this.drawCards(sample);
    this.cardsDirty = false; this.cardsAnimating = sample?.animating;
    if (this.pendingTrickRipple) {
      this.pendingTrickRipple = false;
      let target;
      for (const group of this.cards.values()) {
        if (group.userData.player === this.state.lastWinner) { target = group.userData.target; break; }
      }
      if (target && !paused && !this.low && !motionMedia.matches) {
        this.ripples?.trigger({ x: target.x, z: target.z, time: rippleTime, won: true });
        this.sparkles?.trigger(target, rippleTime);
      }
    }
    if ((this.figurines?.hasActiveAuras || this.sparkles?.hasActive) && !this.low && !motionMedia.matches && !paused) interval = 0;
    const rimPulse = this.low || motionMedia.matches ? 1 : .9 + .1 * Math.sin(t * 2.4);
    if (this.mode === 'game') for (const { userData } of this.cards.values()) {
      if (userData.sheen) {
        userData.sheen.visible = !this.low;
        userData.sheen.material.uniforms.still.value = motionMedia.matches;
      }
      if (userData.leading) userData.rim.material.opacity = (userData.rimOpacity ?? 1) * rimPulse;
    }
    this.updateAssetLighting();
    this.renderer.render(this.scene,this.camera);
    this.renderedScene = true;
    if (paused) return null;
    if (!motionMedia.matches) {
      if (this.assets?.hasActiveTransition && !this.low) return 0;
      if (this.mode === 'hero' || sample?.animating || activeEffects(this)) return interval;
    }
    // A future collection uses a timer. Static tables have no RAF heartbeat.
    return telemetryDelay == null ? nextMotionDelay : Math.min(telemetryDelay, nextMotionDelay ?? Infinity);
  }
}
