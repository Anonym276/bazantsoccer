// Zastaví veškerý zvuk (hudbu, SFX, WebAudio) když aplikace odejde do pozadí
// a po návratu obnoví jen to, co hrálo. Funguje v prohlížeči i v Capacitor (iOS/Android).
let installed = false;
const media = new Set<HTMLMediaElement>();
const ctxs = new Set<AudioContext>();
let resumeList: HTMLMediaElement[] = [];
let resumeCtx: AudioContext[] = [];
let hidden = false;

function onHide() {
  if (hidden) return;
  hidden = true;
  resumeList = [];
  media.forEach(m => { try { if (!m.paused && !m.ended) { resumeList.push(m); m.pause(); } } catch {} });
  resumeCtx = [];
  ctxs.forEach(c => { try { if (c.state === 'running') { resumeCtx.push(c); c.suspend(); } } catch {} });
  document.querySelectorAll('audio,video').forEach(m => { const e = m as HTMLMediaElement; try { if (!e.paused) { if (!resumeList.includes(e)) resumeList.push(e); e.pause(); } } catch {} });
}
function onShow() {
  if (!hidden) return;
  hidden = false;
  resumeCtx.forEach(c => { try { c.resume(); } catch {} });
  resumeList.forEach(m => { try { m.play().catch(() => {}); } catch {} });
  resumeList = []; resumeCtx = [];
}

export function installBackgroundAudioGuard() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const proto = HTMLMediaElement.prototype as any;
  const origPlay = proto.play;
  proto.play = function (this: HTMLMediaElement) {
    media.add(this);
    if (hidden) { return Promise.resolve(); } // v pozadí nic nespouštět
    return origPlay.apply(this, arguments as any);
  };

  for (const key of ['AudioContext', 'webkitAudioContext']) {
    const Orig = (window as any)[key];
    if (!Orig) continue;
    const Wrapped = function (this: any, ...args: any[]) {
      const c = new Orig(...args);
      ctxs.add(c);
      return c;
    } as any;
    Wrapped.prototype = Orig.prototype;
    (window as any)[key] = Wrapped;
  }

  const vis = () => (document.visibilityState === 'hidden' ? onHide() : onShow());
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', onShow);
  window.addEventListener('blur', () => { if (document.visibilityState === 'hidden') onHide(); });
  document.addEventListener('pause', onHide);
  document.addEventListener('resume', onShow);

}
