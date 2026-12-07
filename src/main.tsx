import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installKeyboardSafe } from './lib/keyboardSafe';
import './styles.css';
import './wide/wide.css';
import './coach/coach.css';

installKeyboardSafe();

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
