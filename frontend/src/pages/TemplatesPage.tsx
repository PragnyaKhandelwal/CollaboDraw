import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import { escapeHtml, fetchAuthMe, initialsOf } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';
import { NotificationBell } from '../whiteboard/notificationBell';

function planOf(t: any) {
  return String(t.plan || 'FREE').toUpperCase() === 'PRO' ? 'PRO' : 'FREE';
}
function iconOf(t: any) {
  return /^[a-z-]+$/.test(t.icon || '') ? t.icon : 'file-text';
}

export default function TemplatesPage() {
  usePageStyles(['templates']);
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [totalTemplates, setTotalTemplates] = useState(0);
  const [user, setUser] = useState<any>(null);
  const [mode, setMode] = useState<{ type: 'filter' | 'search'; value: string }>({ type: 'filter', value: 'all' });
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    document.title = 'CollaboDraw - Templates';
    NotificationBell.init('templatesNotifBtn', 'templatesNotifDropdown', 'templatesNotifList', 'templatesNotifBadge');
    let active = true;
    fetchAuthMe()
      .then((me) => {
        if (!active) return;
        if (!me.authenticated) {
          navigate('/auth', { replace: true });
          return;
        }
        setUser(me.user);
      })
      .catch(() => {});
    fetch('/api/templates', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.templates) setTemplates(data.templates);
        if (data.categories) setCategories(data.categories);
        if (typeof data.totalTemplates === 'number') setTotalTemplates(data.totalTemplates);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const matchesSearch = (t: any, term: string) => {
    const q = (term || '').toLowerCase();
    return (
      String(t.name || '').toLowerCase().includes(q) || String(t.description || '').toLowerCase().includes(q)
    );
  };
  const matchesCategory = (t: any, category: string) => {
    const target = (category || '').toLowerCase();
    if (target === 'all') return true;
    const cardCategory = String(t.category || '').toLowerCase();
    const featured = String(t.featured).toLowerCase() === 'true';
    return target === 'popular' ? featured || cardCategory === 'popular' : cardCategory === target;
  };
  const isVisible = (t: any) => {
    if (mode.type === 'search') return matchesSearch(t, mode.value);
    return matchesCategory(t, mode.value);
  };

  const topTemplates = useMemo(() => templates.slice(0, 4), [templates]);
  const featuredVisible = topTemplates.some((t) => isVisible(t));

  const useTemplate = (key: string) => {
    window.location.href = '/templates/use/' + encodeURIComponent(key);
  };

  const previewTemplate = async (templateId: string) => {
    try {
      const res = await fetch('/api/templates/preview/' + encodeURIComponent(templateId), { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || 'Failed to load preview');
        return;
      }
      const modal = document.createElement('div');
      modal.style.cssText =
        'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:10000;';
      modal.innerHTML = `
        <div style="width:min(920px,92vw);background:var(--white,#fff);color:var(--text-dark,#1f2937);border-radius:14px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.35)">
          <div style="padding:14px 16px;border-bottom:1px solid var(--border,#e5e7eb);display:flex;justify-content:space-between;align-items:center">
            <strong>${escapeHtml(data.title || 'Template Preview')}</strong>
            <button id="tplPreviewClose" style="border:none;background:var(--light-gray,#f3f4f6);color:inherit;border-radius:8px;padding:6px 10px;cursor:pointer">Close</button>
          </div>
          <div style="padding:16px;max-height:68vh;overflow:auto;background:var(--light-gray,#f8fafc)">
            <div style="position:relative;min-height:420px;border:1px solid var(--border,#e5e7eb);border-radius:10px;background:#fff;padding:12px" id="tplPreviewCanvas">${data.elements || '<em>Blank template</em>'}</div>
            <div style="margin-top:12px;color:var(--gray,#6b7280);font-size:13px">${escapeHtml(data.description || '')}</div>
          </div>
          <div style="padding:12px 16px;border-top:1px solid var(--border,#e5e7eb);display:flex;justify-content:flex-end;gap:8px">
            <button id="tplPreviewUse" style="background:#20b97c;color:#fff;border:none;border-radius:8px;padding:8px 12px;cursor:pointer">Use Template</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      const close = () => modal.remove();
      modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
      });
      modal.querySelector('#tplPreviewClose')!.addEventListener('click', close);
      modal.querySelector('#tplPreviewUse')!.addEventListener('click', () => {
        close();
        useTemplate(templateId);
      });
    } catch (_) {
      alert('Failed to load preview');
    }
  };

  const renderCard = (t: any, featuredCard: boolean) => {
    const plan = planOf(t);
    const visible = isVisible(t);
    return (
      <div
        className={'template-card' + (featuredCard ? ' featured' : '')}
        key={(featuredCard ? 'f-' : 'a-') + t.templateKey}
        data-category={t.category}
        data-featured={String(t.featured)}
        data-key={t.templateKey}
        style={{ display: visible ? 'block' : 'none' }}
        onClick={() => useTemplate(t.templateKey)}
      >
        <div className="template-icon">
          <svg className="icon" aria-hidden="true">
            <use href={`#icon-${iconOf(t)}`}></use>
          </svg>
        </div>
        <h3 className="template-title">{t.name}</h3>
        <p className="template-description">{t.description}</p>
        <div className="template-meta">
          <div className="template-usage">
            <svg className="icon" aria-hidden="true">
              <use href="#icon-users"></use>
            </svg>
            <span>{t.usageCount ?? 0} uses</span>
          </div>
          <div className={'template-badge ' + (plan === 'PRO' ? 'badge-pro' : 'badge-free')}>
            {plan === 'PRO' ? 'Pro' : 'Free'}
          </div>
        </div>
        {!featuredCard && (
          <div style={{ fontSize: '11px', color: '#6b7280', marginBottom: '10px' }}>
            API:{' '}
            <a
              href={`/api/templates/content/${t.templateKey}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: '#0e7e58', textDecoration: 'none' }}
              onClick={(e) => e.stopPropagation()}
            >
              /api/templates/content/<span>{t.templateKey}</span>
            </a>
          </div>
        )}
        {!featuredCard && (
          <div className="template-actions">
            <button
              className="template-btn btn-primary"
              onClick={(e) => {
                e.stopPropagation();
                useTemplate(t.templateKey);
              }}
            >
              Use Template
            </button>
            <button
              className="template-btn btn-secondary"
              onClick={(e) => {
                e.stopPropagation();
                previewTemplate(t.templateKey);
              }}
            >
              Preview
            </button>
          </div>
        )}
        {featuredCard ? (
          <div className="featured-badge">Popular</div>
        ) : t.featured ? (
          <div className="featured-badge">Featured</div>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <Sidebar active="templates" />
      <div className="main-content" role="main">
        <header className="header">
          <div className="header-left">
            <h1 className="page-title">Templates</h1>
          </div>
          <div className="search-bar">
            <span className="search-icon">
              <svg className="icon" aria-hidden="true">
                <use href="#icon-search"></use>
              </svg>
            </span>
            <input
              type="text"
              className="search-input"
              placeholder="Search templates..."
              value={searchText}
              onChange={(e) => {
                const value = e.target.value;
                setSearchText(value);
                setMode({ type: 'search', value: value.toLowerCase() });
              }}
            />
          </div>
          <div className="header-right">
            <button className="notification-btn" id="templatesNotifBtn" style={{ position: 'relative' }}>
              <svg className="icon" style={{ width: '18px', height: '18px' }} aria-hidden="true">
                <use href="#icon-bell"></use>
              </svg>
              <span
                id="templatesNotifBadge"
                style={{
                  display: 'none',
                  position: 'absolute',
                  top: '2px',
                  right: '2px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: '#ef4444',
                }}
              ></span>
            </button>
            <div
              id="templatesNotifDropdown"
              style={{
                display: 'none',
                position: 'absolute',
                top: '70px',
                right: '32px',
                background: 'var(--white,#ffffff)',
                color: 'var(--text-dark,#111827)',
                border: '1px solid var(--border,#e5e7eb)',
                borderRadius: '8px',
                boxShadow: '0 10px 15px -3px rgba(0,0,0,0.3)',
                width: '280px',
                maxHeight: '360px',
                overflowY: 'auto',
                zIndex: 50,
              }}
            >
              <div style={{ padding: '12px 16px', fontWeight: 600, borderBottom: '1px solid var(--border,#f3f4f6)' }}>
                Notifications
              </div>
              <div id="templatesNotifList"></div>
            </div>
            <div className="avatar" onClick={() => (window.location.href = '/settings')}>
              {user ? initialsOf(user.username) : 'JD'}
            </div>
          </div>
        </header>

        <main className="templates-content">
          <nav className="breadcrumb">
            <a href="/home">Home</a>
            <span>›</span>
            <span>Templates</span>
          </nav>

          <div className="hero-section">
            <h1>Choose a Template</h1>
            <p>Start with professionally designed templates to accelerate your workflow and spark creativity</p>
          </div>

          <div className="category-filters">
            <div
              className={'category-filter' + (mode.type === 'filter' && mode.value === 'all' ? ' active' : '')}
              data-category="all"
              onClick={() => setMode({ type: 'filter', value: 'all' })}
            >
              All Templates
            </div>
            <div
              className={'category-filter' + (mode.type === 'filter' && mode.value === 'popular' ? ' active' : '')}
              data-category="popular"
              onClick={() => setMode({ type: 'filter', value: 'popular' })}
            >
              Popular
            </div>
            {categories.map((cat) => (
              <div
                key={cat}
                className={'category-filter' + (mode.type === 'filter' && mode.value === cat ? ' active' : '')}
                data-category={cat}
                onClick={() => setMode({ type: 'filter', value: cat })}
              >
                {cat}
              </div>
            ))}
          </div>

          {templates.length > 0 && (
            <div className="template-section featured-section" style={{ display: featuredVisible ? undefined : 'none' }}>
              <div className="section-header">
                <h2 className="section-title">Popular Picks</h2>
                <span className="section-count">Most used by teams</span>
              </div>
              <div className="templates-grid">{topTemplates.map((t) => renderCard(t, true))}</div>
            </div>
          )}

          <div className="template-section">
            <div className="section-header">
              <h2 className="section-title">All Templates</h2>
              <span className="section-count">{totalTemplates} templates</span>
            </div>
            <div className="templates-grid">{templates.map((t) => renderCard(t, false))}</div>
          </div>
        </main>
      </div>
    </>
  );
}
