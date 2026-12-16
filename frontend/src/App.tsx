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

export default function App() {
  return (
    <BrowserRouter>
      <div dangerouslySetInnerHTML={{ __html: iconsSprite }} />
      <Routes>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<Navigate to="/auth?tab=signup" replace />} />
        <Route path="/home" element={<HomePage />} />
        <Route path="/board/:boardId" element={<BoardPage />} />
        <Route path="/boards/open/:boardId" element={<BoardPage />} />
        <Route path="/boards/shared/open/:boardId" element={<BoardPage />} />
        <Route path="/mainscreen" element={<BoardPage />} />
        <Route path="/whiteboard" element={<BoardPage />} />
        <Route path="/my-content" element={<MyContentPage />} />
        <Route path="/mycontent" element={<Navigate to="/my-content" replace />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/templates" element={<TemplatesPage />} />
        <Route path="/shared" element={<SharedPage />} />
        <Route path="/templates/use/:key" element={<TemplateUseRoute />} />
        <Route path="/boards/duplicate/:id" element={<BoardActionRoute action="duplicate" />} />
        <Route path="/boards/delete/:id" element={<BoardActionRoute action="delete" />} />
        <Route path="/boards/copy-shared/:id" element={<BoardActionRoute action="copy-shared" />} />
        <Route path="/boards/leave/:id" element={<BoardActionRoute action="leave" />} />
        <Route path="/boards/share/:id" element={<BoardActionRoute action="share" />} />
        <Route path="*" element={<Navigate to="/home" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
