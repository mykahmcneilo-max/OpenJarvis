import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { openJarvisPanel, type JarvisPanelId } from './lib/jarvis-panel-event';
import { Layout } from './components/Layout';
import { RUDY_BUILD } from './lib/rudy-build';
import { AgentsPage } from './pages/AgentsPage';
import { ChatPage } from './pages/ChatPage';
import { DashboardPage } from './pages/DashboardPage';
import { DataSourcesPage } from './pages/DataSourcesPage';
import { GetStartedPage } from './pages/GetStartedPage';
import { LogsPage } from './pages/LogsPage';
import { RudyCommandPage } from './pages/RudyCommandPage';
import { RudyOperationsPage } from './pages/RudyOperationsPage';
import { SettingsPage } from './pages/SettingsPage';

/**
 * User 2026-12-15: "no button should lead to a dashboard ... everything should be in a bubble". In the RUDY app an
 * old page address goes back to the town with that thing open as a glass bubble.
 */
function Bubble({ panel }: { panel: JarvisPanelId }) {
  useEffect(() => { openJarvisPanel(panel); }, [panel]);
  return <Navigate to="/" replace />;
}

export function AppRoutes({ rudyBuild = RUDY_BUILD }: { rudyBuild?: boolean }) {
  const command = <RudyOperationsPage view="command" />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={rudyBuild ? command : <ChatPage />} />
        {rudyBuild ? <>
          <Route path="missions" element={<Bubble panel="missions" />} />
          <Route path="intelligence" element={<Bubble panel="intelligence" />} />
          <Route path="chat" element={<Bubble panel="chat" />} />
          <Route path="settings" element={<Bubble panel="settings" />} />
          <Route path="data-sources" element={<Bubble panel="datasources" />} />
          <Route path="agents" element={<Bubble panel="agents" />} />
          <Route path="dashboard" element={<Bubble panel="status" />} />
          <Route path="logs" element={<Bubble panel="logs" />} />
          <Route path="rudy" element={command} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </> : <>
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="get-started" element={<GetStartedPage />} />
          <Route path="data-sources" element={<DataSourcesPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="logs" element={<LogsPage />} />
          <Route path="rudy" element={<RudyCommandPage />} />
        </>}
      </Route>
    </Routes>
  );
}
