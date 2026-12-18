import React from 'react';
import { createRoot } from 'react-dom/client';
import { installMobileBridge } from '../lib/mobile-bridge.mjs';
import { MobileApp } from './MobileApp.jsx';
import '@fontsource/lora/400.css';
import '@fontsource/lora/500.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/atkinson-hyperlegible/400.css';
import './mobile.css';

installMobileBridge();

const meta = document.querySelector('meta[name="viewport"]');
if (meta) meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
document.documentElement.dataset.ui = 'mobile';

createRoot(document.getElementById('root')).render(<MobileApp />);
