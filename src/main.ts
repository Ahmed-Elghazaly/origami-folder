import './styles.css';

import { App } from './app/App.ts';

const app = new App();
(window as unknown as { foldwise: App }).foldwise = app;
