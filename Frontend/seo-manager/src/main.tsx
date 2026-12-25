import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { BASE } from './lib/api';
import './index.css';
const saved = localStorage.getItem('theme'), dark = matchMedia('(prefers-color-scheme: dark)');
document.documentElement.dataset.theme = saved ?? (dark.matches ? 'dark' : 'light');
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter basename={BASE || '/'}><App /></BrowserRouter></StrictMode>);
