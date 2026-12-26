// Routes for screens that later items build. Each item moves its route into its own screen file
// and deletes the entry here. The '*' route (not found) stays last.
import {html} from './util.js';
import {placeholderHtml} from './ui.js';
import {screen} from './router.js';

const LATER = [];
for (const l of LATER) {
  screen({path: l.path, tab: l.tab, title: l.title, render: () => placeholderHtml({title: l.title, what: l.what})});
}
screen({
  path: '*', title: 'Not found',
  render: () => html`<div class="wrap"><h1>This page does not exist</h1>
    <p class="lead">The link may be old. Home has everything that needs work today.</p>
    <div><a class="btn" href="#/home">Go to Home</a></div></div>`,
});
