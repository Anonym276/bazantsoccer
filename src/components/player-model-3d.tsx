"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { PlayerCosmetics } from "@/lib/definitions";

/**
 * Malý 3D náhled hráče (stejný Mixamo model jako v zápase) pro menu:
 * H2H, Locker Room, Profil. Stojí v idle animaci, jemně se otáčí.
 */
function makeBackTex(num: string | number, name?: string) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!; g.clearRect(0, 0, 256, 256);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#0a0a0a';
  if (name) {
    const nm = String(name).trim().split(/\s+/).pop()!.toUpperCase().slice(0, 12);
    let fs = 44; g.font = `900 ${fs}px 'Arial Black',Arial,sans-serif`;
    while (g.measureText(nm).width > 228 && fs > 22) { fs -= 2; g.font = `900 ${fs}px 'Arial Black',Arial,sans-serif`; }
    g.fillText(nm, 128, 34);
  }
  const ns = String(num === '' || num == null ? '–' : num);
  g.font = `900 ${ns.length > 1 ? 150 : 170}px 'Arial Black',Arial,sans-serif`;
  g.fillText(ns, 128, 160);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

export function PlayerModel3D({ cosmetics, className, spin = true, seed = "me", yaw = 0.35, focus = "body", juggle = false, jerseyNumber, jerseyName, heightCm, draggable = false }: {
  cosmetics?: PlayerCosmetics; className?: string; spin?: boolean; seed?: string; yaw?: number; focus?: "body" | "feet" | "head" | "chest"; juggle?: boolean;
  jerseyNumber?: string | number; jerseyName?: string; heightCm?: number; draggable?: boolean;
}) {
  const pmRef = useRef<any>(null);
  const dragRef = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const focusRef = useRef(focus); focusRef.current = focus;
  const juggleRef = useRef(juggle); juggleRef.current = juggle;
  const camState = useRef<{ y: number; z: number; ly: number } | null>(null);
  const cosKey = JSON.stringify(cosmetics || {});
  useEffect(() => {
    const host = ref.current; if (!host) return;
    let alive = true; let raf = 0;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 4, 3); scene.add(key);
    const rim = new THREE.DirectionalLight(0x19d9d0, 1.4); rim.position.set(-3, 2, -2); scene.add(rim);
    const resize = () => {
      const w = host.clientWidth || 200, h = host.clientHeight || 300;
      renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    };
    resize(); const ro = new ResizeObserver(resize); ro.observe(host);
    let anim: any = null; let holder: THREE.Group | null = null;
    if (juggle) { renderer.domElement.style.opacity = '0'; renderer.domElement.style.transition = 'opacity .35s'; } // skryj, dokud není hotová žonglovací animace (žádné cukání z idle/otočení)
    // ── žonglování (Stall Soccerball): míč drží na nártu levé nohy a na konci jemně kopne do vzduchu ──
    let juggleReady = false; let jBall: THREE.Mesh | null = null; let jParent: THREE.Object3D | null = null;
    let jFoot: THREE.Object3D | null = null; let jToe: THREE.Object3D | null = null; let jDur = 3.5667;
    const JG = { G: new THREE.Vector3(17, 11, 17), R: 11, SCOOP0: 0.14, SCOOP1: 0.42, REL: 2.86, GRAV: 980 };
    const _va = new THREE.Vector3(), _vb = new THREE.Vector3();
    const makeJBallTex = () => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d')!;
      g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#16181c';
      const pent = (cx: number, cy: number, r: number, rot: number) => { g.beginPath(); for (let i = 0; i < 5; i++) { const a = rot + i * 2 * Math.PI / 5 - Math.PI / 2; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); g.fill(); };
      [24, 80, 136, 192, 248].forEach((x, i) => pent(x, 64, 14, i * 0.5)); [52, 108, 164, 220].forEach((x, i) => pent(x, 28, 11, i * 0.9)); [52, 108, 164, 220].forEach((x, i) => pent(x, 100, 11, i * 0.6));
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    const driveJuggleBall = (t: number) => {
      if (!jBall || !jParent || !jFoot || !jToe) return;
      holder?.updateMatrixWorld(true);
      jFoot.getWorldPosition(_va); jToe.getWorldPosition(_vb);
      _va.lerp(_vb, 0.95); jParent.worldToLocal(_va); _va.y += JG.R + 4; // nárt: střed mezi kotníkem a špičkou + poloměr míče
      const H = _va, G = JG.G;
      let spin = 0;
      if (t < JG.SCOOP0) { jBall.position.copy(G); }
      else if (t < JG.SCOOP1) {
        let k = (t - JG.SCOOP0) / (JG.SCOOP1 - JG.SCOOP0); k = k * k * (3 - 2 * k);
        jBall.position.lerpVectors(G, H, k); jBall.position.y += Math.sin(Math.PI * k) * 5; spin = k * 1.2;
      } else if (t < JG.REL) { jBall.position.copy(H); spin = 1.2; }
      else {
        // odkop: balistická dráha z nártu zpět na zem před nohu (dopad přesně na konci smyčky)
        const k = (t - JG.REL);
        if (!(jBall as any)._rel) { (jBall as any)._rel = H.clone(); }
        const R0 = (jBall as any)._rel as THREE.Vector3; const dt = Math.max(0.2, jDur - JG.REL);
        const vy = (JG.R - R0.y + 0.5 * JG.GRAV * dt * dt) / dt;
        const f = Math.min(1, k / dt);
        jBall.position.x = R0.x + (G.x - R0.x) * f; jBall.position.z = R0.z + (G.z - R0.z) * f;
        jBall.position.y = Math.max(JG.R, R0.y + vy * k - 0.5 * JG.GRAV * k * k); spin = 1.2 + k * 5;
      }
      if (t < JG.REL) (jBall as any)._rel = null;
      jBall.rotation.set(spin, spin * 0.3, 0);
    };
    (async () => {
      try {
        const ml: any = await import("@/match3d/mixamo-loader");
        const pa: any = await import("@/match3d/player-assets");
        await Promise.all([ml.loadMixamoAssets(), juggle ? ml.loadExtraClip('stallBall5') : null]);
        if (!alive) return;
        const pm = pa.createPlayerMesh({ team: "H", isGK: false, role: "ST", scene, isRef: false, data: { id: seed, heightCm }, cosmetics, awayCosmetics: undefined });
        holder = pm.group as THREE.Group;
        // normalizace výšky ~1.8 a vycentrování
        holder.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(holder);
        const size = box.getSize(new THREE.Vector3());
        const hcm = Number(heightCm); const tgtH = 1.8 * (hcm >= 120 && hcm <= 230 ? hcm / 180 : 1);
        const k = size.y > 0 ? tgtH / size.y : 1;
        const inner = new THREE.Group(); scene.remove(holder); inner.add(holder); scene.add(inner);
        inner.scale.setScalar(k);
        inner.position.y = -box.min.y * k;
        holder = inner;
        // (debug) console.log('[PM3D]', JSON.stringify({ size: size.toArray(), min: box.min.toArray(), k, visible: pm.group.visible, scale: pm.root.scale.toArray() }));
        anim = pm.anim; pmRef.current = pm;
        if (jerseyNumber !== undefined && pm.attachNumber) pm.attachNumber(makeBackTex(jerseyNumber, jerseyName));
        if (juggle) {
          // opakuj načtení klipu (první otevření po startu: sdílená cache/síť ještě nemusí být hotová)
          for (let tr = 0; tr < 40 && alive && !ml.getClip('stallBall5'); tr++) { await ml.loadExtraClip('stallBall5'); if (!ml.getClip('stallBall5')) await new Promise(r => setTimeout(r, 600)); }
          if (!alive) return;
          jFoot = ml.findBone(pm.group, ml.BONES.leftFoot); jToe = ml.findBone(pm.group, ml.BONES.leftToeBase);
          // rodič míče = kořen postavy (přímé dítě pm.group), NE kost – kosti se animují a míč by se s nimi hýbal
          let top: THREE.Object3D | null = jFoot; while (top && top.parent && top.parent !== pm.group) top = top.parent;
          const clip = ml.getClip('stallBall5');
          if (clip && jFoot && jToe && top && top.parent === pm.group) {
            jParent = top; jDur = clip.duration;
            jBall = new THREE.Mesh(new THREE.SphereGeometry(JG.R, 24, 16), new THREE.MeshStandardMaterial({ map: makeJBallTex(), roughness: 0.5, metalness: 0.05 }));
            jBall.position.copy(JG.G); top.add(jBall); juggleReady = true;
            anim.playBase('stallBall5', {}); anim.update(0.001);
          }
          renderer.domElement.style.opacity = '1';
        }
      } catch (e) { console.error('[PM3D] fail', e); renderer.domElement.style.opacity = '1'; }
    })();
    const clock = new THREE.Clock();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const dt = clock.getDelta();
      if (anim) {
        try {
          anim.update(dt);
          if (juggleReady) {
            anim.playBase('stallBall5', {});
            const ac = anim.getActiveClip?.();
            if (ac && ac.key === 'stallBall5') driveJuggleBall(ac.time);
          } else anim.playBase('idleStand', {});
        } catch { /* clip ještě není načtený */ }
      }
      {
        const F = focusRef.current;
        const tgt = F === "feet" ? { y: 0.35, z: 1.9, ly: 0.18 } : F === "head" ? { y: 1.6, z: 2.4, ly: 1.62 } : F === "chest" ? { y: 1.25, z: 2.8, ly: 1.2 } : (juggleRef.current ? { y: 0.95, z: 3.9, ly: 0.88 } : { y: 1.0, z: 4.6, ly: 0.92 });
        if (!camState.current) camState.current = { ...tgt };
        const cs = camState.current, k = 1 - Math.exp(-6 * dt);
        cs.y += (tgt.y - cs.y) * k; cs.z += (tgt.z - cs.z) * k; cs.ly += (tgt.ly - cs.ly) * k;
        cam.position.set(0, cs.y, cs.z); cam.lookAt(0, cs.ly, 0);
      }
      if (holder) holder.rotation.y = (spin ? yaw + Math.sin(clock.elapsedTime * 0.5) * 0.35 : yaw) + dragRef.current;
      renderer.render(scene, cam);
    };
    loop();
    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect();
      renderer.dispose(); renderer.domElement.remove();
    };
  }, [cosKey, seed, spin, yaw, juggle, heightCm]);
  useEffect(() => {
    const pm = pmRef.current;
    if (pm?.attachNumber && jerseyNumber !== undefined) pm.attachNumber(makeBackTex(jerseyNumber, jerseyName));
  }, [jerseyNumber, jerseyName]);
  useEffect(() => {
    if (!draggable) return;
    const host = ref.current; if (!host) return;
    let down = false, lx = 0;
    const pd = (e: PointerEvent) => { down = true; lx = e.clientX; try { host.setPointerCapture(e.pointerId); } catch {} };
    const pmv = (e: PointerEvent) => { if (!down) return; dragRef.current += (e.clientX - lx) * 0.012; lx = e.clientX; };
    const pu = () => { down = false; };
    host.addEventListener('pointerdown', pd); host.addEventListener('pointermove', pmv); host.addEventListener('pointerup', pu); host.addEventListener('pointercancel', pu);
    return () => { host.removeEventListener('pointerdown', pd); host.removeEventListener('pointermove', pmv); host.removeEventListener('pointerup', pu); host.removeEventListener('pointercancel', pu); };
  }, [draggable]);
  return <div ref={ref} className={className} />;
}
