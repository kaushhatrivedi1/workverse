import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/instrument-serif';
import '@fontsource/instrument-serif/400-italic.css';
import './styles.css';
import App from './App.jsx';
createRoot(document.getElementById('root')).render(<App />);

// warm the caches for the people and scanned furniture while the tower intro plays, so opening a floor never stalls
import('./scene/humans.js').then(m => m.loadHumans());
import('./scene/Models.jsx').then(m => m.preloadModels());
