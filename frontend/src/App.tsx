import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import iconsSprite from './assets/icons-sprite.html?raw';
import AuthPage from './pages/AuthPage';
import HomePage from './pages/HomePage';
import TemplatesPage from './pages/TemplatesPage';
import MyContentPage from './pages/MyContentPage';
import SharedPage from './pages/SharedPage';
import SettingsPage from './pages/SettingsPage';
import BoardPage from './pages/BoardPage';
import { BoardActionRoute, TemplateUseRoute } from './pages/LegacyActionRoutes';
import RequireAuth from './components/RequireAuth';

export default function App() {
  return (
    <BrowserRouter>
      <div dangerouslySetInnerHTML={{ __html: iconsSprite }} />
      <Routes>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<Navigate to="/auth?tab=signup" replace />} />
        <Route path="/home" element={<RequireAuth><HomePage /></RequireAuth>} />
        <Route path="/board/:boardId" element={<RequireAuth><BoardPage /></RequireAuth>} />
        <Route path="/boards/open/:boardId" element={<RequireAuth><BoardPage /></RequireAuth>} />
        <Route path="/boards/shared/open/:boardId" element={<RequireAuth><BoardPage /></RequireAuth>} />
        <Route path="/mainscreen" element={<RequireAuth><BoardPage /></RequireAuth>} />
        <Route path="/whiteboard" element={<RequireAuth><BoardPage /></RequireAuth>} />
        <Route path="/my-content" element={<RequireAuth><MyContentPage /></RequireAuth>} />
        <Route path="/mycontent" element={<Navigate to="/my-content" replace />} />
        <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="/templates" element={<RequireAuth><TemplatesPage /></RequireAuth>} />
        <Route path="/shared" element={<RequireAuth><SharedPage /></RequireAuth>} />
        <Route path="/templates/use/:key" element={<RequireAuth><TemplateUseRoute /></RequireAuth>} />
        <Route path="/boards/duplicate/:id" element={<RequireAuth><BoardActionRoute action="duplicate" /></RequireAuth>} />
        <Route path="/boards/delete/:id" element={<RequireAuth><BoardActionRoute action="delete" /></RequireAuth>} />
        <Route path="/boards/copy-shared/:id" element={<RequireAuth><BoardActionRoute action="copy-shared" /></RequireAuth>} />
        <Route path="/boards/leave/:id" element={<RequireAuth><BoardActionRoute action="leave" /></RequireAuth>} />
        <Route path="/boards/share/:id" element={<RequireAuth><BoardActionRoute action="share" /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/home" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
