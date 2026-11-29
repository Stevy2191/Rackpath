import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import { api, qs } from '../api';
import { useProject } from '../layout/Shell';
import { link } from '../links';
import type { Device } from '../types';
import { Button, Card, Empty, ErrorBox, PageHeader, Spinner, useLoad } from '../ui';
import { ReportButton } from './Exports';
import { SiteCard, SiteForm, useSites } from './places/Sites';
import { DeviceForm } from './devices/DeviceForm';

export function ProjectHome() {
  const { project, canWrite } = useProject();
  const nav = useNavigate();
  const sites = useSites(project.id);
  // Devices without a site (e.g. from an integration in a project with several sites).
  const noSite = useLoad(
    () =>
      api
        .get<{ devices: Device[]; next_after_id: number | null }>(`/api/projects/${project.id}/devices${qs({ limit: 1000 })}`)
        .then((r) => ({ count: r.devices.filter((d) => !d.site).length, fresh: r.devices.filter((d) => d.new_since).length, more: r.next_after_id != null })),
    [project.id],
  );
  const [modal, setModal] = useState<'site' | 'device' | null>(null);
  const totals = (sites.data ?? []).reduce(
    (a, s) => ({ devices: a.devices + s.counts.devices, racks: a.racks + s.counts.racks, buildings: a.buildings + s.counts.buildings }),
    { devices: 0, racks: 0, buildings: 0 },
  );
  return (
    <div>
      <PageHeader
        title={project.name}
        subtitle={project.code}
        actions={
          <>
            {canWrite && (sites.data?.length ?? 0) > 0 && <Button variant="primary" icon={<Plus size={15} />} onClick={() => setModal('device')}>Add device</Button>}
            <ReportButton type="project" id={project.id} label="Project report (PDF)" />
          </>
        }
      />
      {project.description && <p className="muted">{project.description}</p>}
      <ErrorBox error={sites.error} onRetry={sites.reload} />
      {sites.loading && !sites.data && <Spinner />}
      {sites.data && (
        <>
          {canWrite && <GetStarted hasSite={sites.data.length > 0} hasDevice={totals.devices > 0} onAddSite={() => setModal('site')} onAddDevice={() => setModal('device')} />}
          {(noSite.data?.fresh ?? 0) > 0 && (
            <div className="notice row mb" role="status">
              <span>
                <strong>{noSite.data!.fresh}{noSite.data!.more ? '+' : ''} new device(s)</strong> added by scans or integrations. Check them, rename them, or say they're not devices.
              </span>
              <span className="grow" />
              <Link to={`${link.devices(project.id)}?new=1`}>See them</Link>
            </div>
          )}
          {(noSite.data?.count ?? 0) > 0 && (
            <div className="notice row mb" role="status">
              <span>
                <strong>{noSite.data!.count}{noSite.data!.more ? '+' : ''} device(s)</strong> don't belong to a site yet. Open each one and choose its site.
              </span>
              <span className="grow" />
              <Link to={link.devices(project.id)}>See devices</Link>
            </div>
          )}
          {sites.data.length > 0 && (
            <div className="grid-3" style={{ marginBottom: '1.25rem' }}>
              <Card title="Sites"><div className="stat">{sites.data.length}</div></Card>
              <Card title="Devices"><div className="stat">{totals.devices}</div></Card>
              <Card title="Racks"><div className="stat">{totals.racks}</div></Card>
            </div>
          )}
          {sites.data.length === 0 ? (
            <Empty title="No sites yet">A site is a place: your house, an office, a campus. Add one, then its devices.</Empty>
          ) : (
            <>
              <h2 className="section-title">Sites</h2>
              <div className="grid-3">
                {sites.data.map((s) => <SiteCard key={s.id} site={s} />)}
              </div>
            </>
          )}
        </>
      )}
      {modal === 'site' && <SiteForm projectId={project.id} onClose={() => setModal(null)} onSaved={(s) => nav(link.site(project.id, s.id))} />}
      {modal === 'device' && (
        <DeviceForm projectId={project.id} placement={{ type: 'unplaced' }} onClose={() => setModal(null)} onSaved={(d) => nav(link.device(project.id, d.id))} />
      )}
    </div>
  );
}

/** Two steps for a new project; gone once both are done. */
function GetStarted({ hasSite, hasDevice, onAddSite, onAddDevice }: { hasSite: boolean; hasDevice: boolean; onAddSite: () => void; onAddDevice: () => void }) {
  if (hasSite && hasDevice) return null;
  const Step = ({ done, n, title, children }: { done: boolean; n: number; title: string; children: ReactNode }) => (
    <li className={`step${done ? ' step-done' : ''}`}>
      <span className="step-n" aria-hidden>{done ? <Check size={14} /> : n}</span>
      <div className="stack">
        <div>
          <strong>{title}</strong>
        </div>
        {!done && children}
      </div>
    </li>
  );
  return (
    <Card title="Get started" className="mb">
      <ol className="steps">
        <Step done={hasSite} n={1} title="Add a site">
          <span className="small muted">A place: your house, an office, a campus. Give it its IP block (10.10.0.0/16) if it has one.</span>
          <div>
            <Button variant="primary" icon={<Plus size={15} />} onClick={onAddSite}>Add site</Button>
          </div>
        </Step>
        <Step done={hasDevice} n={2} title="Add its devices">
          <span className="small muted">
            Add them by hand, or let an integration bring them in. Racks are optional: add a building with racks on the site's page when you want to draw them.
          </span>
          {hasSite && (
            <div>
              <Button variant="primary" icon={<Plus size={15} />} onClick={onAddDevice}>Add device</Button>
            </div>
          )}
        </Step>
      </ol>
    </Card>
  );
}
