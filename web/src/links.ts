// Where each kind of thing lives in the app.
import type { SearchHit } from './types';

export const link = {
  project: (p: number) => `/p/${p}`,
  sites: (p: number) => `/p/${p}/sites`,
  site: (p: number, id: number, tab?: 'buildings' | 'network') => `/p/${p}/sites/${id}${tab ? `?tab=${tab}` : ''}`,
  locations: (p: number) => `/p/${p}/sites`,
  location: (p: number, id: number) => `/p/${p}/locations/${id}`,
  floor: (p: number, id: number) => `/p/${p}/floors/${id}`,
  room: (p: number, id: number) => `/p/${p}/rooms/${id}`,
  rack: (p: number, id: number) => `/p/${p}/racks/${id}`,
  devices: (p: number) => `/p/${p}/devices`,
  device: (p: number, id: number) => `/p/${p}/devices/${id}`,
  /** The layout editor, filled in from a template if given. */
  layout: (p: number, id: number, from?: number) => `/p/${p}/devices/${id}/layout${from ? `?from=${from}` : ''}`,
  port: (p: number, id: number) => `/p/${p}/ports/${id}`,
  ipam: (p: number) => `/p/${p}/ipam`,
  vlans: (p: number) => `/p/${p}/vlans`,
  templates: (p: number) => `/p/${p}/templates`,
  integrations: (p: number) => `/p/${p}/integrations`,
  integration: (p: number, id: number) => `/p/${p}/integrations/${id}`,
  diagrams: (p: number) => `/p/${p}/diagrams`,
  diagram: (p: number, id: number) => `/p/${p}/diagrams/${id}`,
  template: (p: number, id: number) => `/p/${p}/templates/${id}`,
  prefix: (p: number, id: number) => `/p/${p}/ipam/prefixes/${id}`,
  address: (p: number, id: number) => `/p/${p}/ipam/addresses/${id}`,
};

export function hitLink(h: SearchHit): string {
  switch (h.kind) {
    case 'location':
      return link.location(h.project_id, h.id);
    case 'floor':
      return link.floor(h.project_id, h.id);
    case 'room':
      return link.room(h.project_id, h.id);
    case 'rack':
      return link.rack(h.project_id, h.id);
    case 'device':
      return link.device(h.project_id, h.id);
    case 'port':
      return link.port(h.project_id, h.id);
    case 'prefix':
      return link.prefix(h.project_id, h.id);
    case 'address':
      return link.address(h.project_id, h.id);
  }
}
