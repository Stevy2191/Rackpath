import { Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { LayoutDashboard, LayoutTemplate, Settings, Plug, Share2, LogOut, MapPin, Network, Server, Waypoints, Moon, Sun, UserCircle2, FolderKanban, Users, History } from 'lucide-react';
import { api } from '../api';
import { projectRights, useAuth } from '../auth';
import { applyTheme, currentTheme } from '../theme';
import type { Project } from '../types';
import { useLoad, Spinner, ErrorBox } from '../ui';
import { Search } from './Search';

export interface ProjectCtx {
  project: Project;
  projects: Project[];
  reloadProjects: () => void;
  /** Project-wide rights from the user's grants (deeper grants show up per item). */
  canWrite: boolean;
  canManage: boolean;
}

const Ctx = createContext<ProjectCtx | null>(null);

export function useProject(): ProjectCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useProject outside a project');
  return v;
}

/** Sections of a project, added to as phase 7 lands. */
export const projectNav: { to: string; label: string; icon: ReactNode; end?: boolean }[] = [
  { to: '', label: 'Overview', icon: <LayoutDashboard size={18} />, end: true },
  { to: 'sites', label: 'Sites', icon: <MapPin size={18} /> },
  { to: 'devices', label: 'Devices', icon: <Server size={18} /> },
  { to: 'ipam', label: 'IP addresses', icon: <Network size={18} /> },
  { to: 'vlans', label: 'VLANs and Wi-Fi', icon: <Waypoints size={18} /> },
  { to: 'templates', label: 'Templates', icon: <LayoutTemplate size={18} /> },
  { to: 'diagrams', label: 'Diagrams', icon: <Share2 size={18} /> },
  { to: 'integrations', label: 'Integrations', icon: <Plug size={18} /> },
  { to: 'settings', label: 'Settings', icon: <Settings size={18} /> },
];

// The project last opened, remembered in this browser so the sidebar keeps
// it while you're on an account-wide page (projects, users, activity, your
// account).
// Kept per user: someone else signing in on this browser starts fresh.
const lastProjectKey = (userId: number | undefined) => `rackpath.lastProject.${userId ?? 0}`;

function rememberedProject(userId: number | undefined): number | undefined {
  try {
    const v = Number(localStorage.getItem(lastProjectKey(userId)));
    return Number.isInteger(v) && v > 0 ? v : undefined;
  } catch {
    return undefined;
  }
}

function rememberProject(userId: number | undefined, id: number | undefined) {
  try {
    if (id === undefined) localStorage.removeItem(lastProjectKey(userId));
    else localStorage.setItem(lastProjectKey(userId), String(id));
  } catch {
    /* storage unavailable */
  }
}

export function Shell() {
  const { projectId } = useParams();
  const pid = projectId ? Number(projectId) : undefined;
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const [theme, setTheme] = useState(currentTheme());
  const projects = useLoad(() => api.get<Project[]>('/api/projects'), []);
  const project = projects.data?.find((p) => p.id === pid);
  // A project created or granted since the list was loaded: fetch it again
  // (once per project id).
  const retried = useRef<number | null>(null);
  useEffect(() => {
    if (pid !== undefined && projects.data && !project && retried.current !== pid) {
      retried.current = pid;
      projects.reload();
    }
  }, [pid, projects.data, project, projects]);
  const rights = pid ? projectRights(me, pid) : { write: false, manage: false };
  // The project the sidebar shows: the open one, or else the last one opened
  // (if it still exists and you can still see it).
  const [lastPid, setLastPid] = useState(() => rememberedProject(me?.user.id));
  useEffect(() => {
    if (project && project.id !== lastPid) {
      setLastPid(project.id);
      rememberProject(me?.user.id, project.id);
    }
  }, [project, lastPid, me?.user.id]);
  const sideProject = project ?? projects.data?.find((p) => p.id === lastPid);

  let body: ReactNode = <Outlet />;
  if (pid !== undefined) {
    if ((projects.loading && !project) || (!project && retried.current !== pid)) body = <Spinner />;
    else if (!project && projects.error) body = <ErrorBox error={projects.error} onRetry={projects.reload} />;
    // A link to a project you can't see (e.g. the page someone else left
    // open when you signed in): go to your projects instead.
    else if (!project) body = <Navigate to="/projects" replace state={{ notice: 'That project doesn’t exist or you don’t have access to it.' }} />;
    else
      body = (
        <Ctx.Provider
          value={{ project, projects: projects.data ?? [], reloadProjects: projects.reload, canWrite: rights.write, canManage: rights.manage }}
        >
          <Outlet />
        </Ctx.Provider>
      );
  }

  return (
    <div className="app">
      <aside className="rail">
        <div className="rail-brand">
          <img src="/favicon.svg" alt="" />
          <span>Rackpath</span>
        </div>
        <div className="rail-project">
          <select
            className="input"
            aria-label="Project"
            value={sideProject?.id ?? ''}
            onChange={(e) => {
              if (e.target.value) {
                nav(`/p/${e.target.value}`);
              } else {
                // "All projects": forget the last project too.
                setLastPid(undefined);
                rememberProject(me?.user.id, undefined);
                nav('/projects');
              }
            }}
          >
            <option value="">All projects…</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </div>
        <nav className="rail-nav">
          {sideProject && (
            <>
              <div className="rail-group u-label">{sideProject.code}</div>
              {projectNav.map((n) => (
                <NavLink key={n.label} to={`/p/${sideProject.id}${n.to ? `/${n.to}` : ''}`} end={n.end} className="rail-link">
                  {n.icon}
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </>
          )}
          {/* Pages across every project, not inside one. */}
          <div className="rail-group u-label">Account</div>
          <NavLink to="/projects" className="rail-link" end>
            <FolderKanban size={18} />
            <span>Projects</span>
          </NavLink>
          {me?.is_account_admin && (
            <NavLink to="/admin/users" className="rail-link">
              <Users size={18} />
              <span>Users</span>
            </NavLink>
          )}
          <NavLink to="/activity" className="rail-link">
            <History size={18} />
            <span>Activity</span>
          </NavLink>
        </nav>
        <div className="rail-foot">
          <NavLink to="/account" className="rail-link">
            <UserCircle2 size={18} />
            <span>{me?.user.display_name || me?.user.username}</span>
          </NavLink>
          <button
            className="rail-link btn-ghost"
            style={{ width: '100%', border: 'none', background: 'none', cursor: 'pointer', font: 'inherit' }}
            onClick={() => {
              const t = theme === 'dark' ? 'light' : 'dark';
              applyTheme(t);
              setTheme(t);
            }}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
          </button>
          <button
            className="rail-link"
            style={{ width: '100%', border: 'none', background: 'none', cursor: 'pointer', font: 'inherit' }}
            onClick={() => logout().then(() => nav('/'))}
          >
            <LogOut size={18} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <Search projectId={pid} />
        </div>
        <main className="content">{body}</main>
      </div>
    </div>
  );
}
