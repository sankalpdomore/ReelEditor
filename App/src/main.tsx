import { createRoot } from 'react-dom/client';
import './styles.css';
import './captionFonts.css';
import { App } from './App';
import { TipLayer } from './ui/Tooltip';

createRoot(document.getElementById('root')!).render(<><App /><TipLayer /></>);
