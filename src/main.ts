import './style.css';
import { App, MODES, err, type Mode } from './ui/app';
import { twinPanel } from './ui/panels/twin';
import { firePanel } from './ui/panels/fire';
import { comparePanel } from './ui/panels/compare';
import { signaturePanel } from './ui/panels/signatures';
import { detectionPanel } from './ui/panels/detection';
import { challengePanel } from './ui/panels/challenge';
import { learnPanel } from './ui/panels/learn';
import { datasetPanel } from './ui/panels/dataset';
import { methodsPanel } from './ui/panels/methods';
const route = (): Mode => { const h = location.hash.slice(1) as Mode; return MODES.some(m => m[0] === h) ? h : 'twin'; };
function start() {
  const a = new App(); a.mount(document.getElementById('app')!);
  a.panels = { twin: twinPanel(a), fire: firePanel(a), compare: comparePanel(a), signatures: signaturePanel(a), detection: detectionPanel(a), challenge: challengePanel(a), learn: learnPanel(a), dataset: datasetPanel(a), methods: methodsPanel(a) };
  a.newWorld(); a.setMode(route()); addEventListener('hashchange', () => { if (route() !== a.mode) a.setMode(route()); }); (window as any).agrotwin = a; (window as any).agrotwinReady = a.v.ready;
}
requestAnimationFrame(() => setTimeout(() => { try { start(); } catch (e) { const b = document.getElementById('boot'); if (b) b.append(document.createElement('br'), 'This browser could not start the 3D view. WebGL 2 is required.'); err(e); } }, 30));
