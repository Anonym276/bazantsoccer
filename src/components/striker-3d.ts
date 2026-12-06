import * as THREE from 'three';

/**
 * Vrstva 3D hráčů (stejný Mixamo model jako v zápase) pro minihru Útočník / tréninkové přímáky.
 * Kamera odpovídá 2D projekci hry: stojí za míčem ve výšce camH a dívá se do brány.
 * Herní souřadnice (x doprava, y nahoru, z do brány) se mapují na three jako (x, y, -z).
 */
export interface Stage3DState {
  W: number; H: number; F: number; HOR: number;
  wallX: number[]; wallZ: number; wallH: number;
  goalZ: number; goalX?: number; net?: { amp: number; x: number; y: number; wob: number } | null; hideKeeper?: boolean; keeperX: number; keeperLean: number; keeperLift: number; keeperAct?: '' | 'dive' | 'catch' | 'dive2'; kickId?: number;
  ball: { x: number; y: number; z: number } | null; ballSpin: number;
}

type Actor = { group: THREE.Group; anim: any; scale: number };

export class Stage3D {
  canvas: HTMLCanvasElement;
  ready = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  private wall: Actor[] = [];
  private keeper: Actor | null = null;
  private striker: Actor | null = null;
  private lastKick = 0;
  private userCos: any;
  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private camH: number; private zc: number;
  private disposed = false;
  private goalGroup = new THREE.Group();
  private backNet: THREE.LineSegments | null = null;
  private backBase: Float32Array | null = null;
  private backDirty = false;
  private builtD = -1;

  constructor(camH: number, zc: number, userCosmetics?: any) {
    this.camH = camH; this.zc = zc; this.userCos = userCosmetics;
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a4a30, 1.7));
    const key = new THREE.DirectionalLight(0xffffff, 2.1); key.position.set(-3, 8, 6); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 0.9); rim.position.set(4, 3, -8); this.scene.add(rim);
    // míč
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const g = c.getContext('2d')!; g.fillStyle = '#f6f6f6'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#14161c';
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const cx = (i + (j % 2) * 0.5) * 32 + 16, cy = 22 + j * 42; g.beginPath();
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 1.2566; const x = cx + Math.cos(a) * 11, y = cy + Math.sin(a) * 11; k ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
    this.ballMesh.visible = false; this.scene.add(this.ballMesh);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2; this.ballShadow.visible = false; this.scene.add(this.ballShadow);
  }

  /** brána: tyče, břevno a síť s hloubkou (záda se prohýbají podle dopadu míče) */
  private buildGoal(D: number) {
    const W = 7.32, H = 2.44, ND = 2.2;
    this.scene.remove(this.goalGroup);
    this.goalGroup.traverse((o: any) => { o.geometry?.dispose?.(); });
    this.goalGroup = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const mk = (g: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0) => { const m = new THREE.Mesh(g, white); m.position.set(x, y, z); m.rotation.z = rz; this.goalGroup.add(m); };
    mk(new THREE.CylinderGeometry(0.06, 0.06, H, 10), -W / 2, H / 2, 0);
    mk(new THREE.CylinderGeometry(0.06, 0.06, H, 10), W / 2, H / 2, 0);
    mk(new THREE.CylinderGeometry(0.06, 0.06, W + 0.12, 10), 0, H, 0, Math.PI / 2);
    const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 });
    const grid = (nx: number, ny: number, pos: (i: number, j: number) => [number, number, number]) => {
      const v: number[] = []; const idx: number[] = [];
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push(...pos(i / nx, j / ny));
      const id = (i: number, j: number) => j * (nx + 1) + i;
      for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) idx.push(id(i, j), id(i + 1, j));
      for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) idx.push(id(i, j), id(i, j + 1));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3)); g.setIndex(idx);
      return new THREE.LineSegments(g, mat);
    };
    // záda (mírně šikmá dolů-dozadu není nutná – rovná)
    this.backNet = grid(30, 12, (u, w) => [-W / 2 + W * u, H * w, -ND]);
    this.backBase = (this.backNet.geometry.getAttribute('position').array as Float32Array).slice();
    this.goalGroup.add(this.backNet);
    this.goalGroup.add(grid(8, 12, (u, w) => [-W / 2, H * w * (1 - 0.0), -ND * u]));
    this.goalGroup.add(grid(8, 12, (u, w) => [W / 2, H * w, -ND * u]));
    this.goalGroup.add(grid(30, 8, (u, w) => [-W / 2 + W * u, H, -ND * w]));
    // plné průhledné plochy sítě + zadní rám -> je jasně vidět, že brána má hloubku
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xcfd8e8, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    const sideL = new THREE.Mesh(new THREE.PlaneGeometry(ND, H), panelMat); sideL.rotation.y = Math.PI / 2; sideL.position.set(-W / 2, H / 2, -ND / 2);
    const sideR = sideL.clone(); sideR.position.x = W / 2;
    const topP = new THREE.Mesh(new THREE.PlaneGeometry(W, ND), panelMat); topP.rotation.x = Math.PI / 2; topP.position.set(0, H, -ND / 2);
    const backP = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0x0b1226, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    backP.position.set(0, H / 2, -ND - 0.01);
    this.goalGroup.add(sideL, sideR, topP, backP);
    const thin = new THREE.CylinderGeometry(0.03, 0.03, H, 8), thinX = new THREE.CylinderGeometry(0.03, 0.03, W, 8), thinZ = new THREE.CylinderGeometry(0.03, 0.03, ND, 8);
    for (const x of [-W / 2, W / 2]) { mk(thin, x, H / 2, -ND); const m = new THREE.Mesh(thinZ, white); m.rotation.x = Math.PI / 2; m.position.set(x, H, -ND / 2); this.goalGroup.add(m); const g = m.clone(); g.position.y = 0.02; this.goalGroup.add(g); }
    mk(thinX, 0, H, -ND, Math.PI / 2); mk(thinX, 0, 0.02, -ND, Math.PI / 2);
    this.scene.add(this.goalGroup);
    this.builtD = D;
  }

  async init(wallCount: number) {
    const ml: any = await import('@/match3d/mixamo-loader');
    const pa: any = await import('@/match3d/player-assets');
    await ml.loadMixamoAssets();
    if (this.disposed) return;
    const make = (isGK: boolean, i: number, mine = false): Actor => {
      const pm = pa.createPlayerMesh({
        team: mine ? 'H' : 'A', isGK, role: isGK ? 'GK' : (mine ? 'FW' : 'DF'), scene: this.scene, isRef: false, data: { id: (isGK ? 'gk' : mine ? 'me' : 'w') + i },
        cosmetics: mine ? this.userCos : undefined, awayCosmetics: { shirtColor: '#c8102e', pantsColor: '#f4f4f4' },
      });
      const holder = pm.group as THREE.Group; holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder); const size = box.getSize(new THREE.Vector3());
      const k = size.y > 0 ? 1 / size.y : 1; // jednotková výška → škáluje se při update
      const inner = new THREE.Group(); this.scene.remove(holder); inner.add(holder); this.scene.add(inner);
      holder.position.y = -box.min.y; // nohy na zem v lokálním prostoru
      inner.visible = false;
      return { group: inner, anim: pm.anim, scale: k };
    };
    for (let i = 0; i < wallCount; i++) this.wall.push(make(false, i));
    this.keeper = make(true, 0);
    this.striker = make(false, 99, true);
    this.ready = true;
  }

  private lastAct = '';
  private tickAnim(a: Actor, dt: number, key: string) {
    try { a.anim.update(dt); a.anim.playBase(key, {}); } catch { /* clip se ještě nenačetl */ }
  }

  update(dt: number, s: Stage3DState) {
    const { W, H, F, HOR } = s;
    const r = this.renderer;
    if (this.canvas.width !== Math.round(W * r.getPixelRatio()) || this.canvas.height !== Math.round(H * r.getPixelRatio())) {
      r.setSize(W, H, false); this.canvas.style.width = W + 'px'; this.canvas.style.height = H + 'px';
    }
    const Hf = H + 2 * Math.abs(H / 2 - HOR);
    this.cam.fov = (2 * Math.atan(Hf / (2 * F)) * 180) / Math.PI;
    this.cam.aspect = W / Hf;
    this.cam.setViewOffset(W, Hf, 0, Hf / 2 - HOR, W, H);
    this.cam.position.set(0, this.camH, this.zc);
    this.cam.lookAt(0, this.camH, -100);
    this.cam.updateProjectionMatrix();

    if (this.builtD !== s.goalZ) this.buildGoal(s.goalZ);
    this.goalGroup.position.set(s.goalX || 0, 0, -s.goalZ);
    if (this.backNet && this.backBase) {
      const n = s.net; const arr = this.backNet.geometry.getAttribute('position') as THREE.BufferAttribute;
      if (n && n.amp > 0.003) {
        const amp = n.amp * (1 + 0.25 * Math.cos(n.wob * 16));
        for (let i = 0; i < arr.count; i++) {
          const bx = this.backBase[i * 3], by = this.backBase[i * 3 + 1];
          const d2 = (bx - n.x) * (bx - n.x) + (by - n.y) * (by - n.y);
          arr.setZ(i, this.backBase[i * 3 + 2] - amp * Math.exp(-d2 / (2 * 0.6 * 0.6)));
        }
        arr.needsUpdate = true; this.backDirty = true;
      } else if (this.backDirty) {
        for (let i = 0; i < arr.count; i++) arr.setZ(i, this.backBase[i * 3 + 2]);
        arr.needsUpdate = true; this.backDirty = false;
      }
    }
    this.wall.forEach((a, i) => {
      const x = s.wallX[i];
      if (x === undefined) { a.group.visible = false; return; }
      a.group.visible = true;
      const h = s.wallH + (i % 2 ? 0.03 : -0.02);
      a.group.scale.setScalar(a.scale * h);
      a.group.position.set(x, 0, -s.wallZ);
      a.group.rotation.y = 0;
      this.tickAnim(a, dt, 'idleStand');
    });
    if (this.keeper) {
      const k = this.keeper; k.group.visible = !s.hideKeeper;
      k.group.scale.setScalar(k.scale * 1.88);
      k.group.position.set(s.keeperX, s.keeperLift, -s.goalZ);
      k.group.rotation.y = 0; k.group.rotation.z = -s.keeperLean;
      const act = s.keeperAct || '';
      if (act !== this.lastAct) {
        this.lastAct = act;
        try {
          if (act === 'dive') k.anim.playAction('gkDive', { duration: 0.6 });
          else if (act === 'dive2') k.anim.playAction('gkDive2', { duration: 0.6 });
          else if (act === 'catch') k.anim.playAction('gkCatch', { duration: 0.4 });
        } catch { /* clip ještě není */ }
      }
      this.tickAnim(k, dt, 'gkIdle');
    }
    if (this.striker) {
      const a = this.striker;
      a.group.visible = true;
      a.group.scale.setScalar(a.scale * 1.85);
      a.group.position.set(-0.7, 0, 1.1);   // za míčem, mírně vlevo (vidíš do brány)
      a.group.rotation.y = Math.PI;         // čelem k bráně
      if ((s.kickId || 0) !== this.lastKick) {
        this.lastKick = s.kickId || 0;
        try {
          const keys = ['shootInPlace', 'rrShootPower', 'rrShootPen1'];
          const ml: any = (this as any)._ml;
          a.anim.playAction(keys[0], { timeScale: 1.25, force: true });
        } catch { /* clip ještě není */ }
      }
      this.tickAnim(a, dt, 'idleStand');
    }
    if (s.ball) {
      const b = s.ball; this.ballMesh.visible = true; this.ballShadow.visible = true;
      this.ballMesh.position.set(b.x, Math.max(0.11, b.y), -b.z);
      this.ballMesh.rotation.x = -s.ballSpin * 9; this.ballMesh.rotation.z = s.ballSpin * 3;
      this.ballShadow.position.set(b.x, 0.012, -b.z);
    } else { this.ballMesh.visible = false; this.ballShadow.visible = false; }
    r.render(this.scene, this.cam);
  }

  dispose() { this.disposed = true; try { this.renderer.dispose(); } catch { /* */ } this.canvas.remove(); }
}
