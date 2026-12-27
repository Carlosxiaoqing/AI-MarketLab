import {createRoot} from 'react-dom/client';
import { trackLab } from './services/labEvents';
import App from './App.tsx';
import './index.css';

trackLab("open", "home");
createRoot(document.getElementById('root')!).render(<App />);
