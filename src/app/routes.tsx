import type { RouteObject } from 'react-router';
import { MyEventsPage, EventArchive } from './MyEventsPage.tsx';
import { AdminPage } from '../admin/AdminPage.tsx';
import { DisplayPage } from '../display/DisplayPage.tsx';
import { PanelPage } from '../panel/PanelPage.tsx';
import { PhotosPage } from '../photos/PhotosPage.tsx';
import { SelectedPage } from '../public/SelectedPage.tsx';
import { CandidateRecordPage } from '../results/CandidateRecordPage.tsx';
import { ResultsPage } from '../results/ResultsPage.tsx';
import { QueuePage } from '../queue/QueuePage.tsx';
import { LoginPage } from './LoginPage.tsx';
import { HomeRedirect, NotFound } from './placeholders.tsx';
import { RequireRole } from './RequireRole.tsx';
import { RouteError } from './RouteError.tsx';
import { StaffLayout } from './StaffLayout.tsx';

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  { path: '/display', element: <DisplayPage />, errorElement: <RouteError /> },
  { path: '/selected', element: <SelectedPage />, errorElement: <RouteError /> },
  {
    path: '/',
    element: <StaffLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomeRedirect /> },
      { path: 'queue', element: <RequireRole roles={['queue_manager', 'admin']}><QueuePage /></RequireRole> },
      { path: 'panel', element: <RequireRole roles={['panelist', 'admin']}><PanelPage /></RequireRole> },
      { path: 'photos', element: <RequireRole roles={['photographer', 'admin']}><PhotosPage /></RequireRole> },
      { path: 'admin', element: <RequireRole needsLive={false} roles={['admin']}><AdminPage /></RequireRole> },
      { path: 'events', element: <MyEventsPage /> },
      { path: 'events/:eventId/results', element: <EventArchive /> },
      { path: 'results', element: <RequireRole roles={['admin']}><ResultsPage /></RequireRole> },
      { path: 'results/:candidateId', element: <RequireRole roles={['admin']}><CandidateRecordPage /></RequireRole> },
    ],
  },
  { path: '*', element: <NotFound />, errorElement: <RouteError /> },
];
