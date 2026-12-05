import { VERSION, COMMIT } from './version';
import { mountVersionBadge } from './ui/versionBadge';

const app = document.getElementById('app');
if (!app) throw new Error('Missing #app element');

mountVersionBadge(app, VERSION, COMMIT);
