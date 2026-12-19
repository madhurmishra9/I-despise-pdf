import './styles.css';
import { applySettings, settings } from './lib/settings';
import { confirmDialog } from './lib/dom';
import { cleanShareCache } from './lib/files';
import { hasUnsavedWork, setLeaveGuard } from './lib/nav';
import { renderAbout } from './screens/about';
import { renderHome } from './screens/home';
import { renderSettings } from './screens/settings';
import { renderLive, renderWidget } from './screens/live';
import { renderTool } from './screens/tool';
import { TOOLS, toolById } from './tools';

applySettings();

const app = document.getElementById('app')!;
let cleanup: (() => void) | void;
let currentHash = location.hash;
let skipGuard = false;

function route() {
  cleanup?.();
  cleanup = undefined;
  setLeaveGuard(null);
  currentHash = location.hash;
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, arg] = hash.split('/');
  app.replaceChildren();
  window.scrollTo(0, 0);
  const tool = name === 'tool' && arg ? toolById(arg) : undefined;
  if (tool) {
    document.title = `${tool.name} · I-despise-pdf`;
    cleanup = tool.kind === 'live' ? renderLive(app, tool) : tool.kind === 'widget' ? renderWidget(app, tool) : renderTool(app, tool);
    return;
  }
  document.title = 'I-despise-pdf';
  if (name === 'about') renderAbout(app);
  else if (name === 'settings') renderSettings(app);
  else cleanup = renderHome(app);
}

window.addEventListener('hashchange', async () => {
  if (!skipGuard && settings().confirmLeave && hasUnsavedWork()) {
    const target = location.hash;
    // Stay put while asking; pushState does not fire another hashchange.
    history.pushState(null, '', currentHash || '#/');
    if (!(await confirmDialog('Leave without saving? Your changes will be lost.'))) return;
    skipGuard = true;
    location.hash = target;
    return;
  }
  skipGuard = false;
  route();
});
route();
cleanShareCache();
// The per-tool test runner enumerates every tool through this hook.
if ((window as any).__idpTest) (window as any).__idpTools = TOOLS.map((t) => ({ id: t.id, name: t.name, kind: t.kind ?? 'file', section: 'section' in t ? t.section : 'pdf' }));

// Block accidental navigation away from the bundled app (defence in depth on
// top of the CSP): every link inside the app is a hash route.
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a');
  if (a && a.getAttribute('href') && !a.getAttribute('href')!.startsWith('#') && !a.hasAttribute('download')) e.preventDefault();
});
// Dropping a file outside a drop zone must not navigate the WebView to it.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
