import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Keep the old key as a read-only fallback so existing users keep their theme.
const savedTheme =
  localStorage.getItem('webchat-dark') ?? localStorage.getItem('qq-dark');
if (savedTheme === '1') {
  document.documentElement.classList.add('dark');
}

createRoot(document.getElementById('root')).render(<App />);
