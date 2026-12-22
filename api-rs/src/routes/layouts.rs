//! Where each port sits on its device: from the device's template, or an
//! automatic layout for ports nobody placed. Also reads and saves the
//! layout of one device, for the port layout editor.
//!
//! A layout is stored as the device's template. Saving never changes a
//! built-in: the devices move to the project's own copy. Only the layout
//! can change here; height, type, power and the rest stay as they are.

use std::collections::{hash_map, HashMap};

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::{Extension, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::{QueryBuilder, SqliteConnection};

use super::ports::{port_rows, push_ids, PortRow};
use super::power::load_device_power;
use super::templates::{
    load_prepared, load_row, prepare, store, sync_device, DeviceImpact, GroupIn, OverrideIn,
    Prepared, TemplateIn, TemplateRow,
};
use super::{require, JsonBody};
use crate::audit::{self, Entry};
use crate::auth::CurrentUser;
use crate::domain::media::Connector;
use crate::domain::permissions::{Action, Chain, ScopeType};
use crate::domain::templates::{generate, grid_for, suggest, Face, Group, LoosePort};
use crate::error::{AppError, AppResult};
use crate::hierarchy;
use crate::middleware::RequestCtx;
use crate::state::AppState;
use crate::util::now_ts;

fn loose(p: &PortRow) -> LoosePort {
    LoosePort {
        code: p.code.clone(),
        face: Face::parse(&p.face).unwrap_or(Face::Front),
        power: p.medium == "power",
        passive: p.role == "passive",
        kind: format!(
            "{}|{}|{}|{}|{}|{}",
            p.connector.as_deref().unwrap_or(""),
            p.medium,
            p.role,
            p.requires_permanent,
            p.fiber_mode.as_deref().unwrap_or(""),
            p.outlet_group.unwrap_or(0),
        ),
    }
}

/// Grid row and column of each port, by port id. Ports that don't fit
/// their device's face are left out.
pub async fn positions(
    conn: &mut SqliteConnection,
    rows: &[PortRow],
) -> AppResult<HashMap<i64, (u16, u16)>> {
    let mut by_device: HashMap<i64, Vec<&PortRow>> = HashMap::new();
    for r in rows {
        by_device.entry(r.device_id).or_default().push(r);
    }
    let ids: Vec<i64> = by_device.keys().copied().collect();
    let mut q = QueryBuilder::new(
        "SELECT id, template_id, COALESCE(u_height_half, CASE WHEN rack_id IS NOT NULL THEN 2 END) FROM devices WHERE id IN (",
    );
    push_ids(&mut q, &ids);
    let devices: Vec<(i64, Option<i64>, Option<i64>)> =
        q.build_query_as().fetch_all(&mut *conn).await?;

    let mut templates: HashMap<i64, Prepared> = HashMap::new();
    let mut out = HashMap::new();
    for (id, template_id, height) in devices {
        let grid = grid_for(height);
        if let Some(t) = template_id {
            if let hash_map::Entry::Vacant(e) = templates.entry(t) {
                e.insert(load_prepared(conn, t).await?.1);
            }
        }
        let template = template_id.and_then(|t| templates.get(&t));
        let placed: HashMap<&str, (u16, u16)> = template
            .map(|p| {
                p.ports
                    .iter()
                    .filter(|g| g.row < grid.rows && g.col < grid.cols)
                    .map(|g| (g.code.as_str(), (g.row, g.col)))
                    .collect()
            })
            .unwrap_or_default();
        let mut ports = by_device.remove(&id).unwrap_or_default();
        ports.sort_by_key(|p| (p.sort_order, p.id));
        let mut rest: Vec<&PortRow> = Vec::new();
        for p in ports {
            match placed.get(p.code.as_str()).filter(|_| p.from_template) {
                Some(at) => {
                    out.insert(p.id, *at);
                }
                None => rest.push(p),
            }
        }
        if rest.is_empty() {
            continue;
        }
        let taken: &[Group] = template.map(|p| p.groups.as_slice()).unwrap_or_default();
        let wanted: Vec<LoosePort> = rest.iter().map(|p| loose(p)).collect();
        let s = suggest(&wanted, taken, grid);
        let made = generate(&s.groups, &s.overrides, grid)
            .map_err(|e| AppError::internal(format!("automatic layout: {e}")))?;
        let at: HashMap<&str, (u16, u16)> = made
            .iter()
            .map(|g| (g.code.as_str(), (g.row, g.col)))
            .collect();
        out.extend(
            rest.iter()
                .filter_map(|p| at.get(p.code.as_str()).map(|xy| (p.id, *xy))),
        );
    }
    Ok(out)
}

// ---------------------------------------------------------------- the editor

#[derive(sqlx::FromRow)]
struct Head {
    code: String,
    name: Option<String>,
    device_type: String,
    type_label: String,
    manufacturer: Option<String>,
    model: Option<String>,
    template_id: Option<i64>,
    u_half: Option<i64>,
    depth: Option<String>,
}

/// A device's layout as it is now.
struct Current {
    head: Head,
    /// Its template; None when the layout is an automatic one.
    row: Option<TemplateRow>,
    /// The stored template, when there is one.
    old: Option<Prepared>,
    template: TemplateIn,
    ports: Value,
    /// Codes of ports the layout doesn't hold.
    left_out: Vec<String>,
    /// Changes whenever the layout does.
    version: String,
}

/// A template group with the attributes of one of its ports.
fn group_like(g: &Group, p: &PortRow) -> GroupIn {
    // What a cage holds belongs to each port, not to the layout.
    let cage = matches!(
        p.connector.as_deref().and_then(Connector::parse),
        Some(Connector::Cage(_))
    );
    GroupIn {
        face: g.face.as_str().into(),
        grid_row: g.grid_row,
        grid_col: g.grid_col,
        rows: g.rows,
        cols: g.cols,
        prefix: g.prefix.clone(),
        numbering: Some(g.numbering.as_str().into()),
        start: Some(g.start),
        start_fixed: true,
        connector: p.connector.clone(),
        medium: (!cage).then(|| p.medium.clone()),
        fiber_mode: p.fiber_mode.clone().filter(|_| !cage),
        role: Some(p.role.clone()),
        requires_permanent: Some(p.requires_permanent),
        speed: p.speed,
        outlet_group: p.outlet_group,
        ..Default::default()
    }
}

async fn current_layout(conn: &mut SqliteConnection, id: i64) -> AppResult<Current> {
    let head = sqlx::query_as::<_, Head>(
        "SELECT d.code, d.name, t.key AS device_type, t.label AS type_label, d.manufacturer, d.model, d.template_id,
                COALESCE(d.u_height_half, CASE WHEN d.rack_id IS NOT NULL THEN 2 END) AS u_half, d.depth
         FROM devices d JOIN device_types t ON t.id = d.device_type_id WHERE d.id = ?",
    )
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    let ports = port_rows(conn, id).await?;
    let list = |made: &[crate::domain::templates::Generated]| {
        json!(made
            .iter()
            .map(|g| json!({ "index": g.index, "code": g.code, "face": g.face.as_str(), "row": g.row, "col": g.col, "group": g.group }))
            .collect::<Vec<_>>())
    };
    if let Some(t) = head.template_id {
        let (row, old) = load_prepared(conn, t).await?;
        return Ok(Current {
            head,
            template: old.t.clone(),
            ports: list(&old.ports),
            left_out: ports
                .iter()
                .filter(|p| !p.from_template)
                .map(|p| p.code.clone())
                .collect(),
            version: format!("{}.{}", row.id, row.version),
            row: Some(row),
            old: Some(old),
        });
    }
    // A port without a connector can't be described by a layout.
    let (known, odd): (Vec<&PortRow>, Vec<&PortRow>) = ports
        .iter()
        .partition(|p| p.connector.is_some() || p.medium == "wireless");
    let grid = grid_for(head.u_half);
    let wanted: Vec<LoosePort> = known.iter().map(|p| loose(p)).collect();
    let s = suggest(&wanted, &[], grid);
    let made = generate(&s.groups, &s.overrides, grid)
        .map_err(|e| AppError::internal(format!("automatic layout: {e}")))?;
    let mut left_out = s.left_out;
    left_out.extend(odd.iter().map(|p| p.code.clone()));
    let model = [&head.manufacturer, &head.model]
        .into_iter()
        .flatten()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    let name = if model.is_empty() {
        head.type_label.clone()
    } else {
        model
    };
    let changed = ports.iter().map(|p| p.updated_at.as_str()).max();
    let template = TemplateIn {
        name,
        device_type: head.device_type.clone(),
        manufacturer: head.manufacturer.clone(),
        model: head.model.clone(),
        u_height: head.u_half.map(|h| h as f64 / 2.0),
        depth: head.depth.clone(),
        power: load_device_power(conn, id).await?,
        port_groups: s
            .groups
            .iter()
            .zip(&s.kinds)
            .map(|(g, &k)| group_like(g, known[k]))
            .collect(),
        port_overrides: s
            .overrides
            .into_iter()
            .map(|(port_index, code)| OverrideIn { port_index, code })
            .collect(),
        ..Default::default()
    };
    Ok(Current {
        template,
        ports: list(&made),
        left_out,
        version: format!("0.{}.{}", ports.len(), changed.unwrap_or_default()),
        head,
        row: None,
        old: None,
    })
}

/// The project's devices that share a device's layout, itself included.
async fn mates(
    conn: &mut SqliteConnection,
    project_id: i64,
    id: i64,
    template: Option<i64>,
) -> AppResult<Vec<(i64, String)>> {
    Ok(sqlx::query_as(
        "SELECT id, COALESCE(name, code) FROM devices WHERE project_id = ? AND (id = ? OR template_id = ?) ORDER BY id",
    )
    .bind(project_id)
    .bind(id)
    .bind(template)
    .fetch_all(conn)
    .await?)
}

pub async fn get_one(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let placed = hierarchy::get(&mut conn, ScopeType::Device, id).await?;
    require(&current, Action::Read, &placed.chain)?;
    // Layouts belong to the project's library, like templates.
    let can_edit = current
        .principal
        .can(Action::Write, &Chain::project(placed.project_id));
    let l = current_layout(&mut conn, id).await?;
    let mut same = mates(&mut conn, placed.project_id, id, l.head.template_id).await?;
    if !can_edit {
        // They may not be allowed to see the others.
        same.retain(|m| m.0 == id);
    }
    // Names of ports outside the layout on any of these devices, so that new
    // blocks don't reuse them.
    let mut q = QueryBuilder::new(
        "SELECT DISTINCT code FROM ports WHERE from_template = 0 AND device_id IN (",
    );
    push_ids(&mut q, &same.iter().map(|m| m.0).collect::<Vec<_>>());
    q.push(" ORDER BY code");
    let reserved: Vec<String> = match l.row {
        Some(_) => q.build_query_scalar().fetch_all(&mut *conn).await?,
        None => l.left_out.clone(),
    };
    let source = match &l.row {
        None => "none",
        Some(r) if r.project_id.is_none() => "builtin",
        Some(_) => "template",
    };
    let grid = grid_for(l.row.as_ref().map_or(l.head.u_half, |r| r.u_height_half));
    Ok(Json(json!({
        "template": l.template,
        "grid": { "rows": grid.rows, "cols": grid.cols },
        "ports": l.ports,
        "source": source,
        "version": l.version,
        "mates": same.into_iter().map(|(id, name)| json!({ "id": id, "name": name })).collect::<Vec<_>>(),
        "left_out": l.left_out,
        "reserved": reserved,
        "can_edit": can_edit,
    })))
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    /// Every device of the project with this layout.
    Model,
    /// Just this device.
    Device,
}

#[derive(Deserialize)]
pub struct SaveBody {
    template: TemplateIn,
    scope: Scope,
    version: String,
    /// Go ahead although ports or cables are removed: `confirm` from the
    /// answer that listed them.
    #[serde(default)]
    confirm: Option<String>,
}

#[derive(Deserialize)]
pub struct SaveQuery {
    #[serde(default)]
    dry_run: bool,
}

/// The first of `name` (unless it's for `one` device of several),
/// "name (device)", "name (device) 2"… that's free.
async fn free_name(
    conn: &mut SqliteConnection,
    project_id: i64,
    name: &str,
    device: &str,
    one: bool,
) -> AppResult<String> {
    let taken: Vec<String> =
        sqlx::query_scalar("SELECT name FROM device_templates WHERE project_id = ?")
            .bind(project_id)
            .fetch_all(conn)
            .await?;
    let with = |end: &str| -> String {
        let room = 80usize.saturating_sub(end.chars().count());
        let start: String = name.chars().take(room).collect();
        format!("{}{end}", start.trim_end())
    };
    let device: String = device.chars().take(40).collect();
    let options = [String::new(), format!(" ({device})")]
        .into_iter()
        .skip(usize::from(one))
        .chain((2..).map(|n| format!(" ({device}) {n}")));
    for end in options {
        let n = with(&end);
        if !taken.contains(&n) {
            return Ok(n);
        }
    }
    Err(AppError::internal("no free template name"))
}

/// What a save is about to do.
struct Plan {
    project_id: i64,
    l: Current,
    /// How many devices share the layout.
    same: usize,
    devices: Vec<i64>,
    old: Prepared,
    new: Prepared,
}

impl Plan {
    /// The template to change; None when a new one is made.
    fn in_place(&self) -> Option<&TemplateRow> {
        self.l
            .row
            .as_ref()
            .filter(|r| r.project_id.is_some() && self.devices.len() == self.same)
    }

    /// Every port stays, and stays what it is: no cable can be affected.
    fn removes_nothing(&self) -> bool {
        let new: HashMap<&str, usize> = self
            .new
            .ports
            .iter()
            .map(|g| (g.code.as_str(), g.group))
            .collect();
        self.old.ports.iter().all(|g| {
            let o = &self.old.values[g.group];
            new.get(g.code.as_str()).is_some_and(|&n| {
                let v = &self.new.values[n];
                o.connector == v.connector
                    && o.medium == v.medium
                    && o.transceiver.map(|t| t.name) == v.transceiver.map(|t| t.name)
                    && o.role == v.role
            })
        })
    }
}

/// Checks the person's rights and the request, and works out the new layout.
async fn plan(
    conn: &mut SqliteConnection,
    current: &CurrentUser,
    id: i64,
    body: &SaveBody,
) -> AppResult<Plan> {
    let placed = hierarchy::get(conn, ScopeType::Device, id).await?;
    require(current, Action::Read, &placed.chain)?;
    let project_id = placed.project_id;
    require(current, Action::Write, &Chain::project(project_id))?;
    let mut l = current_layout(conn, id).await?;
    if l.version != body.version {
        return Err(AppError::Conflict(
            "Someone else changed this layout. Reload to see it.".into(),
        ));
    }
    // Only the layout comes from the request, and a height where there is none.
    let mut input = l.template.clone();
    if input.u_height.is_none() && l.head.u_half.is_none() {
        input.u_height = body.template.u_height;
    }
    input.port_groups = body.template.port_groups.clone();
    input.port_overrides = body.template.port_overrides.clone();
    input.elements = body.template.elements.clone();
    let same = mates(conn, project_id, id, l.head.template_id).await?;
    let devices: Vec<i64> = match body.scope {
        Scope::Model => same.iter().map(|m| m.0).collect(),
        Scope::Device => vec![id],
    };
    let one = devices.len() < same.len();
    if one || l.row.as_ref().is_none_or(|r| r.project_id.is_none()) {
        let device = l.head.name.as_deref().unwrap_or(&l.head.code);
        input.name = free_name(conn, project_id, &input.name, device, one).await?;
    }
    let old = match l.old.take() {
        Some(old) => old,
        None => prepare(conn, Some(project_id), l.template.clone()).await?,
    };
    let new = prepare(conn, Some(project_id), input).await?;
    Ok(Plan {
        project_id,
        l,
        same: same.len(),
        devices,
        old,
        new,
    })
}

/// Stands for the exact ports and cables a save removes.
fn removal_list(impacts: &[(i64, DeviceImpact)]) -> String {
    let all: Vec<_> = impacts.iter().map(|(d, i)| (d, i.removals())).collect();
    hex::encode(Sha256::digest(serde_json::to_vec(&all).unwrap_or_default()))
}

pub async fn update(
    State(state): State<AppState>,
    Extension(ctx): Extension<RequestCtx>,
    current: CurrentUser,
    Path(id): Path<i64>,
    Query(q): Query<SaveQuery>,
    JsonBody(body): JsonBody<SaveBody>,
) -> AppResult<(StatusCode, Json<Value>)> {
    // Most changes only move things: say so without waiting for the lock
    // that saving takes, or making others wait.
    if q.dry_run {
        let mut conn = state.pool.acquire().await?;
        let plan = plan(&mut conn, &current, id, &body).await?;
        if plan.removes_nothing() {
            return Ok((
                StatusCode::OK,
                Json(
                    json!({ "dry_run": true, "needs_confirmation": false, "devices": [], "template_id": plan.in_place().map(|r| r.id) }),
                ),
            ));
        }
    }
    let mut tx = crate::db::begin(&state.pool).await?;
    let plan = plan(&mut tx, &current, id, &body).await?;
    let in_place = plan.in_place();
    let Plan {
        project_id,
        l,
        devices,
        old,
        new,
        ..
    } = &plan;
    let project_id = *project_id;
    let template_id = store(&mut tx, in_place.map(|r| r.id), Some(project_id), None, new).await?;
    let new_row = load_row(&mut tx, template_id).await?;

    // Without a template before, the ports shown in the layout are its ports.
    if l.row.is_none() {
        let mut u = QueryBuilder::new("UPDATE ports SET from_template = 1 WHERE device_id = ");
        u.push_bind(id);
        if !l.left_out.is_empty() {
            u.push(" AND code NOT IN (");
            let mut sep = u.separated(", ");
            for c in &l.left_out {
                sep.push_bind(c);
            }
            u.push(")");
        }
        u.build().execute(&mut *tx).await?;
    }
    let mut impacts = Vec::new();
    for &d in devices {
        if old.u_half.is_none() && new.u_half.is_some() {
            sqlx::query(
                "UPDATE devices SET u_height_half = ? WHERE id = ? AND u_height_half IS NULL AND rack_id IS NULL",
            )
            .bind(new.u_half)
            .bind(d)
            .execute(&mut *tx)
            .await?;
        }
        if in_place.is_none() {
            sqlx::query("UPDATE devices SET template_id = ?, updated_at = ? WHERE id = ?")
                .bind(template_id)
                .bind(now_ts())
                .bind(d)
                .execute(&mut *tx)
                .await?;
        }
        // A port added by hand joins the layout when its name is in it.
        for g in new.ports.chunks(500) {
            let mut u = QueryBuilder::new("UPDATE ports SET from_template = 1 WHERE device_id = ");
            u.push_bind(d);
            u.push(" AND from_template = 0 AND code IN (");
            let mut sep = u.separated(", ");
            for p in g {
                sep.push_bind(&p.code);
            }
            u.push(")");
            u.build().execute(&mut *tx).await?;
        }
        impacts.push((d, sync_device(&mut tx, d, old, new, new_row.version).await?));
    }
    let destructive = impacts.iter().any(|(_, i)| i.destructive());
    let changed: Vec<&DeviceImpact> = impacts.iter().map(|(_, i)| i).filter(|i| i.any()).collect();
    let mut report = json!({
        "dry_run": q.dry_run,
        "needs_confirmation": destructive,
        "devices": changed,
        "template_id": template_id,
        // Sent back to go ahead with exactly this.
        "confirm": destructive.then(|| removal_list(&impacts)),
    });
    if q.dry_run {
        tx.rollback().await?;
        report["template_id"] = json!(in_place.map(|r| r.id));
        return Ok((StatusCode::OK, Json(report)));
    }
    if destructive && report["confirm"].as_str() != body.confirm.as_deref() {
        tx.rollback().await?;
        report["template_id"] = json!(in_place.map(|r| r.id));
        report["error"] = json!("This removes ports or cables. Check the list first.");
        return Ok((StatusCode::CONFLICT, Json(report)));
    }

    let (action, changes) = match (in_place, &l.row) {
        (Some(r), _) => (
            "update",
            json!({ "version": [r.version, new_row.version], "ports": [old.ports.len(), new.ports.len()],
                    "devices": report["devices"] }),
        ),
        (None, Some(r)) => (
            "create",
            json!({ "copied_from": r.name, "ports": new.ports.len() }),
        ),
        (None, None) => (
            "create",
            json!({ "device_type": new_row.device_type_key, "ports": new.ports.len() }),
        ),
    };
    audit::record(
        &mut tx,
        &ctx,
        Some(current.actor_ref()),
        Entry::new(action, "device_template", Some(template_id))
            .path(new_row.name.clone())
            .project(Some(project_id))
            .changes(changes),
    )
    .await?;
    if in_place.is_none() {
        for (d, i) in &impacts {
            audit::record(
                &mut tx,
                &ctx,
                Some(current.actor_ref()),
                Entry::new("update", "device", Some(*d))
                    .path(i.path.clone())
                    .project(Some(project_id))
                    .changes(
                        json!({ "template_id": [l.head.template_id, template_id], "layout": i }),
                    ),
            )
            .await?;
        }
    }
    tx.commit().await?;
    Ok((StatusCode::OK, Json(report)))
}
