// RouterHost — 顶层路由容器
// HashRouter 兼容 Tauri / Cloudflare Pages 子路径 / GitHub Pages / Vercel
// /      → 重定向到 /home（项目首页）
// /home  → 项目首页（App.tsx 渲染 ProjectHome，顶栏隐藏）
// /app   → 项目内：聊天 · 画布 · 连接 (App.tsx)
// /naiwa → 奶蛙动画系统预览页（components/brand/NaiwaGallery.tsx）
import React, { lazy, Suspense, useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { HashRouter, Routes, Route, Navigate } from 'react-router';
import App from './App';
import { useWorkflowStore } from './components/workflow/store';
import { useProductionProjectionAdapter } from './components/workflow/useProductionProjectionAdapter';
import { useWorkflowWorkspaceAdapter } from './components/workflow/useWorkflowWorkspaceAdapter';
import { useUpdaterStore } from './stores/useUpdaterStore';
import { bootstrapLocalAgentConnection } from './services/agentConnectionBootstrap';
import { isDshEmbed } from './services/dshEmbedBridge';

// 懒加载：配对页 / 审批托盘不进首屏关键路径。
// #/naiwa：奶蛙动画系统预览页（像 storybook，不在产品导航里）。
const NaiwaGallery = lazy(() => import('./components/brand/NaiwaGallery'));
// #/cards：聊天工具卡预览页（Hark 式活卡 / 收据 / 结果卡 / 审批 / 提问，示例数据）。
const ChatCardsGallery = lazy(() => import('./components/agent/ChatCardsGallery'));
const IrisLinkOverlay = lazy(() => import('./components/link/IrisLinkOverlay').then(module => ({ default: module.IrisLinkOverlay })));

function isDesktopShell(): boolean {
  try { return isTauri(); } catch { return false; }
}

export function RouterHost() {
  const desktop = isDesktopShell();
  const projects = useWorkflowStore(state => state.projects);
  const activeProjectId = useWorkflowStore(state => state.activeProjectId);
  const activeProject = projects.find(project => project.id === activeProjectId) || projects[0] || null;

  useEffect(() => {
    // In the DSH embed the bridge owns bootstrap: the host posts a one-time token.
    if (isDshEmbed()) return;
    void bootstrapLocalAgentConnection().catch(error => {
      console.warn('Iris Agent auto-bootstrap unavailable.', error);
    });
  }, []);

  useWorkflowWorkspaceAdapter(activeProject);
  useProductionProjectionAdapter(activeProject?.id || null);

  useEffect(() => {
    useUpdaterStore.getState().autoCheckOnStartup();
  }, []);

  return (
      <>
        <HashRouter>
          <Routes>
            {/* 无深链打开 Iris → 项目首页；#/home 与 #/app 共用同一个 App 实例（布局路由），切换不重挂载、Agent 会话不断线。 */}
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route element={<App />}>
              <Route path="/home" />
              <Route path="/app" />
            </Route>
            <Route path="/naiwa" element={<Suspense fallback={null}><NaiwaGallery /></Suspense>} />
            <Route path="/cards" element={<Suspense fallback={null}><ChatCardsGallery /></Suspense>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
        {/* Iris Link（CLI ↔ 线上标签页）：只在网页端；桌面端的 CLI 走本机 loopback。 */}
        {!desktop && (
          <Suspense fallback={null}>
            <IrisLinkOverlay />
          </Suspense>
        )}
      </>
  );
}
