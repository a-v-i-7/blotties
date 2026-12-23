import { createRoot } from 'react-dom/client';
import '@fontsource/bagel-fat-one/latin.css';
import '@fontsource/bagel-fat-one/latin-ext.css';
import '@fontsource-variable/figtree/index.css';
import './ui/style.css';
import { App } from './ui/App.tsx';
import { Oops } from './ui/Oops.tsx';
import { watchViewport } from './ui/platform.ts';

watchViewport();
createRoot(document.getElementById('root')!).render(<Oops><App /></Oops>);
