import { createRoot } from 'react-dom/client';
import App from './App';
import './lib/api';
import { installSpaNavigation } from './lib/spaNav';

installSpaNavigation();

const container = document.getElementById('root');
if (container) {
  // No StrictMode: the whiteboard modules hold global DOM state and must initialize once.
  createRoot(container).render(<App />);
}
