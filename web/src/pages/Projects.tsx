import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import type { Project } from '../types';
import { Button, Card, Empty, ErrorBox, FormModal, PageHeader, Spinner, TextArea, message, useLoad } from '../ui';
import { NameAndCode } from './places/common';

export function ProjectsPage() {
  const { me } = useAuth();
  const nav = useNavigate();
  // Set when you were sent here from a project you can't see.
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const projects = useLoad(() => api.get<Project[]>('/api/projects'), []);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ code: '', name: '', description: '' });
  return (
    <div>
      <PageHeader
        title="Projects"
        subtitle="Each project is a separate set of sites, devices and addresses."
        actions={
          me?.is_account_admin && (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
              New project
            </Button>
          )
        }
      />
      {notice && (
        <div className="notice mb" role="status">
          {notice}
        </div>
      )}
      <ErrorBox error={projects.error} onRetry={projects.reload} />
      {projects.loading && !projects.data && <Spinner />}
      {projects.data?.length === 0 &&
        (me?.is_account_admin ? (
          <FirstProject onCreated={(id) => nav(`/p/${id}`)} />
        ) : (
          <Empty title="No projects yet">Ask an administrator for access to a project.</Empty>
        ))}
      <div className="grid-3">
        {projects.data?.map((p) => (
          <button key={p.id} className="card" style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }} onClick={() => nav(`/p/${p.id}`)}>
            <div className="card-body">
              <div className="u-label">{p.code}</div>
              <h2 style={{ marginTop: '0.3rem' }}>{p.name}</h2>
              {p.description && <p className="muted small">{p.description}</p>}
            </div>
          </button>
        ))}
      </div>
      {adding && (
        <FormModal
          title="New project"
          submitLabel="Create"
          onClose={() => setAdding(false)}
          onSubmit={async () => {
            const p = await api.post<Project>('/api/projects', { code: f.code, name: f.name, description: f.description || null });
            nav(`/p/${p.id}`);
            projects.reload();
          }}
        >
          <NameAndCode
            name={f.name}
            code={f.code}
            onName={(name) => setF((v) => ({ ...v, name }))}
            onCode={(code) => setF((v) => ({ ...v, code }))}
            placeholder="e.g. Home, Acme Corp"
            codeHint="Short; it starts every path, e.g. ACME/HQ/RK01"
          />
          <TextArea label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </FormModal>
      )}
    </div>
  );
}

/** The first project, asked for right away instead of an empty page. */
function FirstProject({ onCreated }: { onCreated: (id: number) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card title="Name your first project" className="first-project">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const p = await api.post<Project>('/api/projects', { code, name });
            onCreated(p.id);
          } catch (err) {
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="small muted">
          A project holds everything you document: places, racks, devices, cables and IP addresses. Most people need one, e.g. "Home" or your company. You can add more
          later.
        </p>
        <NameAndCode name={name} code={code} onName={setName} onCode={setCode} placeholder="e.g. Home" codeHint="Short; it starts every path" />
        <ErrorBox error={error} />
        <div>
          <Button variant="primary" type="submit" busy={busy} disabled={!name.trim() || !code}>Create project</Button>
        </div>
      </form>
    </Card>
  );
}
