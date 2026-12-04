import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent third-party Chrome extensions that try to overwrite the sandbox's
// getter-only window.fetch from bubbling uncaught errors into the lab UI.
window.addEventListener(
  'error',
  (event) => {
    const isExtensionScript =
      typeof event.filename === 'string' &&
      event.filename.startsWith('chrome-extension://');
    const isFetchGetterError =
      typeof event.message === 'string' &&
      event.message.includes('Cannot set property fetch');
    if (isExtensionScript && isFetchGetterError) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true
);

createRoot(document.getElementById('root')!).render(<App />);
