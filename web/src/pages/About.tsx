// Settings → About: the version running, the newest release, and where to
// ask for a feature or report a bug.
import { Bug, ExternalLink, Lightbulb, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { Badge, Button, Card, ErrorBox, Spinner, useLoad } from '../ui';
import { KeyValues } from './places/common';

const REPO = 'https://github.com/Stevy2191/Rackpath';

interface Latest {
  state: 'off' | 'failed' | 'none' | 'current' | 'update';
  latest: string | null;
}

function Out({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a href={to} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

export function About() {
  const about = useLoad(() => api.get<{ version: string }>('/api/about'), []);
  const latest = useLoad(() => api.get<Latest>('/api/about/latest'), []);
  if (about.error) return <ErrorBox error={about.error} onRetry={about.reload} />;
  if (!about.data) return <Spinner />;
  const { version } = about.data;
  const issue = (form: string) => `${REPO}/issues/new?template=${form}.yml&version=${encodeURIComponent(version)}`;
  return (
    <div className="stack content-narrow">
      <Card title="Version">
        <KeyValues
          rows={[
            ['This Rackpath', version],
            ['Latest version', latest.loading ? 'Checking…' : <Newest l={latest.data} retry={latest.reload} />],
          ]}
        />
      </Card>
      <Card title="Help make Rackpath better">
        <div className="row">
          <Out to={issue('feature')} className="btn"><Lightbulb size={16} /> Request a feature</Out>
          <Out to={issue('bug')} className="btn"><Bug size={16} /> Report a bug</Out>
          <Out to={REPO} className="btn"><Star size={16} /> Star on GitHub</Out>
        </div>
        <p className="small muted">
          These open GitHub, where you need an account. What you write there is public: leave out names, addresses and passwords from your network.
        </p>
      </Card>
      <Card title="Rackpath on GitHub">
        <Out to={REPO}>{REPO.replace('https://', '')} <ExternalLink size={12} /></Out>
        <p className="small muted">Free and open source, under the MIT License.</p>
      </Card>
    </div>
  );
}

function Newest({ l, retry }: { l?: Latest; retry: () => void }) {
  switch (l?.state) {
    case 'update':
      return (
        <>
          {l.latest} <Badge tone="info">Update available</Badge> <Out to={`${REPO}/releases/tag/v${l.latest}`}>What’s new <ExternalLink size={12} /></Out>
        </>
      );
    case 'current':
      return <>{l.latest} <Badge tone="ok">Up to date</Badge></>;
    case 'none':
      return <>Nothing released yet</>;
    case 'off':
      return <>Not checked: this is turned off on your server. <Out to={`${REPO}/releases`}>See releases <ExternalLink size={12} /></Out></>;
    default:
      return <>Couldn’t reach GitHub to check. <Button onClick={retry}>Try again</Button></>;
  }
}
