import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

// Pose ditulis dalam konvensi VRM 1.0: [x, y, z] radian per tulang.
// Lengan sedikit ke depan (x < 0) dan renggang (-1.16 / +1.16) agar tangan tidak pernah menembus rok/pinggul.
const REST = {
  hips: [0, 0, 0], spine: [0.02, 0, 0], chest: [-0.015, 0, 0], neck: [0, 0, 0], head: [0.02, 0, 0.03],
  leftShoulder: [0, 0, -0.03], rightShoulder: [0, 0, 0.03],
  leftUpperArm: [-0.04, 0.04, -1.15], rightUpperArm: [-0.04, -0.04, 1.15],
  leftLowerArm: [0, -0.28, 0], rightLowerArm: [0, 0.28, 0],
  leftHand: [0, 0, -0.06], rightHand: [0, 0, 0.06],
};

// Tiap gestur: lama (detik) dan fungsi yang memberi pose pada waktu t.
// Semua posisi lengan dijaga tetap di depan/samping badan agar bebas clipping.
const HIPS_L = { upper: [0.55, -0.65, -0.68], lower: -0.95 }, HIPS_R = { upper: [0.55, 0.65, 0.68], lower: 0.95 };

const smoothstep = (edge0, edge1, x) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

export const GESTURES = {
  wave: [2.7, t => {
    const w = smoothstep(0.25, 0.7, t);
    return {
      rightUpperArm: [-0.36, -0.18, 0.36],
      rightLowerArm: [0, 1.85 + Math.sin(t * 5.4) * 0.22 * w, 0],
      rightHand: [0, Math.sin(t * 5.4) * 0.14 * w, 0.14],
      leftUpperArm: [-0.06, 0.06, -1.12], leftLowerArm: [0, -0.35, 0],
      head: [-0.03, -0.05, -0.10 + Math.sin(t * 2.5) * 0.03], chest: [-0.02, -0.04, -0.025], spine: [0, 0, -0.025],
    };
  }],
  nod: [1.4, t => {
    const n = Math.max(0, Math.sin(t * 5.6)) * 0.18;
    return { head: [0.03 + n, 0, 0.02], neck: [n * 0.35, 0, 0] };
  }],
  shake: [1.6, t => ({ head: [0.02, Math.sin(t * 5.6) * 0.20, 0], neck: [0, Math.sin(t * 5.6) * 0.06, 0] })],
  think: [3.2, t => ({
    rightUpperArm: [-0.62 + Math.sin(t * 1.6) * 0.025, 0.12, 1.02],
    rightLowerArm: [0, 2.02 + Math.sin(t * 1.8) * 0.035, 0], rightHand: [0, 0.15, -0.15],
    leftUpperArm: [-0.14, -0.12, -1.06], leftLowerArm: [0, -0.75, 0],
    head: [-0.04 + Math.sin(t * 1.4) * 0.02, 0.09, 0.14 + Math.sin(t * 1.1) * 0.02], chest: [0, 0.04, 0.02],
  })],
  shrug: [1.9, t => ({
    leftShoulder: [0, 0, 0.16 + Math.sin(t * 2.4) * 0.025], rightShoulder: [0, 0, -0.16 - Math.sin(t * 2.4) * 0.025],
    leftUpperArm: [-0.18, 0.30, -0.94], rightUpperArm: [-0.18, -0.30, 0.94],
    leftLowerArm: [0, -1.22, 0], rightLowerArm: [0, 1.22, 0],
    leftHand: [-0.80, 0, 0], rightHand: [-0.80, 0, 0], head: [0, Math.sin(t * 2.0) * 0.04, 0.13],
  })],
  cheer: [2.3, t => ({
    leftUpperArm: [-0.32, 0.28, -0.82], rightUpperArm: [-0.32, -0.28, 0.82],
    leftLowerArm: [0, -1.92 - Math.sin(t * 6.0) * 0.14, 0], rightLowerArm: [0, 1.92 + Math.sin(t * 6.0) * 0.14, 0],
    leftHand: [0, 0, -0.32], rightHand: [0, 0, 0.32],
    head: [-0.08, 0, Math.sin(t * 3.2) * 0.05], chest: [-0.06, 0, 0],
  })],
  shy: [2.8, t => ({
    leftUpperArm: [-0.30, -0.22, -1.04], rightUpperArm: [-0.30, 0.22, 1.04],
    leftLowerArm: [0, -1.06, 0], rightLowerArm: [0, 1.06, 0],
    leftHand: [0, 0, 0.12], rightHand: [0, 0, -0.12],
    head: [0.15, 0.15 + Math.sin(t * 1.8) * 0.035, 0.11], spine: [0.03, Math.sin(t * 2.0) * 0.06, 0],
  })],
  bow: [2.1, t => {
    const curve = Math.sin(Math.min(1, t / 2.1) * Math.PI);
    return {
      spine: [0.22 * curve, 0, 0], chest: [0.15 * curve, 0, 0], head: [0.13 * curve, 0, 0],
      leftUpperArm: [-0.10, 0.04, -1.12], rightUpperArm: [-0.10, -0.04, 1.12],
      leftLowerArm: [0, -0.34, 0], rightLowerArm: [0, 0.34, 0],
    };
  }],
  hips: [3.4, t => ({
    leftUpperArm: HIPS_L.upper, rightUpperArm: HIPS_R.upper,
    leftLowerArm: [0, HIPS_L.lower, 0], rightLowerArm: [0, HIPS_R.lower, 0],
    head: [0.04, Math.sin(t * 1.5) * 0.05, 0.12], chest: [-0.03, Math.sin(t * 1.5) * 0.035, 0],
    hips: [0, Math.sin(t * 1.5) * 0.03, Math.sin(t * 1.5) * 0.015],
  })],
  stretch: [3.0, t => ({
    leftUpperArm: [-0.36, 0.1, -0.25], rightUpperArm: [-0.36, -0.1, 0.25],
    leftLowerArm: [0, -0.65, 0], rightLowerArm: [0, 0.65, 0],
    head: [-0.16, 0, Math.sin(t * 1.8) * 0.06], chest: [-0.10, 0, Math.sin(t * 1.8) * 0.04],
  })],
  lookaway: [3.2, t => ({
    head: [-0.04, 0.50 + Math.sin(t * 1.2) * 0.035, 0.08],
    neck: [0, 0.16, 0], spine: [0, 0.10, 0],
  })],
  love: [2.8, (t, seed = 1) => ({
    leftUpperArm: [-0.52, 0.25, -0.78], rightUpperArm: [-0.52, -0.25, 0.78],
    leftLowerArm: [0, -1.78, 0.20], rightLowerArm: [0, 1.78, -0.20],
    leftHand: [0.18, 0, -0.35], rightHand: [0.18, 0, 0.35],
    head: [-0.04, 0, 0.11 * (seed >= 0 ? 1 : -1) + Math.sin(t * 2.4) * 0.03],
    chest: [-0.04, 0, Math.sin(t * 2.0) * 0.025],
  })],
  peace: [2.5, (t, seed = 1) => ({
    rightUpperArm: [-0.46, -0.18, 0.62], rightLowerArm: [0, 2.05, 0],
    rightHand: [0.10, 0.25, 0.15],
    leftUpperArm: [-0.08, 0.08, -1.12], leftLowerArm: [0, -0.45, 0],
    head: [-0.03, -0.06, -0.13 * (seed >= 0 ? 1 : -1) + Math.sin(t * 2.5) * 0.025],
    chest: [-0.03, -0.04, 0],
  })],
  headtilt: [2.4, (t, seed = 1) => {
    const dir = seed >= 0 ? 1 : -1;
    return {
      head: [0.04, 0.08 * dir, 0.22 * dir + Math.sin(t * 1.8) * 0.02],
      neck: [0.02, 0.04 * dir, 0.07 * dir],
      leftUpperArm: [-0.12, 0.06, -1.14], rightUpperArm: [-0.16, -0.08, 1.12],
      leftLowerArm: [0, -0.52, 0], rightLowerArm: [0, 0.68, 0],
    };
  }],
  none: [0, () => ({})],
};

const EMOTIONS = {
  neutral: { relaxed: 0.22 },
  happy: { happy: 0.95, relaxed: 0.15 },
  sad: { sad: 1.0 },
  angry: { angry: 1.0 },
  surprised: { surprised: 1.0 },
  calm: { relaxed: 0.85 },
  shy: { happy: 0.55, relaxed: 0.45 },
  pout: { angry: 0.68, sad: 0.32 },
};

const EMOTION_BODY = {
  neutral: {},
  happy: { chest: [-0.04, 0, 0], head: [-0.04, 0, 0.045], leftShoulder: [0, 0, 0.03], rightShoulder: [0, 0, -0.03] },
  angry: { spine: [0.04, 0, 0], chest: [0.07, 0, 0], head: [0.06, 0, -0.05], leftShoulder: [0, 0, 0.09], rightShoulder: [0, 0, -0.09], leftUpperArm: [-0.08, 0, 0.08], rightUpperArm: [-0.08, 0, -0.08], leftLowerArm: [0, -0.22, 0], rightLowerArm: [0, 0.22, 0] },
  pout: { spine: [0.02, -0.04, 0], chest: [0.03, -0.06, 0], head: [0.05, 0.12, 0.08], leftShoulder: [0, 0, 0.06], rightShoulder: [0, 0, -0.06] },
  sad: { spine: [0.07, 0, 0], chest: [0.07, 0, 0], head: [0.14, 0, -0.05], leftShoulder: [0, 0, -0.07], rightShoulder: [0, 0, 0.07], leftUpperArm: [-0.04, 0, 0.05], rightUpperArm: [-0.04, 0, -0.05] },
  shy: { spine: [0.02, 0.04, 0], head: [0.10, 0.10, 0.08], leftShoulder: [0.04, 0, -0.04], rightShoulder: [0.04, 0, 0.04], leftUpperArm: [-0.14, -0.08, 0.06], rightUpperArm: [-0.14, 0.08, -0.06] },
  surprised: { spine: [-0.03, 0, 0], chest: [-0.07, 0, 0], head: [-0.08, 0, 0.02], leftShoulder: [0, 0, 0.09], rightShoulder: [0, 0, -0.09], leftUpperArm: [-0.12, 0, 0.10], rightUpperArm: [-0.12, 0, -0.10] },
  calm: { chest: [-0.015, 0, 0], head: [0.02, 0, 0.025] },
};

const EXPRESSION_ALIASES = {
  happy: ['happy', 'joy'],
  sad: ['sad', 'sorrow'],
  angry: ['angry', 'anger'],
  surprised: ['surprised', 'surprise'],
  relaxed: ['relaxed', 'fun'],
  blink: ['blink'],
  blinkLeft: ['blinkleft', 'blink_l'],
  blinkRight: ['blinkright', 'blink_r'],
  aa: ['aa', 'a'],
  ih: ['ih', 'i'],
  ou: ['ou', 'u'],
  ee: ['ee', 'e'],
  oh: ['oh', 'o'],
};

const damp = THREE.MathUtils.damp;
const rand = (a, b) => a + Math.random() * (b - a);
const _e = new THREE.Euler();
const _qTarget = new THREE.Quaternion();

export class Avatar {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, 1, 0.1, 20);
    const key = new THREE.DirectionalLight(0xfff3ea, 1.55);
    key.position.set(0.6, 1.4, 1.5);
    const rim = new THREE.DirectionalLight(0xbfd0ff, 0.9);
    rim.position.set(-1.2, 1.6, -1);
    this.scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.72));
    this.lookTarget = new THREE.Object3D();
    this.scene.add(this.lookTarget);
    this.clock = new THREE.Clock();
    this.time = 0;
    this.pointer = { x: 0, y: 0 };
    this.pointerSmooth = { x: 0, y: 0 };
    this.emotion = 'neutral';
    this.weights = {};
    this.emoBody = {};
    this.quats = {};
    this.dtSmooth = 1 / 60;
    this.gesture = null;
    this.gestureSeed = 1;
    this.blushSprites = [];
    this.blushWeight = 0;
    this.current = structuredClone(REST);
    this.mouth = () => ({ level: 0, bright: 0 });
    this.blink = { next: 2, t: -1 };
    this.saccade = { next: 1, x: 0, y: 0 };
    this.lookSmooth = { x: 0, y: 1.3 };
    this.mouthSmooth = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    this.talkEnergy = 0;
    this.archetype = 'gentle_heroine';
    this.hipsRestPos = null;
    this.hipsPosSmooth = { x: 0, y: 0 };
    this.boneNodes = {};
    this.fingerBones = [];
    this.lastCursorMove = 0;
    this._hitPx = new Uint8Array(4);
    addEventListener('resize', () => this.resize());
    this.resize();
    // Jalankan di 60 fps penuh agar animasi tetap mulus; hentikan hanya saat jendela disembunyikan
    this.renderer.setAnimationLoop(() => {
      if (document.hidden) return;
      this.tick(Math.min(this.clock.getDelta(), 0.05));
    });
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.frame();
  }

  // Bingkai dari paha sampai di atas kepala, sisakan ruang untuk balon teks.
  frame() {
    if (!this.vrm) return;
    const head = new THREE.Vector3();
    this.vrm.humanoid.getRawBoneNode('head').getWorldPosition(head);
    const top = head.y + 0.46, bottom = head.y - 0.68;
    const mid = (top + bottom) / 2;
    const dist = (top - bottom) / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(0, mid, dist);
    this.camera.lookAt(0, mid, 0);
    this.headY = head.y;
  }

  async load(buffer) {
    const loader = new GLTFLoader();
    loader.register(parser => new VRMLoaderPlugin(parser));
    const gltf = await loader.parseAsync(buffer, '');
    const vrm = gltf.userData.vrm;
    if (!vrm) throw new Error('File ini bukan model VRM');
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse(o => { o.frustumCulled = false; });
    if (this.vrm) { this.scene.remove(this.vrm.scene); VRMUtils.deepDispose(this.vrm.scene); }
    this.vrm = vrm;
    this.flip = vrm.meta.metaVersion === '0' ? -1 : 1;
    this.scene.add(vrm.scene);
    if (vrm.lookAt) vrm.lookAt.target = this.lookTarget;
    const names = vrm.expressionManager.expressions.map(e => e.expressionName);
    this.names = Object.fromEntries(names.map(n => [n.toLowerCase(), n]));
    const hipsNode = vrm.humanoid.getNormalizedBoneNode('hips');
    this.hipsRestPos = hipsNode ? hipsNode.position.clone() : null;
    this.hipsPosSmooth = { x: 0, y: 0 };
    this.boneNodes = {};
    for (const bone in REST) {
      const node = vrm.humanoid.getNormalizedBoneNode(bone);
      if (node) {
        this.boneNodes[bone] = node;
        const r = REST[bone];
        node.rotation.set(r[0] * this.flip, r[1], r[2] * this.flip);
      }
    }
    this.fingerBones = [];
    for (const side of ['left', 'right']) {
      const sign = (side === 'left' ? -1 : 1) * this.flip;
      for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
        for (const part of ['Proximal', 'Intermediate']) {
          const node = vrm.humanoid.getNormalizedBoneNode(side + finger + part);
          if (node) {
            const base = finger === 'Little' ? 0.36 : 0.24;
            node.rotation.z = sign * base;
            this.fingerBones.push({ node, side, finger, sign, base, cur: base });
          }
        }
      }
    }
    this.setupBlush(vrm);
    this.current = structuredClone(REST);
    this.emoBody = {};
    this.quats = {};
    for (const bone in this.boneNodes) {
      this.quats[bone] = this.boneNodes[bone].quaternion.clone();
    }
    this.dtSmooth = 1 / 60;
    this.gesture = null;
    this.talkEnergy = 0;
    this.weights = {};
    vrm.springBoneManager?.reset();
    vrm.update(0);
    this.frame();
    this.lookSmooth = { x: 0, y: this.headY || 1.3 };
    this.clock.getDelta();
  }

  setupBlush(vrm) {
    this.blushSprites = [];
    const headNode = vrm.humanoid.getRawBoneNode('head');
    if (!headNode) return;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 32, 4, 64, 32, 56);
    g.addColorStop(0, 'rgba(255, 95, 130, 0.72)');
    g.addColorStop(0.55, 'rgba(255, 120, 150, 0.32)');
    g.addColorStop(1, 'rgba(255, 120, 150, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = 'rgba(255, 75, 115, 0.45)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const x of [44, 60, 76]) {
      ctx.beginPath();
      ctx.moveTo(x - 4, 42);
      ctx.lineTo(x + 6, 22);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    const lEye = vrm.humanoid.getRawBoneNode('leftEye');
    const rEye = vrm.humanoid.getRawBoneNode('rightEye');
    const fwd = this.flip;
    for (const [eye, side] of [[lEye, -1], [rEye, 1]]) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
      const sp = new THREE.Sprite(mat);
      const pos = new THREE.Vector3(side * 0.036, 0.042, 0.085 * fwd);
      if (eye) {
        const w = new THREE.Vector3();
        eye.getWorldPosition(w);
        headNode.worldToLocal(w);
        pos.set(w.x, w.y - 0.022, w.z + 0.028 * fwd);
      }
      sp.position.copy(pos);
      sp.scale.set(0.044, 0.024, 1);
      sp.renderOrder = 10;
      headNode.add(sp);
      this.blushSprites.push(mat);
    }
  }

  setEmotion(name) { this.emotion = EMOTIONS[name] ? name : 'neutral'; }

  setProfile(who = {}) {
    this.archetype = who.id === 'yuki' ? 'energetic_tsundere' : 'gentle_heroine';
  }

  play(name) {
    const g = GESTURES[name];
    if (g && g[0]) {
      this.gestureSeed = Math.random() < 0.5 ? -1 : 1;
      this.gesture = { name, fn: g[1], length: g[0], t: 0 };
    }
  }

  express(name, value) {
    const candidates = EXPRESSION_ALIASES[name] || [name];
    for (const c of candidates) {
      const real = this.names?.[c];
      if (real) {
        this.vrm.expressionManager.setValue(real, value);
        return;
      }
    }
  }

  tick(rawDt) {
    const vrm = this.vrm;
    if (!vrm) return;
    // Haluskan dt agar physics springBone (rambut/rok) & rotasi tulang tidak stutter saat VSync tidak rata
    const clampedDt = Math.max(0.004, Math.min(rawDt, 0.035));
    this.dtSmooth = this.dtSmooth * 0.72 + clampedDt * 0.28;
    const dt = this.dtSmooth;
    this.time += dt;
    const t = this.time;

    // Pose: dasar + napas + goyang halus + gestur (ease-in 0.45s / ease-out 0.55s agar benar-benar mulus)
    let pose = {}, gestureWeight = 0;
    if (this.gesture) {
      this.gesture.t += dt;
      if (this.gesture.t >= this.gesture.length) {
        this.gesture = null;
      } else {
        const gt = this.gesture.t, len = this.gesture.length;
        const fadeIn = smoothstep(0, Math.min(0.45, len * 0.28), gt);
        const fadeOut = smoothstep(len, Math.max(0, len - Math.min(0.55, len * 0.34)), gt);
        gestureWeight = fadeIn * fadeOut;
        pose = this.gesture.fn(gt, this.gestureSeed);
      }
    }
    // Gerakan napas & ayunan tubuh organik (overlapping waves, bebas getar saat bicara)
    const speedMul = this.archetype === 'energetic_tsundere' ? 1.18 : 1.0;
    const breath = Math.sin(t * 1.55 * speedMul);
    const breathLag = Math.sin(t * 1.55 * speedMul - 0.55);
    const sway = Math.sin(t * 0.55 * speedMul);
    const swayLag = Math.sin(t * 0.55 * speedMul - 0.65);
    const swayHead = Math.sin(t * 0.55 * speedMul - 1.15);
    this.pointerSmooth.x = damp(this.pointerSmooth.x, this.pointer.x, 9, dt);
    this.pointerSmooth.y = damp(this.pointerSmooth.y, this.pointer.y, 9, dt);
    const px = this.pointerSmooth.x, py = this.pointerSmooth.y;

    const m = this.mouth();
    const open = Math.min(m.level, 1);
    // Amplop halus status bicara (0..1) agar kepala tidak bergetar mengikuti fluktuasi suku kata
    this.talkEnergy = damp(this.talkEnergy, open > 0.04 ? 1 : 0, 4.2, dt);
    const te = this.talkEnergy;

    // Pergeseran halus pinggul (weight shift + napas vertikal) agar karakter terlihat hidup
    const hipsNode = vrm.humanoid.getNormalizedBoneNode('hips');
    if (hipsNode && this.hipsRestPos) {
      const targetHipX = sway * 0.016 + px * 0.008;
      const cheerBounce = this.gesture ? Math.abs(Math.sin(t * 4.0)) * (this.emotion === 'happy' ? 0.010 : 0.004) : 0;
      const talkBounce = te * Math.sin(t * 2.2) * 0.004;
      const targetHipY = breath * 0.005 + cheerBounce + talkBounce - (this.emotion === 'sad' ? 0.012 : 0);
      this.hipsPosSmooth.x = damp(this.hipsPosSmooth.x, targetHipX, 5.5, dt);
      this.hipsPosSmooth.y = damp(this.hipsPosSmooth.y, targetHipY, 5.5, dt);
      hipsNode.position.set(
        this.hipsRestPos.x + this.hipsPosSmooth.x,
        this.hipsRestPos.y + this.hipsPosSmooth.y,
        this.hipsRestPos.z
      );
    }

    const idle = {
      hips: [0, Math.sin(t * 0.34 * speedMul) * 0.06, sway * 0.028],
      spine: [breath * 0.016 + py * 0.024, Math.sin(t * 0.40 * speedMul) * 0.024 + px * 0.05, -swayLag * 0.030],
      chest: [breathLag * 0.026 + py * 0.032, Math.sin(t * 0.40 * speedMul - 0.4) * 0.028 + px * 0.06, -swayHead * 0.016],
      leftShoulder: [0, 0, breathLag * 0.020],
      rightShoulder: [0, 0, -breathLag * 0.020],
      neck: [-py * 0.09, px * 0.16, swayHead * 0.018],
      head: [-py * 0.14 + Math.sin(t * 0.65 * speedMul) * 0.032, px * 0.24 + Math.sin(t * 0.42 * speedMul) * 0.05, swayHead * 0.048 - px * 0.05],
      leftUpperArm: [breathLag * 0.022, 0, breathLag * 0.028],
      rightUpperArm: [breathLag * 0.022, 0, -breathLag * 0.028],
      leftLowerArm: [0, -breathLag * 0.05 - Math.sin(t * 0.55) * 0.04, 0],
      rightLowerArm: [0, breathLag * 0.05 + Math.sin(t * 0.55) * 0.04, 0],
      leftHand: [0, 0, -breathLag * 0.05],
      rightHand: [0, 0, breathLag * 0.05],
    };
    if (te > 0.02) {
      // Gerakan kepala lambat & ekspresif, serta tangan maju ke depan badan saat bicara agar bebas clipping
      idle.head[0] += Math.sin(t * 2.1) * 0.028 * te;
      idle.head[2] += Math.sin(t * 1.35) * 0.035 * te;
      idle.chest[1] += Math.sin(t * 1.7) * 0.038 * te;
      if (!this.gesture) {
        const beatR = (0.5 + 0.5 * Math.sin(t * 2.2)) * te;
        const beatL = (0.5 + 0.5 * Math.sin(t * 1.6 + 1.9)) * te;
        idle.rightLowerArm[1] += 0.24 * te + beatR * 0.42;
        idle.leftLowerArm[1] -= 0.18 * te + beatL * 0.30;
        idle.rightUpperArm[0] -= (0.16 + beatR * 0.14) * te;
        idle.leftUpperArm[0] -= (0.12 + beatL * 0.10) * te;
        idle.rightUpperArm[2] -= 0.10 * te;
        idle.leftUpperArm[2] += 0.10 * te;
        idle.rightHand[2] += beatR * 0.16;
        idle.leftHand[2] -= beatL * 0.12;
      }
    }
    const emoTarget = EMOTION_BODY[this.emotion] || {};
    for (const bone in this.boneNodes) {
      const node = this.boneNodes[bone];
      const rest = REST[bone];
      const emoOff = emoTarget[bone] || [0, 0, 0];
      const emoCur = (this.emoBody[bone] = this.emoBody[bone] || [0, 0, 0]);
      for (let i = 0; i < 3; i++) emoCur[i] = damp(emoCur[i], emoOff[i], 5.0, dt);

      const targetPose = pose[bone];
      const emoScale = targetPose ? (1 - gestureWeight * 0.7) : 1;
      const baseX = targetPose
        ? rest[0] + emoCur[0] * emoScale + (targetPose[0] - rest[0]) * gestureWeight
        : rest[0] + emoCur[0];
      const baseY = targetPose
        ? rest[1] + emoCur[1] * emoScale + (targetPose[1] - rest[1]) * gestureWeight
        : rest[1] + emoCur[1];
      const baseZ = targetPose
        ? rest[2] + emoCur[2] * emoScale + (targetPose[2] - rest[2]) * gestureWeight
        : rest[2] + emoCur[2];

      const add = idle[bone] || [0, 0, 0];
      const idleScale = targetPose ? (1 - gestureWeight * 0.55) : 1;
      _e.set(
        (baseX + add[0] * idleScale) * this.flip,
        baseY + add[1] * idleScale,
        (baseZ + add[2] * idleScale) * this.flip,
        'XYZ'
      );
      _qTarget.setFromEuler(_e);

      const qCur = this.quats[bone] || (this.quats[bone] = node.quaternion.clone());
      const speed = (bone === 'hips' || bone === 'spine' || bone === 'chest') ? 6.5 : 8.5;
      const alpha = 1 - Math.exp(-speed * dt);
      qCur.slerp(_qTarget, alpha);
      node.quaternion.copy(qCur);
    }
    // Jari menekuk alami & berubah bentuk sesuai gestur (peace, love, cheer, idle)
    const fingerBreath = Math.sin(t * 1.55 - 0.5) * 0.035;
    const gName = this.gesture?.name || '';
    for (let i = 0; i < this.fingerBones.length; i++) {
      const fb = this.fingerBones[i];
      let targetCurl = fb.base + fingerBreath;
      if (gName === 'peace' && fb.side === 'right') {
        targetCurl = (fb.finger === 'Index' || fb.finger === 'Middle') ? 0.04 : 0.95;
      } else if (gName === 'love') {
        targetCurl = 0.48;
      } else if (gName === 'cheer') {
        targetCurl = 0.72;
      }
      fb.cur = damp(fb.cur, targetCurl, 14, dt);
      fb.node.rotation.z = fb.sign * fb.cur;
    }

    // Pipi merona (3D Blush) muncul halus saat shy / love / pout / happy
    let targetBlush = 0;
    if (this.emotion === 'shy') targetBlush = 0.88;
    else if (gName === 'love') targetBlush = 0.72;
    else if (this.emotion === 'pout') targetBlush = 0.46;
    else if (this.emotion === 'happy') targetBlush = 0.22;
    this.blushWeight = damp(this.blushWeight, targetBlush, 5.5, dt);
    for (let i = 0; i < this.blushSprites.length; i++) {
      this.blushSprites[i].opacity = this.blushWeight;
    }

    // Ekspresi berganti secara halus; saat bicara, kurangi senyum berlebih agar bentuk mulut lipsync jelas terbaca
    const target = EMOTIONS[this.emotion];
    for (const key of ['happy', 'sad', 'angry', 'surprised', 'relaxed']) {
      let desired = target[key] || 0;
      if (open > 0.05 && (key === 'happy' || key === 'surprised')) {
        desired *= Math.max(0.35, 1 - open * 0.55);
      }
      this.weights[key] = damp(this.weights[key] || 0, desired, 7.5, dt);
      this.express(key, this.weights[key]);
    }

    // Kedipan acak alami, kadang dua kali
    const b = this.blink;
    if (b.t < 0 && t > b.next) b.t = 0;
    let lid = 0;
    if (b.t >= 0) {
      b.t += dt;
      lid = Math.sin(Math.min(b.t / 0.15, 1) * Math.PI);
      if (b.t > 0.15) { b.t = -1; b.next = t + (Math.random() < 0.18 ? 0.13 : rand(1.8, 5.2)); }
    }
    this.express('blink', lid * (1 - Math.max(this.weights.happy || 0, this.weights.relaxed || 0) * 0.85));
    if (gName === 'peace') {
      this.express('blinkLeft', gestureWeight * 0.92);
    } else {
      this.express('blinkLeft', 0);
    }

    // Lip-sync responsif: fokus pada vokal utama sesuai spektrum suara agar bukaan mulut jelas & natural
    const midRatio = m.mid || 0;
    const brightRatio = m.bright || 0;
    const phase = Math.sin(t * 6.5);
    let targetAa = 0, targetIh = 0, targetOh = 0, targetOu = 0;
    if (open > 0.02) {
      if (brightRatio > 0.42) {
        targetIh = open * 0.72;
        targetAa = open * 0.28;
      } else if (midRatio > 0.45 && phase > 0.1) {
        targetOh = open * 0.78;
        targetAa = open * 0.22;
      } else if (phase < -0.35) {
        targetOu = open * 0.65;
        targetAa = open * 0.30;
      } else {
        targetAa = open * 0.92;
        targetOh = open * 0.12;
      }
    } else if (this.emotion === 'pout') {
      targetOu = 0.26;
    }
    this.mouthSmooth.aa = damp(this.mouthSmooth.aa, targetAa, 28, dt);
    this.mouthSmooth.ih = damp(this.mouthSmooth.ih, targetIh, 28, dt);
    this.mouthSmooth.oh = damp(this.mouthSmooth.oh, targetOh, 26, dt);
    this.mouthSmooth.ou = damp(this.mouthSmooth.ou, targetOu, 24, dt);
    this.express('aa', this.mouthSmooth.aa);
    this.express('ih', this.mouthSmooth.ih);
    this.express('oh', this.mouthSmooth.oh);
    this.express('ou', this.mouthSmooth.ou);
    this.express('ee', 0);

    // Mata mengikuti kursor & lirikan dengan transisi mulus
    if (t > this.saccade.next) this.saccade = { next: t + rand(0.9, 3.0), x: rand(-0.06, 0.06), y: rand(-0.035, 0.035) };
    const tx = this.pointer.x * 0.8 + this.saccade.x;
    const ty = (this.headY || 1.3) + this.pointer.y * 0.5 + this.saccade.y;
    this.lookSmooth.x = damp(this.lookSmooth.x, tx, 16, dt);
    this.lookSmooth.y = damp(this.lookSmooth.y, ty, 16, dt);
    this.lookTarget.position.set(this.lookSmooth.x, this.lookSmooth.y, 1.5);

    vrm.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // Apakah titik layar ini mengenai tubuh karakter?
  hit(x, y) {
    const gl = this.renderer.getContext();
    const ratio = this.renderer.getPixelRatio();
    gl.readPixels(Math.floor(x * ratio), Math.floor((innerHeight - y) * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._hitPx);
    return this._hitPx[3] > 20;
  }
}
