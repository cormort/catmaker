// avatar3d.js — Blender 2.5D Relief Puppet + Three.js Original-Art Live Renderer
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { SKIN_FILTER, STAGE_METRICS, avatarLayerSrc, avatarLayers, avatarStage, normalizeAvatar } from "./avatar.js";

const MODEL_URL = new URL("../assets/models/hero_avatar.glb", import.meta.url).href;

const ALL_LAYER_NODES = [
  "Layer_BackpackBack",
  "Layer_HairBack",
  "Layer_Body",
  "Layer_Shoes",
  "Layer_Bottom",
  "Layer_Top",
  "Layer_BackpackFront",
  "Layer_Head",
  "Layer_HairFront",
  "Layer_Hat",
  "Layer_Acc",
];

let gltfPromise = null;
let sharedShadowTex = null;
const imageCache = new Map();
const textureCache = new Map();
const viewers = new Map();

function loadBaseModel() {
  if (!gltfPromise) {
    const loader = new GLTFLoader();
    gltfPromise = new Promise((resolve, reject) => {
      loader.load(MODEL_URL, (gltf) => resolve(gltf.scene), undefined, reject);
    });
  }
  return gltfPromise;
}

function loadLayerImage(url) {
  if (imageCache.has(url)) return imageCache.get(url);
  const promise = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  imageCache.set(url, promise);
  return promise;
}

function getShadowTexture() {
  if (sharedShadowTex) return sharedShadowTex;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, "rgba(85, 55, 35, 0.24)");
  g.addColorStop(0.65, "rgba(85, 55, 35, 0.08)");
  g.addColorStop(1, "rgba(85, 55, 35, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedShadowTex = tex;
  return tex;
}

function mapLayerToNodeName(layer) {
  const f = layer.file;
  if (f.startsWith("base_")) return layer.clip ? "Layer_Head" : "Layer_Body";
  if (f.includes("/hairback_")) return "Layer_HairBack";
  if (f.includes("/hair_")) return "Layer_HairFront";
  if (f.includes("/top_")) return "Layer_Top";
  if (f.includes("/bottom_")) return "Layer_Bottom";
  if (f.includes("/shoes_")) return "Layer_Shoes";
  if (f.includes("/hat_")) return "Layer_Hat";
  if (f.includes("/acc_backpack_front")) return "Layer_BackpackFront";
  if (f.includes("/acc_backpack")) return "Layer_BackpackBack";
  if (f.includes("/acc_")) return "Layer_Acc";
  return null;
}

async function getLayerTexture(layer, skinId) {
  const fitKey = layer.fit ? `${layer.fit.sx},${layer.fit.sy},${layer.fit.dx},${layer.fit.dy},${layer.fit.ox},${layer.fit.oy}` : "";
  const isBase = layer.file.startsWith("base_");
  const filter = isBase ? SKIN_FILTER[skinId] || "" : "";
  const key = `${layer.file}|${layer.tint ? layer.color : ""}|${layer.alpha}|${filter}|${layer.clip}|${fitKey}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const url = avatarLayerSrc(layer.file);
  const img = await loadLayerImage(url);

  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.save();
  if (layer.clip) {
    const m = layer.clip.match(/100%\s+([\d.]+)%/);
    if (m) {
      const clipH = (parseFloat(m[1]) / 100) * size;
      ctx.beginPath();
      ctx.rect(0, 0, size, clipH);
      ctx.clip();
    }
  }

  if (layer.fit) {
    const f = layer.fit;
    ctx.translate(f.dx + f.ox, f.dy + f.oy);
    ctx.scale(f.sx, f.sy);
    ctx.translate(-f.ox, -f.oy);
  }

  if (filter) ctx.filter = filter;

  if (layer.tint && layer.color) {
    const tintCanvas = document.createElement("canvas");
    tintCanvas.width = size;
    tintCanvas.height = size;
    const tCtx = tintCanvas.getContext("2d");
    tCtx.drawImage(img, 0, 0, size, size);
    tCtx.globalCompositeOperation = "source-in";
    tCtx.fillStyle = layer.color;
    tCtx.fillRect(0, 0, size, size);

    ctx.drawImage(img, 0, 0, size, size);
    ctx.filter = "none";
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = layer.alpha ?? 1;
    ctx.drawImage(tintCanvas, 0, 0, size, size);
  } else {
    ctx.drawImage(img, 0, 0, size, size);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

class Avatar3DViewer {
  constructor(container, config, grade, { interactive = false } = {}) {
    this.container = container;
    this.config = normalizeAvatar(config);
    this.grade = grade;
    this.interactive = interactive;
    this.disposed = false;
    this.rafId = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.reactUntil = 0;
    this.ready = false;
    this.applyToken = 0;

    const rect = container.getBoundingClientRect();
    const w = Math.max(100, Math.round(rect.width || Number(container.dataset.avatarSize) || 150));
    const h = Math.max(100, Math.round(rect.height || Number(container.dataset.avatarSize) || 150));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, w / h, 0.1, 20);
    this.camera.position.set(0, 0.50, 2.76);
    this.camera.lookAt(0, 0.49, 0);

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.canvas = this.renderer.domElement;
    this.canvas.className = "av-3d-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    container.appendChild(this.canvas);

    // Bright studio lighting that keeps original illustration colors vibrant while catching 3D curvature
    const ambient = new THREE.AmbientLight(0xffffff, 2.35);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff9f0, 0.75);
    keyLight.position.set(1.2, 2.0, 2.5);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffe8d6, 0.35);
    rimLight.position.set(-1.5, 1.0, 1.5);
    this.scene.add(rimLight);

    // Soft ground contact shadow
    const shadowGeo = new THREE.PlaneGeometry(0.46, 0.22);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.set(0, 0.025, 0.01);
    this.scene.add(shadowMesh);

    if (interactive) this._bindPointer();
    this._initModel();
  }

  _bindPointer() {
    this.canvas.style.touchAction = "pan-y";
    this.canvas.style.cursor = "grab";

    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    this._onDown = (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.canvas.style.cursor = "grabbing";
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
    };
    this._onMove = (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.targetYaw = clamp(this.targetYaw + dx * 0.012, -0.66, 0.66);
      this.targetPitch = clamp(this.targetPitch + dy * 0.008, -0.24, 0.24);
    };
    this._onUp = (e) => {
      this.dragging = false;
      this.canvas.style.cursor = "grab";
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {}
    };

    this.canvas.addEventListener("pointerdown", this._onDown);
    this.canvas.addEventListener("pointermove", this._onMove);
    this.canvas.addEventListener("pointerup", this._onUp);
    this.canvas.addEventListener("pointercancel", this._onUp);
  }

  async _initModel() {
    try {
      const base = await loadBaseModel();
      if (this.disposed) return;

      const root = base.clone(true);
      const nodes = {};
      root.traverse((obj) => {
        if (obj.name) nodes[obj.name] = obj;
        if (obj.isMesh) {
          const order = ALL_LAYER_NODES.indexOf(obj.name);
          obj.renderOrder = order >= 0 ? order + 1 : 0;
          obj.material = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            transparent: true,
            depthWrite: false,
            depthTest: false,
            roughness: 0.88,
            metalness: 0.0,
            side: THREE.DoubleSide,
          });
        }
      });

      this.modelRoot = root;
      this.nodes = nodes;
      this.scene.add(root);

      await this.applyState(this.config, this.grade, { react: false });
      if (this.disposed) return;

      this.ready = true;
      this.container.classList.add("is-3d-ready");
      this._renderFrame(performance.now());
      this._loop();
    } catch (err) {
      console.warn("[avatar3d] failed to initialize 2.5D relief model, keeping 2D fallback:", err);
    }
  }

  async applyState(config, grade, { react = false } = {}) {
    this.config = normalizeAvatar(config);
    this.grade = grade;
    if (!this.modelRoot) return;

    const token = ++this.applyToken;
    const a = this.config;
    const stage = avatarStage(grade);

    // Position HeadPivot at the exact neck height of this grade
    const metrics = STAGE_METRICS[stage] || STAGE_METRICS.g4;
    const headPivot = this.nodes.HeadPivot;
    if (headPivot) {
      const targetNeckY = 1.0 - metrics.neck / 512.0;
      const oldY = headPivot.position.y;
      const dy = targetNeckY - oldY;
      if (Math.abs(dy) > 0.0005) {
        headPivot.position.y = targetNeckY;
        for (const childName of ["Layer_HairBack", "Layer_Head", "Layer_HairFront", "Layer_Hat", "Layer_Acc"]) {
          const child = this.nodes[childName];
          if (child) child.position.y -= dy;
        }
      }
    }

    const layers = avatarLayers(a, grade);
    const activeNodes = new Map();
    for (const l of layers) {
      const nodeName = mapLayerToNodeName(l);
      if (nodeName) activeNodes.set(nodeName, l);
    }

    const textures = await Promise.all(
      Array.from(activeNodes.entries()).map(async ([nodeName, layer]) => [
        nodeName,
        await getLayerTexture(layer, a.skin),
      ]),
    );
    if (this.disposed || token !== this.applyToken) return;

    const texMap = new Map(textures);
    for (const nodeName of ALL_LAYER_NODES) {
      const mesh = this.nodes[nodeName];
      if (!mesh) continue;
      const tex = texMap.get(nodeName);
      if (tex) {
        mesh.visible = true;
        if (mesh.material.map !== tex) {
          mesh.material.map = tex;
          mesh.material.needsUpdate = true;
        }
      } else {
        mesh.visible = false;
      }
    }

    if (react) this.triggerReaction();
  }

  triggerReaction() {
    this.reactUntil = performance.now() + 850;
  }

  resetRotation() {
    this.targetYaw = 0;
    this.targetPitch = 0;
  }

  _renderFrame(now) {
    if (!this.modelRoot) return;
    const t = now * 0.001;

    const root = this.nodes.AvatarRoot;
    const body = this.nodes.BodyPivot;
    const head = this.nodes.HeadPivot;
    const hairBack = this.nodes.Layer_HairBack;
    const hairFront = this.nodes.Layer_HairFront;
    const bottom = this.nodes.Layer_Bottom;

    if (root) {
      this.yaw += (this.targetYaw - this.yaw) * 0.14;
      this.pitch += (this.targetPitch - this.pitch) * 0.14;
      root.rotation.y = this.yaw;
      root.rotation.x = this.pitch;

      if (now < this.reactUntil) {
        const p = 1 - (this.reactUntil - now) / 850;
        root.position.y = Math.abs(Math.sin(p * Math.PI * 2)) * 0.032;
        root.rotation.z = Math.sin(p * Math.PI * 4) * 0.05;
      } else {
        root.position.y = 0;
        root.rotation.z = 0;
      }
    }

    // Gentle living breathing
    if (body) {
      const breath = Math.sin(t * 2.1);
      body.scale.set(1 + breath * 0.004, 1 + breath * 0.007, 1);
    }

    // Cute head tilt & nod
    if (head) {
      head.rotation.z = Math.sin(t * 1.15) * 0.025;
      head.rotation.x = Math.sin(t * 1.7 + 0.5) * 0.014;
    }

    // Secondary follow-through sway on back hair & skirt (keep front hair locked to head/hat)
    if (hairBack) {
      hairBack.rotation.z = Math.sin(t * 1.15 - 0.5) * 0.016;
    }
    if (bottom) {
      bottom.rotation.z = Math.sin(t * 1.4) * 0.008;
    }

    this.renderer.render(this.scene, this.camera);
  }

  _loop = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this._loop);
    this._renderFrame(performance.now());
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    if (this.interactive && this._onDown) {
      this.canvas.removeEventListener("pointerdown", this._onDown);
      this.canvas.removeEventListener("pointermove", this._onMove);
      this.canvas.removeEventListener("pointerup", this._onUp);
      this.canvas.removeEventListener("pointercancel", this._onUp);
    }
    this.renderer.dispose();
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    this.container.classList.remove("is-3d-ready");
  }
}

export function disposeDetachedAvatars() {
  for (const [el, viewer] of viewers.entries()) {
    if (!document.contains(el)) {
      viewer.dispose();
      viewers.delete(el);
    }
  }
}

export function mountAvatars3D(root = document) {
  disposeDetachedAvatars();
  if (!root || typeof root.querySelectorAll !== "function") return;
  const targets = root.querySelectorAll(".avatar-png[data-avatar-3d='1']");
  for (const el of targets) {
    let config = {};
    try {
      config = JSON.parse(el.dataset.avatarConfig || "{}");
    } catch {}
    const grade = el.dataset.avatarGrade || "4";
    const interactive = el.dataset.avatarInteractive === "1";

    const existing = viewers.get(el);
    if (existing) {
      existing.applyState(config, grade);
    } else {
      const viewer = new Avatar3DViewer(el, config, grade, { interactive });
      viewers.set(el, viewer);
    }
  }
}

export function updateAvatar3D(container, config, grade, { react = true } = {}) {
  const viewer = viewers.get(container);
  if (!viewer) return false;
  viewer.applyState(config, grade, { react });
  return true;
}

export function triggerAvatar3DReaction(container) {
  const viewer = viewers.get(container);
  if (viewer) viewer.triggerReaction();
}

export function resetAvatar3DRotation(container) {
  const viewer = viewers.get(container);
  if (viewer) viewer.resetRotation();
}

export function captureAvatar3DCanvas(container) {
  const viewer = viewers.get(container);
  if (!viewer || !viewer.ready) return null;
  viewer._renderFrame(performance.now());
  return viewer.canvas;
}
