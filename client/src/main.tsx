import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// 开发期错误采集（浏览器控制台诊断用）
declare global {
  interface Window {
    __wcErrs: string[];
  }
}
window.__wcErrs = [];
window.addEventListener('error', (e) => window.__wcErrs.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__wcErrs.push('rejection: ' + String(e.reason)));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
