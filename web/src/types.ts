// Shapes of the v2 API's answers (see api-rs/README.md).

export interface User {
  id: number;
  username: string;
  email: string | null;
  display_name: string | null;
  is_owner: boolean;
  must_change_password: boolean;
  totp_enabled: boolean;
  disabled: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface Grant {
  id: number;
  role: 'reader' | 'editor' | 'admin';
  scope_type: 'account' | 'project' | 'location' | 'floor' | 'room' | 'rack' | 'device';
  scope_id: number | null;
  project_id: number | null;
  created_at: string;
}

export interface Me {
  user: User;
  mfa_pending: boolean;
  account_requires_2fa?: boolean;
  unused_recovery_codes?: number;
  is_account_admin?: boolean;
  grants?: Grant[];
}

export interface Project {
  id: number;
  code: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  can_edit?: boolean;
  can_manage?: boolean;
}

export interface SearchHit {
  kind: 'location' | 'floor' | 'room' | 'rack' | 'device' | 'port' | 'prefix' | 'address';
  id: number;
  project_id: number;
  path: string;
  detail?: string;
  /** A device's (or location's, room's, rack's) name, beside the codes. */
  name?: string;
}

/** The building and site something sits in (for breadcrumbs). */
export interface Trail {
  building: { id: number; code: string; name: string | null } | null;
  site: { id: number; name: string } | null;
}

/** A site's subnets (GET /api/sites/{id}/network). */
export interface SiteNetwork {
  ip_block: string | null;
  subnets: (Prefix & { device_count: number; vlan: { vid: number; name: string } | null })[];
  can_edit: boolean;
}

export interface Site {
  id: number;
  project_id: number;
  code: string;
  name: string;
  /** Address block, e.g. 10.10.0.0/16. */
  ip_block: string | null;
  address: string | null;
  notes: string | null;
  counts: { buildings: number; racks: number; devices: number };
  can_edit?: boolean;
}

export interface Location {
  trail?: Trail;
  id: number;
  project_id: number;
  code: string;
  name: string | null;
  address_street: string | null;
  address_city: string | null;
  address_state: string | null;
  address_postcode: string | null;
  address_country: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  responsible_user_id: number | null;
  isp_primary_name: string | null;
  isp_primary_circuit: string | null;
  isp_primary_contact: string | null;
  isp_secondary_name: string | null;
  isp_secondary_circuit: string | null;
  isp_secondary_contact: string | null;
  notes: string | null;
  /** The site's name (display only); site_id is the link. */
  site: string | null;
  site_id: number | null;
  path?: string;
  can_edit?: boolean;
  counts?: { floors: number; rooms: number; racks: number; devices: number };
  floors?: FloorSummary[];
}

export interface FloorSummary {
  id: number;
  code: string;
  name: string | null;
  level: number;
  rooms: number;
  racks: number;
  devices: number;
}

export interface Floor {
  trail?: Trail;
  id: number;
  location_id: number;
  code: string;
  name: string | null;
  level: number;
  plan_width: number | null;
  plan_height: number | null;
  scale_px_per_m: number | null;
  plan_image_type: string | null;
  notes: string | null;
  updated_at: string;
  path?: string;
  rooms?: Room[];
  racks?: RackSummary[];
  devices?: Device[];
  can_edit?: boolean;
}

export interface Room {
  trail?: Trail;
  id: number;
  floor_id: number;
  code: string;
  name: string | null;
  is_default: boolean;
  shape: { type: 'polygon'; points: [number, number][] } | null;
  color: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  notes: string | null;
  path?: string;
  racks?: RackSummary[];
  devices?: Device[];
  can_edit?: boolean;
}

export type RackType = 'two_post' | 'four_post' | 'enclosed' | 'wall_mount' | 'wall_bracket' | 'other';

export const RACK_TYPE_LABEL: Record<RackType, string> = {
  two_post: 'Two-post open frame',
  four_post: 'Four-post open frame',
  enclosed: 'Enclosed cabinet',
  wall_mount: 'Wall-mount cabinet',
  wall_bracket: 'Wall-mount bracket (open)',
  other: 'Other',
};

export interface Rack {
  trail?: Trail;
  id: number;
  room_id: number;
  code: string;
  name: string | null;
  u_height: number;
  width: '19in' | '23in' | '10in';
  depth_mm: number | null;
  numbering: 'bottom_up' | 'top_down';
  rack_type: RackType;
  manufacturer: string | null;
  model: string | null;
  plan_x: number | null;
  plan_y: number | null;
  plan_rotation: number | null;
  /** The row it stands in (A, B…) and its place in the row, from the front. */
  row_label: string | null;
  row_position: number | null;
  notes: string | null;
  path: string;
  devices?: Device[];
  can_edit?: boolean;
}

export type RackSummary = Rack & { device_count: number };

export type Placement =
  | { type: 'room'; room_id: number; x: number | null; y: number | null; rotation: number | null }
  | { type: 'rack'; rack_id: number; u: number | null; face: 'front' | 'rear' | 'both'; mount: Mount; /** Mounted backwards. Left out of a change: stays as it is. */ reversed?: boolean }
  | { type: 'tray'; tray_id: number; /** Left to right on the shelf, from 1. */ position?: number | null }
  | { type: 'unplaced'; /** Just at a site: not in any building. */ site_id?: number | null };

export type Mount = 'full_width' | 'half_left' | 'half_right' | 'zero_u_left' | 'zero_u_right';

export interface Device {
  trail?: Trail;
  id: number;
  project_id: number;
  code: string;
  name: string | null;
  path: string;
  device_type: { id: number; key: string; label: string; prefix: string };
  placement: Placement;
  /** The site it belongs to: its building's, or its own. */
  site: { id: number; name: string } | null;
  /** Its main IP address, and that address's id. */
  ip: string | null;
  ip_id?: number | null;
  building_name?: string | null;
  rack_name?: string | null;
  /** Added by a scan or an integration, and since when it waits to be checked. */
  found_by?: 'scan' | 'integration' | null;
  new_since?: string | null;
  /** The switch port it's plugged into, when someone recorded it. */
  attached_to?: { port_id: number; port: string; device_id: number; device_name: string } | null;
  u_height: number | null;
  depth: 'half' | 'full' | null;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  asset_tag: string | null;
  purchase_date: string | null;
  warranty_expiry: string | null;
  in_service_date: string | null;
  status: 'planned' | 'active' | 'spare' | 'faulty' | 'retired';
  hostname: string | null;
  mac: string | null;
  os: string | null;
  firmware: string | null;
  source: string;
  external_url: string | null;
  missing_from_source_at: string | null;
  template_id: number | null;
  tags: { id: number; name: string; color: string | null }[];
  notes: string | null;
  on_tray?: Device[];
  can_edit?: boolean;
  /** A ready-made layout for its model, when it has none. */
  suggested_layout?: { template_id: number; model: string } | null;
}

export interface DeviceType {
  id: number;
  key: string;
  label: string;
  prefix: string;
  placement: 'floor' | 'rack' | 'either' | 'tray';
  icon: string | null;
  is_builtin: boolean;
}

export interface TemplateSummary {
  id: number;
  project_id: number | null;
  builtin: boolean;
  builtin_key: string | null;
  name: string;
  device_type: string;
  manufacturer: string | null;
  model: string | null;
  u_height: number | null;
  version: number;
  device_count: number;
}

export interface Port {
  id: number;
  device_id: number;
  code: string;
  path: string;
  face: 'front' | 'rear';
  role: 'active' | 'passive';
  requires_permanent: boolean;
  medium: 'copper' | 'fiber' | 'wireless' | 'power' | 'console' | 'coax' | 'other';
  connector: string | null;
  transceiver: string | null;
  fiber_mode: string | null;
  sort_order: number;
  interface_name: string | null;
  speed: number | null;
  effective_speed: number | null;
  poe: string | null;
  description: string | null;
  mac: string | null;
  wlan_id: number | null;
  outlet_group: number | null;
  from_template: boolean;
  notes: string | null;
}

export interface CableOnPort {
  connection_id: number;
  kind: 'patch' | 'permanent' | 'power';
  cable_type: string | null;
  length_m: number | null;
  color: string | null;
  label: string | null;
  far: { port_id: number; side: 'front' | 'rear'; path: string; device_id: number; device_name?: string | null };
}

export type ChainState = 'complete' | 'incomplete' | 'unconnected';

export interface ListedPort extends Port {
  front: CableOnPort | null;
  rear: CableOnPort | null;
  vlans: { id: number; vid: number; name: string; mode: 'untagged' | 'tagged' }[];
  chain_state: ChainState;
  can_edit?: boolean;
  /** The end device plugged into this port (a PC, a phone, an AP). */
  attached_device_id?: number | null;
  attached_device_name?: string | null;
  /** Where it sits on its device's face (null: no room on the drawing). */
  grid_row: number | null;
  grid_col: number | null;
}

export type TraceHop =
  | {
      type: 'port';
      id: number;
      path: string | null;
      device_id: number | null;
      role: 'active' | 'passive' | null;
      connector: string | null;
      transceiver: string | null;
      enter: 'front' | 'rear' | null;
      exit: 'front' | 'rear' | null;
    }
  | {
      type: 'cable';
      id: number;
      kind: CableOnPort['kind'] | null;
      cable_type: string | null;
      length_m: number | null;
      color: string | null;
      label: string | null;
    };

export interface Trace {
  state: ChainState;
  truncated: boolean;
  ends: [number, number];
  total_length_m: number | null;
  hops: TraceHop[];
  warnings: string[];
}

export interface Connection {
  id: number;
  kind: CableOnPort['kind'];
  cable_type: string | null;
  length_m: number | null;
  color: string | null;
  label: string | null;
  notes: string | null;
  a: { port_id: number; side: 'front' | 'rear'; path: string; device_id: number };
  b: { port_id: number; side: 'front' | 'rear'; path: string; device_id: number };
  warnings?: string[];
}

export interface MediaCatalog {
  media: string[];
  connectors: { name: string; media: string[]; cage: boolean }[];
  transceivers: { name: string; cage: string; speed: number; medium: string }[];
  cable_types: string[];
}

export interface IpAddress {
  id: number;
  space_id: number;
  address: string;
  notes?: string | null;
  missing_from_source_at?: string | null;
  prefix_len: number | null;
  device_id: number | null;
  port_id: number | null;
  role: string;
  /** How it's given out: static (outside every DHCP pool), DHCP (in a
   * pool, not pinned) or a DHCP reservation (pinned to a MAC). */
  kind: AddressKind;
  mac: string | null;
  dns_name: string | null;
  dns_aliases: string[];
  dhcp_reservation: boolean;
  description: string | null;
  source: string;
  device_path: string | null;
  /** The linked device's name, shown beside its code. */
  device_name: string | null;
  port_path: string | null;
  /** What discovery (ping sweeps, SNMP) last saw at this address. */
  last_seen_at?: string | null;
  last_seen_mac?: string | null;
  last_seen_port?: string | null;
}

export interface Space {
  id: number;
  name: string;
  description: string | null;
  is_default: boolean;
  prefix_count: number;
  address_count: number;
}

export interface Prefix {
  id: number;
  project_id: number;
  space_id: number;
  cidr: string;
  family: 4 | 6;
  prefix_len: number;
  vlan_id: number | null;
  location_id: number | null;
  role: string;
  status: 'planned' | 'active' | 'deprecated';
  gateway: string | null;
  dns_servers: string | null;
  domain_name: string | null;
  description: string | null;
  notes: string | null;
  source: string;
  missing_from_source_at: string | null;
  size: number | string;
  address_count: number;
  /** Distinct addresses in the latest DHCP lease snapshot(s). */
  lease_count: number;
  /** Documented addresses plus leased ones (each address once). */
  in_use: number;
  dhcp_pool_size: number;
  /** Live hosts found by discovery that aren't documented or leased. */
  discovered_count?: number;
  utilization?: number;
  parent_id?: number | null;
  depth?: number;
}

export interface IpRange {
  id: number;
  prefix_id: number;
  start_text: string;
  end_text: string;
  kind: 'dhcp_pool' | 'reserved' | 'static';
  description: string | null;
  source: string;
}

export interface PrefixDetail extends Prefix {
  /** The site it belongs to (inside its block, or tied to its building). */
  site?: { id: number; name: string } | null;
  vlan?: { vid: number; name: string } | null;
  parent: { id: number; cidr: string } | null;
  children: Prefix[];
  ranges: IpRange[];
  addresses: IpAddress[];
  addresses_truncated: boolean;
  can_edit: boolean;
}

export interface PrefixGrid {
  cidr: string;
  size: number;
  network: number | null;
  broadcast: number | null;
  gateway: number | null;
  ranges: { id: number; kind: IpRange['kind']; from: number; to: number; description: string | null }[];
  addresses: (IpAddress & { offset: number })[];
  leases: { offset: number; address: string; mac: string | null; hostname: string | null; expires_at: string | null; seen_at: string }[];
}

export interface IpamWarning {
  kind: string;
  resource_type: string;
  resource_id: number;
  path: string;
  message: string;
}

export interface Vlan {
  id: number;
  vid: number;
  name: string;
  description: string | null;
  color: string | null;
  notes: string | null;
  port_count: number;
}

export interface Wlan {
  id: number;
  ssid: string;
  description: string | null;
  security: 'open' | 'owe' | 'wpa2' | 'wpa3' | 'wpa2_wpa3' | 'enterprise';
  hidden: boolean;
  vlan_id: number | null;
  notes: string | null;
  /** The integration that brought it in; null when typed in by people. */
  source_integration_id: number | null;
  missing_from_source_at: string | null;
  port_count: number;
}

export interface CurvePoint {
  load_w: number;
  minutes: number;
}

export interface PowerSpec {
  input_voltage?: string | null;
  capacity_va?: number | null;
  capacity_w?: number | null;
  typical_w?: number | null;
  max_w?: number | null;
  runtime_curve?: CurvePoint[] | null;
  ebm_runtime_curve?: CurvePoint[] | null;
  max_ebm_slots?: number | null;
}

export interface PortGroup {
  face: 'front' | 'rear';
  grid_row: number;
  grid_col: number;
  rows: number;
  cols: number;
  prefix: string;
  numbering?: 'column_major' | 'row_major' | null;
  start?: number | null;
  /** Keep the first number wherever the block sits. */
  start_fixed?: boolean;
  connector?: string | null;
  medium?: string | null;
  transceiver?: string | null;
  fiber_mode?: string | null;
  role?: 'active' | 'passive' | null;
  requires_permanent?: boolean | null;
  speed?: number | null;
  poe?: string | null;
  outlet_group?: number | null;
  description?: string | null;
}

/** What a template is made of, as saved (PUT replaces all of it). */
export interface TemplateIn {
  name: string;
  device_type: string;
  manufacturer?: string | null;
  model?: string | null;
  u_height?: number | null;
  depth?: string | null;
  half_width?: boolean;
  power?: PowerSpec | null;
  notes?: string | null;
  port_groups: PortGroup[];
  port_overrides: { port_index: number; code: string }[];
  elements: unknown[];
}

export interface Template extends TemplateIn {
  id: number;
  project_id: number | null;
  builtin: boolean;
  builtin_key: string | null;
  version: number;
  device_count: number;
  grid: { rows: number; cols: number };
  ports: { index: number; code: string; face: 'front' | 'rear'; row: number; col: number; group: number }[];
}

export interface TemplateImpact {
  device_id: number;
  path: string;
  ports_added: string[];
  ports_removed: string[];
  ports_changed: string[];
  cables_removed: string[];
  unplaced: boolean;
}

export interface DevicePower {
  device_id: number;
  code: string;
  path: string;
  power: PowerSpec;
  draw_w: number | null;
  demand_w: number;
  output_w: number;
  failover_w: number;
  load_pct: number | null;
  failover_pct: number | null;
  runtime_min: number | null;
  failover_runtime_min: number | null;
  battery_modules: number[];
  outlets: { total: number; used: number; groups: { group: number | null; total: number; used: number }[] };
  inlets: { total: number; used: number };
  warnings: string[];
}

export interface RackPower {
  rack_id: number;
  devices: DevicePower[];
  totals: { draw_w: number; ups_count: number; ups_capacity_va: number; ups_capacity_w: number; ups_redundant_va: number | null; ups_redundant_w: number | null };
  loop_detected: boolean;
}

export type AddressKind = 'static' | 'dhcp' | 'dhcp_reservation';
export const ADDRESS_KIND_LABEL: Record<AddressKind, string> = {
  static: 'Static',
  dhcp: 'DHCP',
  dhcp_reservation: 'DHCP reservation',
};

// ---------------------------------------------------------------- discovery

export interface DiscoveryRun {
  id: number;
  prefix_id: number | null;
  snmp_source_id: number | null;
  trigger: 'manual' | 'schedule';
  status: 'running' | 'success' | 'failed';
  started_at: string;
  finished_at: string | null;
  probed: number;
  found: number;
  new_hosts: number;
  message: string | null;
}

export interface PrefixDiscovery {
  prefix_id: number;
  scan_enabled: boolean;
  scan_interval_minutes: number | null;
  last_scan_at: string | null;
  scannable: boolean;
  not_scannable_reason: string | null;
  runs: DiscoveryRun[];
  can_manage: boolean;
}

export interface DiscoveredHost {
  id: number;
  address: string;
  mac: string | null;
  dns_name: string | null;
  switch_port: string | null;
  seen_by_ping: boolean;
  seen_by_snmp: boolean;
  state: 'new' | 'ignored';
  first_seen_at: string;
  last_seen_at: string;
  prefix_id: number | null;
  prefix: string | null;
  /** A documented address that already has this host's MAC. */
  mac_documented_at: string | null;
}

export interface SnmpSource {
  id: number;
  name: string;
  host: string;
  port: number;
  version: '2c' | '3';
  security: 'v2c' | 'v3_auth_priv' | 'v3_auth_no_priv';
  warnings: string[];
  has_community: boolean;
  v3_username: string | null;
  v3_auth_protocol: string | null;
  has_auth_password: boolean;
  v3_priv_protocol: string | null;
  has_priv_password: boolean;
  space_id: number | null;
  read_arp: boolean;
  read_mac_table: boolean;
  enabled: boolean;
  poll_interval_minutes: number | null;
  last_poll_at: string | null;
  last_status: string | null;
  last_message: string | null;
}
