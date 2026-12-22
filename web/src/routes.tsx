// Project pages, added as phase 7 lands (nav entries live in layout/Shell.tsx).
import type { ReactNode } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { PortPage } from './pages/cabling/PortPage';
import { AddressPage } from './pages/ipam/Address';
import { IpamPage } from './pages/ipam/Ipam';
import { PrefixPage } from './pages/ipam/Prefix';
import { VlansPage } from './pages/network/Vlans';
import { TemplatePage } from './pages/templates/Designer';
import { TemplatesPage } from './pages/templates/Templates';
import { ProjectSettingsPage } from './pages/ProjectSettings';
import { CsvImportPage } from './pages/integrations/CsvImport';
import { IntegrationPage, IntegrationsPage } from './pages/integrations/Integrations';
import { DiagramPage, DiagramsPage } from './pages/diagrams/Diagrams';
import { DevicePage, DevicesPage } from './pages/devices/Devices';
import { FloorPage } from './pages/places/Floor';
import { LocationPage } from './pages/places/Locations';
import { SitePage, SitesPage } from './pages/places/Sites';
import { RackPage } from './pages/places/Rack';
import { LayoutPage } from './pages/places/rack/LayoutEditor';
import { RoomPage } from './pages/places/Room';

export const projectRoutes: ReactNode = (
  <>
    <Route path="sites" element={<SitesPage />} />
    <Route path="sites/:id" element={<SitePage />} />
    <Route path="locations" element={<Navigate to="../sites" replace />} />
    <Route path="locations/:id" element={<LocationPage />} />
    <Route path="floors/:id" element={<FloorPage />} />
    <Route path="rooms/:id" element={<RoomPage />} />
    <Route path="racks/:id" element={<RackPage />} />
    <Route path="devices" element={<DevicesPage />} />
    <Route path="devices/:id" element={<DevicePage />} />
    <Route path="devices/:id/layout" element={<LayoutPage />} />
    <Route path="ports/:id" element={<PortPage />} />
    <Route path="ipam" element={<IpamPage />} />
    <Route path="ipam/prefixes/:id" element={<PrefixPage />} />
    <Route path="ipam/addresses/:id" element={<AddressPage />} />
    <Route path="vlans" element={<VlansPage />} />
    <Route path="templates" element={<TemplatesPage />} />
    <Route path="templates/:id" element={<TemplatePage />} />
    <Route path="integrations" element={<IntegrationsPage />} />
    <Route path="integrations/:id" element={<IntegrationPage />} />
    <Route path="import" element={<CsvImportPage />} />
    <Route path="diagrams" element={<DiagramsPage />} />
    <Route path="diagrams/:id" element={<DiagramPage />} />
    <Route path="settings" element={<ProjectSettingsPage />} />
  </>
);
