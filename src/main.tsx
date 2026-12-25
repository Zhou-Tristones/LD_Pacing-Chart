import { createRoot } from 'react-dom/client';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import App from './App';
import { applyTheme, loadTheme } from './theme';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('未找到 #root 容器');
const initialTheme = loadTheme();
applyTheme(initialTheme);
createRoot(container).render(<App initialTheme={initialTheme} />);
