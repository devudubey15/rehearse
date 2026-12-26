// The app's entry point (index.html loads it as a module). The imports run in this order: the shared
// parts, then each feature's parts, then the screens (each registers its route); the not-found route stays last.
import * as C from './logic.js';
import './shared/util.js';
import './shared/api.js';
import './shared/ui.js';
import './shared/router.js';
import './shared/theme.js';
import './shared/shell.js';
import './features/notes/notes.js';
import './features/notes/chapters.js';
import './features/settings/ai-settings.js';
import './features/settings/settings-parts.js';
import './features/home/home-windows.js';
import './features/study/study-timer.js';
import './features/ai/ai.js';
import './features/interview/interview-art.js';
import './features/interview/live.js';
import './features/voice/voice.js';
import './features/coding/coding.js';
import './features/sql/sql.js';
import './features/handson/task.js';
import './features/answers/answers.screen.js';
import './features/explain/explain.screen.js';
import './features/fix/fix.screen.js';
import './features/home/home.screen.js';
import './features/interview/interview.screen.js';
import './features/prepare/prepare.screen.js';
import './features/reports/reports.screen.js';
import './features/revision/revision.screen.js';
import './features/settings/settings.screen.js';
import './features/study/study.screen.js';
import './shared/not-found.screen.js';
import {start} from './shared/shell.js';

// For the browser tests and the console: the pure functions, as before.
window.RehearseCore = C;
start();
