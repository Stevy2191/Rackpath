// Shared bits for the location → floor → room → rack pages.
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import type { DeviceType, TemplateSummary, Trail } from '../../types';
import { Checkbox, FormModal, TextField, useLoad } from '../../ui';

/** A code from a name, as Rackpath suggests it: "Living room" → LIVING-ROOM
 * (uppercase letters and digits, other characters as one dash, at most 16). */
export function codeFromName(name: string, max = 16): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

/** Path parts worth showing. A location's automatic floor 0 and DEFAULT
 * room ("HOUSE/0/DEFAULT/RK01") add nothing on a one-floor site, so they're
 * left out ("HOUSE/RK01"). Returns each kept part with its original index. */
export function visibleParts(parts: string[]): { part: string; index: number }[] {
  return parts
    .map((part, index) => ({ part, index }))
    .filter(({ part, index }) => {
      const isDefaultRoom = part === 'DEFAULT' && index === 2 && parts[1] === '0';
      const isFloorZero = index === 1 && part === '0' && parts[2] === 'DEFAULT';
      return !isDefaultRoom && !isFloorZero;
    });
}

/** A path for display, without the project code and the automatic floor
 * and room: "HOME/HOUSE/0/DEFAULT/RK01/SW01" → "HOUSE / RK01 / SW01". */
export function prettyPath(path: string): string {
  return visibleParts(path.split('/').slice(1))
    .map((p) => p.part)
    .join(' / ');
}

/** Breadcrumbs: Sites / the site / the building / … from a server path
 * ("PROJ/LOC/FL/ROOM"), linking the segments whose pages are known. The
 * first segment (project) is skipped; the building shows its name. */
export function Crumbs({
  path,
  links,
  trail,
  site,
  last,
}: {
  path?: string;
  links: (string | undefined)[];
  trail?: Trail;
  /** For a device that isn't in a building. */
  site?: { id: number; name: string } | null;
  /** The page's own name, shown instead of its code. */
  last?: string | null;
}) {
  const projectId = window.location.pathname.match(/^\/p\/(\d+)/)?.[1];
  if (!path) return null;
  const parts = path.split('/').slice(1);
  const building = trail?.building;
  // Not in a building: just the site and the thing itself.
  const known = trail !== undefined || site !== undefined;
  const shown = building || !known ? visibleParts(parts) : [{ part: parts[parts.length - 1], index: parts.length - 1 }];
  const theSite = trail?.site ?? site;
  const label = (part: string, index: number) =>
    index === 0 && building?.name ? building.name : index === parts.length - 1 && last ? last : part;
  const href = (index: number) => links[index] ?? (index === 0 && building && projectId ? `/p/${projectId}/locations/${building.id}` : undefined);
  return (
    <nav className="crumbs" aria-label="Breadcrumbs">
      {projectId && known && (
        <span>
          <Link to={`/p/${projectId}/sites`}>Sites</Link>
          <span aria-hidden> / </span>
        </span>
      )}
      {theSite && projectId && (
        <span>
          <Link to={`/p/${projectId}/sites/${theSite.id}`}>{theSite.name}</Link>
          <span aria-hidden> / </span>
        </span>
      )}
      {shown.map(({ part, index }, i) => (
        <span key={index}>
          {i > 0 && <span aria-hidden> / </span>}
          {href(index) && index < parts.length - 1 ? <Link to={href(index)!}>{label(part, index)}</Link> : <span>{label(part, index)}</span>}
        </span>
      ))}
    </nav>
  );
}

/** Name first, then a code that follows the name until it's edited. */
export function NameAndCode({
  name,
  code,
  onName,
  onCode,
  nameLabel = 'Name',
  nameHint,
  codeHint = 'Filled in from the name; change it if you like',
  placeholder,
  autoCode = true,
  nameRequired = true,
}: {
  name: string;
  code: string;
  onName: (v: string) => void;
  onCode: (v: string) => void;
  nameLabel?: string;
  nameHint?: string;
  codeHint?: string;
  placeholder?: string;
  /** False when editing: the code no longer follows the name. */
  autoCode?: boolean;
  nameRequired?: boolean;
}) {
  const [touched, setTouched] = useState(!autoCode);
  return (
    <div className="grid-2">
      <TextField
        label={nameLabel}
        hint={nameHint}
        placeholder={placeholder}
        required={nameRequired}
        value={name}
        onChange={(e) => {
          onName(e.target.value);
          if (!touched) onCode(codeFromName(e.target.value));
        }}
      />
      <TextField
        label="Code"
        hint={codeHint}
        required
        maxLength={16}
        value={code}
        onChange={(e) => {
          setTouched(true);
          onCode(e.target.value.toUpperCase());
        }}
      />
    </div>
  );
}

/** Simple form state: `bind('name')` gives value and onChange for an input. */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = <K extends keyof T>(k: K, v: T[K]) => setValues((s) => ({ ...s, [k]: v }));
  const bind = (k: keyof T & string) => ({
    name: k,
    value: (values[k] ?? '') as string | number,
    onChange: (e: { target: { value: string } }) => set(k, e.target.value as T[typeof k]),
  });
  return { values, set, bind, setValues };
}

/** "" → null, numeric strings → numbers. */
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Deletes a location, floor, room or rack: the user types its code, and
 * chooses what happens to devices inside. */
export function DeleteModal({
  kind,
  code,
  url,
  devices,
  onClose,
  onDone,
}: {
  kind: string;
  code: string;
  url: string;
  devices: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [deleteDevices, setDeleteDevices] = useState(false);
  return (
    <FormModal
      title={`Delete ${kind} ${code}`}
      submitLabel="Delete"
      danger
      onClose={onClose}
      onSubmit={async () => {
        if (typed.trim().toUpperCase() !== code.toUpperCase()) throw new Error(`Type ${code} to confirm`);
        await api.del(url, { confirm_code: typed, devices: devices > 0 ? (deleteDevices ? 'delete' : 'unplace') : undefined });
        onDone();
      }}
    >
      <p>
        This deletes the {kind} and everything in it.
        {devices > 0 && ` It holds ${devices} device(s); they stay at the site, outside any rack, unless you delete them too.`}
      </p>
      {devices > 0 && <Checkbox label="Delete the devices too" checked={deleteDevices} onChange={setDeleteDevices} />}
      <TextField label={`Type ${code} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
    </FormModal>
  );
}

/** After deleting (or leaving) something: back to the page you came from,
 * e.g. the rack, or `fallback` when there's no earlier page in this tab. */
export function useGoBack() {
  const nav = useNavigate();
  return (fallback: string) => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) nav(-1);
    else nav(fallback, { replace: true });
  };
}

/** A device's name, with its code in small print (the name is what people
 * know it by). Devices without a name show the code. */
export function NameWithCode({ name, code }: { name: string | null; code: string }) {
  return name ? (
    <span className="name-code">
      <span>{name}</span> <span className="code-tag">{code}</span>
    </span>
  ) : (
    <span className="mono">{code}</span>
  );
}

export function useDeviceTypes(projectId: number) {
  return useLoad(() => api.get<DeviceType[]>(`/api/projects/${projectId}/device-types`), [projectId]);
}

export function useTemplates(projectId: number) {
  return useLoad(
    () => api.get<{ templates: TemplateSummary[] }>(`/api/projects/${projectId}/templates`).then((r) => r.templates),
    [projectId],
  );
}

export function KeyValues({ rows }: { rows: [string, ReactNode][] }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (shown.length === 0) return <p className="muted small">No details recorded.</p>;
  return (
    <dl className="kv">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
