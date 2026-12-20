import { mount } from 'svelte';

import App from './App.svelte';
import { bootObservability } from './lib/observability/boot';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/newsreader/latin-600.css';
import './style.css';

bootObservability();
mount(App, { target: document.getElementById('app')! });
