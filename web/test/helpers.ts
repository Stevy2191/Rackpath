// Small made-up racks for the drawing tests.
import type { CableOnPort, Device, ListedPort, Rack } from '../src/types.ts';

export const rack = (u: number, numbering: 'bottom_up' | 'top_down' = 'bottom_up') => ({ id: 1, u_height: u, numbering }) as unknown as Rack;

export const dev = (id: number, name: string, u: number, more: Record<string, unknown> = {}, h = 1) =>
  ({
    id, name, code: `D${id}`, u_height: h, device_type: { key: 'switch' },
    placement: { type: 'rack', rack_id: 1, u, face: 'front', mount: 'full_width', reversed: false, ...more },
  }) as unknown as Device;

export const port = (id: number, device_id: number, code: string, row: number | null, col: number | null, more: Partial<ListedPort> = {}) =>
  ({
    id, device_id, code, path: `P/R/D${device_id}/${code}`, face: 'front', role: 'active', requires_permanent: false, medium: 'copper',
    connector: 'RJ45', transceiver: null, interface_name: null, sort_order: id, vlans: [], front: null, rear: null, grid_row: row, grid_col: col, ...more,
  }) as unknown as ListedPort;

export const far = (connection_id: number, port_id: number, device_id: number, device_name: string, code: string, kind: CableOnPort['kind'] = 'patch', side: 'front' | 'rear' = 'front') =>
  ({ connection_id, kind, cable_type: null, length_m: null, color: null, label: null, far: { port_id, side, path: `P/R/X/${code}`, device_id, device_name } }) as CableOnPort;
