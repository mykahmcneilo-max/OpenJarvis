import { Route, Routes } from 'react-router';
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

export function AppRoutes({ rudyBuild = RUDY_BUILD }: { rudyBuild?: boolean }) {
  const command = <RudyOperationsPage view="command" />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={rudyBuild ? command : <ChatPage />} />
        {rudyBuild && <>
          {/* No dashboards (user, 2026-12-04): everything runs from the office world, so these open it too. */}
          <Route path="missions" element={command} />
          <Route path="intelligence" element={command} />
          <Route path="chat" element={<ChatPage />} />
        </>}
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="get-started" element={<GetStartedPage />} />
        <Route path="data-sources" element={<DataSourcesPage />} />
        <Route path="agents" element={<AgentsPage />} />
        <Route path="logs" element={<LogsPage />} />
        <Route path="rudy" element={rudyBuild ? command : <RudyCommandPage />} />
      </Route>
    </Routes>
  );
}
