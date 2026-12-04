import './styles.css';
import { cleanShareCache } from './lib/files';
import { renderAbout } from './screens/about';
import { renderHome } from './screens/home';
import { renderTool } from './screens/tool';
import { toolById } from './tools';

const app = document.getElementById('app')!;
let cleanup: (() => void) | void;

function route() {
  cleanup?.();
  cleanup = undefined;
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, arg] = hash.split('/');
  app.replaceChildren();
  window.scrollTo(0, 0);
  if (name === 'tool' && arg && toolById(arg)) cleanup = renderTool(app, toolById(arg)!);
  else if (name === 'about') renderAbout(app);
  else cleanup = renderHome(app);
}

window.addEventListener('hashchange', route);
route();
cleanShareCache();

// Block accidental navigation away from the bundled app (defence in depth on
// top of the CSP): every link inside the app is a hash route.
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a');
  if (a && a.getAttribute('href') && !a.getAttribute('href')!.startsWith('#') && !a.hasAttribute('download')) e.preventDefault();
});
// Dropping a file outside a drop zone must not navigate the WebView to it.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
