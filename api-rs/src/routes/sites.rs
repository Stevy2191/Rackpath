//! Sites: the places a project's network lives (a home, an office, the
//! fairgrounds). A site holds buildings (locations) and devices; a device
//! belongs to a site whether or not it is in a rack.
//!
//! * A device in a building takes the building's site. Devices that aren't
//!   in any building keep their own site (`devices.site_id`).
//! * `ip_block` is the site's address block (10.10.0.0/16); blocks of one
//!   project's sites may not overlap.
//! * A site can only be deleted once it holds no buildings and no devices.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::{Extension, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{FromRow, SqliteConnection};

use super::places::{check_len, merge_text};
use super::{require, JsonBody};
use crate::audit::{self, Entry};
use crate::auth::CurrentUser;
use crate::domain::ip::parse_cidr;
use crate::domain::naming::{code_from_name, next_free_code, normalize_code, unique_variant};
use crate::domain::permissions::{Action, Chain};
use crate::error::{AppError, AppResult};
use crate::middleware::RequestCtx;
use crate::state::AppState;
use crate::util::now_ts;

/// The site a device belongs to: its building's site, or its own when it
/// isn't in a building. Expects the device as `d`.
#[macro_export]
macro_rules! device_site_sql {
    () => {
        "COALESCE((SELECT l.site_id FROM search_entries se JOIN locations l ON l.id = se.location_id \
         WHERE se.kind = 'device' AND se.ref_id = d.id), d.site_id)"
    };
}

#[derive(FromRow, Serialize, Clone)]
pub struct Site {
    pub id: i64,
    pub project_id: i64,
    pub code: String,
    pub name: String,
    pub ip_block: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

macro_rules! site_columns {
    () => {
        "id, project_id, code, name, ip_block, address, notes, created_at, updated_at"
    };
}

async fn load_site(conn: &mut SqliteConnection, id: i64) -> AppResult<Site> {
    sqlx::query_as::<_, Site>(concat!(
        "SELECT ",
        site_columns!(),
        " FROM sites WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// The building and site something sits in, for breadcrumbs:
/// `{"building": {id, code, name} | null, "site": {id, name} | null}`.
/// `kind` is a search-entry kind (location, floor, room, rack, device).
pub async fn trail(conn: &mut SqliteConnection, kind: &str, id: i64) -> AppResult<Value> {
    #[derive(FromRow)]
    struct Row {
        building_id: i64,
        code: String,
        name: Option<String>,
        site_id: Option<i64>,
        site_name: Option<String>,
    }
    let row: Option<Row> = sqlx::query_as(
        "SELECT l.id AS building_id, l.code, l.name, s.id AS site_id, s.name AS site_name FROM search_entries e
         JOIN locations l ON l.id = COALESCE(e.location_id, CASE WHEN e.kind = 'location' THEN e.ref_id END)
         LEFT JOIN sites s ON s.id = l.site_id
         WHERE e.kind = ? AND e.ref_id = ?",
    )
    .bind(kind)
    .bind(id)
    .fetch_optional(conn)
    .await?;
    Ok(match row {
        Some(r) => json!({
            "building": { "id": r.building_id, "code": r.code, "name": r.name },
            "site": r.site_id.map(|sid| json!({ "id": sid, "name": r.site_name })),
        }),
        None => json!({ "building": null, "site": null }),
    })
}

/// Checks that a site exists in the project; returns its name.
pub async fn check_site(
    conn: &mut SqliteConnection,
    project_id: i64,
    site_id: i64,
) -> AppResult<String> {
    let row: Option<(i64, String)> =
        sqlx::query_as("SELECT project_id, name FROM sites WHERE id = ?")
            .bind(site_id)
            .fetch_optional(conn)
            .await?;
    match row {
        Some((p, name)) if p == project_id => Ok(name),
        Some(_) => Err(AppError::bad("That site belongs to another project")),
        None => Err(AppError::bad("Site not found")),
    }
}

/// The project's site when it has exactly one (a sensible home for devices
/// that arrive without one).
pub async fn only_site(conn: &mut SqliteConnection, project_id: i64) -> AppResult<Option<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT CASE WHEN COUNT(*) = 1 THEN MIN(id) END FROM sites WHERE project_id = ?",
    )
    .bind(project_id)
    .fetch_one(conn)
    .await?)
}

/// The site an address belongs to: the one whose IP block holds it, else
/// the project's only site.
pub async fn site_for_address(
    conn: &mut SqliteConnection,
    project_id: i64,
    addr: crate::domain::ip::Addr,
) -> AppResult<Option<i64>> {
    let sites: Vec<(i64, Option<String>)> =
        sqlx::query_as("SELECT id, ip_block FROM sites WHERE project_id = ?")
            .bind(project_id)
            .fetch_all(&mut *conn)
            .await?;
    for (id, block) in &sites {
        if block
            .as_deref()
            .and_then(|b| parse_cidr(b).ok())
            .is_some_and(|b| b.contains(addr))
        {
            return Ok(Some(*id));
        }
    }
    Ok(if sites.len() == 1 {
        Some(sites[0].0)
    } else {
        None
    })
}

/// Normalises an address block and checks it doesn't overlap another site's.
async fn check_block(
    conn: &mut SqliteConnection,
    project_id: i64,
    self_id: Option<i64>,
    block: Option<String>,
) -> AppResult<Option<String>> {
    let Some(text) = block else { return Ok(None) };
    let cidr = parse_cidr(&text).map_err(AppError::bad)?;
    let others: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, ip_block FROM sites WHERE project_id = ? AND id <> ? AND ip_block IS NOT NULL",
    )
    .bind(project_id)
    .bind(self_id.unwrap_or(-1))
    .fetch_all(conn)
    .await?;
    for (name, other) in others {
        if parse_cidr(&other).is_ok_and(|o| o.overlaps(&cidr)) {
            return Err(AppError::Conflict(format!(
                "{cidr} overlaps {name}'s block ({other})"
            )));
        }
    }
    Ok(Some(cidr.to_string()))
}

#[derive(FromRow)]
struct Counts {
    id: i64,
    buildings: i64,
    racks: i64,
    devices: i64,
}

async fn counts(conn: &mut SqliteConnection, project_id: i64) -> AppResult<Vec<Counts>> {
    Ok(sqlx::query_as::<_, Counts>(concat!(
        "SELECT s.id,
                (SELECT COUNT(*) FROM locations l WHERE l.site_id = s.id) AS buildings,
                (SELECT COUNT(*) FROM search_entries e JOIN locations l ON l.id = e.location_id
                 WHERE e.kind = 'rack' AND l.site_id = s.id) AS racks,
                (SELECT COUNT(*) FROM devices d WHERE d.project_id = s.project_id AND ",
        device_site_sql!(),
        " = s.id) AS devices
         FROM sites s WHERE s.project_id = ?"
    ))
    .bind(project_id)
    .fetch_all(conn)
    .await?)
}

fn with_counts(site: &Site, c: Option<&Counts>) -> Value {
    let mut v = serde_json::to_value(site).unwrap_or_default();
    v["counts"] = json!({
        "buildings": c.map_or(0, |c| c.buildings),
        "racks": c.map_or(0, |c| c.racks),
        "devices": c.map_or(0, |c| c.devices),
    });
    v
}

pub async fn list_sites(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(project_id): Path<i64>,
) -> AppResult<Json<Vec<Value>>> {
    require(&current, Action::Read, &Chain::project(project_id))?;
    let mut conn = state.pool.acquire().await?;
    let sites = sqlx::query_as::<_, Site>(concat!(
        "SELECT ",
        site_columns!(),
        " FROM sites WHERE project_id = ? ORDER BY name COLLATE NOCASE, id"
    ))
    .bind(project_id)
    .fetch_all(&mut *conn)
    .await?;
    let counts = counts(&mut conn, project_id).await?;
    Ok(Json(
        sites
            .iter()
            .map(|s| with_counts(s, counts.iter().find(|c| c.id == s.id)))
            .collect(),
    ))
}

pub async fn get_site(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let site = load_site(&mut conn, id).await?;
    let chain = Chain::project(site.project_id);
    require(&current, Action::Read, &chain)?;
    let counts = counts(&mut conn, site.project_id).await?;
    let mut v = with_counts(&site, counts.iter().find(|c| c.id == id));
    v["can_edit"] = json!(current.principal.can(Action::Write, &chain));
    Ok(Json(v))
}

#[derive(Deserialize, Default)]
pub struct SiteFields {
    code: Option<String>,
    name: Option<String>,
    /// "" clears.
    ip_block: Option<String>,
    address: Option<String>,
    notes: Option<String>,
}

async fn taken_codes(
    conn: &mut SqliteConnection,
    project_id: i64,
    self_id: i64,
) -> AppResult<Vec<String>> {
    Ok(
        sqlx::query_scalar("SELECT code FROM sites WHERE project_id = ? AND id <> ?")
            .bind(project_id)
            .bind(self_id)
            .fetch_all(conn)
            .await?,
    )
}

pub async fn create_site(
    State(state): State<AppState>,
    Extension(ctx): Extension<RequestCtx>,
    current: CurrentUser,
    Path(project_id): Path<i64>,
    JsonBody(body): JsonBody<SiteFields>,
) -> AppResult<(StatusCode, Json<Value>)> {
    require(&current, Action::Write, &Chain::project(project_id))?;
    let name = merge_text(body.name, None).ok_or_else(|| AppError::bad("Name is required"))?;
    check_len("Name", &Some(name.clone()), 100)?;
    let address = merge_text(body.address, None);
    check_len("Address", &address, 255)?;
    let notes = merge_text(body.notes, None);
    let mut tx = crate::db::begin(&state.pool).await?;
    let exists: Option<i64> = sqlx::query_scalar("SELECT id FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(&mut *tx)
        .await?;
    exists.ok_or(AppError::NotFound)?;
    let taken = taken_codes(&mut tx, project_id, -1).await?;
    let code = match body
        .code
        .as_deref()
        .map(str::trim)
        .filter(|c| !c.is_empty())
    {
        Some(c) => {
            let code = normalize_code(c).map_err(AppError::bad)?;
            if taken.iter().any(|t| t.eq_ignore_ascii_case(&code)) {
                return Err(AppError::Conflict(format!(
                    "{code} is already used by another site; try {}",
                    unique_variant(&code, &taken)
                )));
            }
            code
        }
        None => match code_from_name(&name) {
            Some(c) => unique_variant(&c, &taken),
            None => next_free_code("SITE", &taken),
        },
    };
    let block = check_block(&mut tx, project_id, None, merge_text(body.ip_block, None)).await?;
    let now = now_ts();
    let id = sqlx::query(
        "INSERT INTO sites (project_id, code, name, ip_block, address, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(project_id)
    .bind(&code)
    .bind(&name)
    .bind(&block)
    .bind(&address)
    .bind(&notes)
    .bind(&now)
    .bind(&now)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();
    audit::record(
        &mut tx,
        &ctx,
        Some(current.actor_ref()),
        Entry::new("create", "site", Some(id))
            .path(name.clone())
            .project(Some(project_id))
            .changes(json!({ "code": code, "name": name, "ip_block": block })),
    )
    .await?;
    let site = load_site(&mut tx, id).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(with_counts(&site, None))))
}

pub async fn update_site(
    State(state): State<AppState>,
    Extension(ctx): Extension<RequestCtx>,
    current: CurrentUser,
    Path(id): Path<i64>,
    JsonBody(body): JsonBody<SiteFields>,
) -> AppResult<Json<Value>> {
    let mut tx = crate::db::begin(&state.pool).await?;
    let old = load_site(&mut tx, id).await?;
    require(&current, Action::Write, &Chain::project(old.project_id))?;
    let name = match body.name {
        Some(n) => merge_text(Some(n), None).ok_or_else(|| AppError::bad("Name is required"))?,
        None => old.name.clone(),
    };
    check_len("Name", &Some(name.clone()), 100)?;
    let code = match body
        .code
        .as_deref()
        .map(str::trim)
        .filter(|c| !c.is_empty())
    {
        Some(c) => {
            let code = normalize_code(c).map_err(AppError::bad)?;
            let taken = taken_codes(&mut tx, old.project_id, id).await?;
            if taken.iter().any(|t| t.eq_ignore_ascii_case(&code)) {
                return Err(AppError::Conflict(format!(
                    "{code} is already used by another site; try {}",
                    unique_variant(&code, &taken)
                )));
            }
            code
        }
        None => old.code.clone(),
    };
    let block = match body.ip_block {
        None => old.ip_block.clone(),
        Some(b) => {
            check_block(&mut tx, old.project_id, Some(id), merge_text(Some(b), None)).await?
        }
    };
    let address = merge_text(body.address, old.address.clone());
    check_len("Address", &address, 255)?;
    let notes = merge_text(body.notes, old.notes.clone());
    sqlx::query(
        "UPDATE sites SET code = ?, name = ?, ip_block = ?, address = ?, notes = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&code)
    .bind(&name)
    .bind(&block)
    .bind(&address)
    .bind(&notes)
    .bind(now_ts())
    .bind(id)
    .execute(&mut *tx)
    .await?;
    // Buildings keep showing the site's current name.
    if name != old.name {
        sqlx::query("UPDATE locations SET site = ? WHERE site_id = ?")
            .bind(&name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    let new = load_site(&mut tx, id).await?;
    let mut changes = audit::diff(
        &serde_json::to_value(&old).unwrap_or_default(),
        &serde_json::to_value(&new).unwrap_or_default(),
        &[],
    );
    if let Some(o) = changes.as_object_mut() {
        o.remove("updated_at");
    }
    audit::record(
        &mut tx,
        &ctx,
        Some(current.actor_ref()),
        Entry::new("update", "site", Some(id))
            .path(new.name.clone())
            .project(Some(new.project_id))
            .changes(changes),
    )
    .await?;
    let counts = counts(&mut tx, new.project_id).await?;
    tx.commit().await?;
    Ok(Json(with_counts(&new, counts.iter().find(|c| c.id == id))))
}

pub async fn delete_site(
    State(state): State<AppState>,
    Extension(ctx): Extension<RequestCtx>,
    current: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<StatusCode> {
    let mut tx = crate::db::begin(&state.pool).await?;
    let site = load_site(&mut tx, id).await?;
    require(&current, Action::Write, &Chain::project(site.project_id))?;
    let c = counts(&mut tx, site.project_id).await?;
    if let Some(c) = c.iter().find(|c| c.id == id) {
        if c.buildings > 0 || c.devices > 0 {
            return Err(AppError::Conflict(format!(
                "{} still has {} building(s) and {} device(s). Move or delete them first.",
                site.name, c.buildings, c.devices
            )));
        }
    }
    sqlx::query("DELETE FROM sites WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut tx,
        &ctx,
        Some(current.actor_ref()),
        Entry::new("delete", "site", Some(id))
            .path(site.name.clone())
            .project(Some(site.project_id))
            .changes(json!({ "code": site.code, "name": site.name, "ip_block": site.ip_block })),
    )
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------- network

/// Whether a prefix belongs to a site: inside its block (and smaller than
/// it), or tied to one of its buildings.
fn in_site(
    block: Option<&crate::domain::ip::Cidr>,
    cidr: &str,
    location_site: Option<i64>,
    site_id: i64,
) -> bool {
    if location_site == Some(site_id) {
        return true;
    }
    match (block, parse_cidr(cidr)) {
        (Some(b), Ok(c)) => b.contains_cidr(&c) && c.len > b.len,
        _ => false,
    }
}

/// The site a prefix belongs to, for breadcrumbs: `{id, name}` or null.
pub async fn site_of_prefix(
    conn: &mut SqliteConnection,
    project_id: i64,
    cidr: &str,
    location_id: Option<i64>,
) -> AppResult<Value> {
    let location_site: Option<i64> = match location_id {
        Some(l) => sqlx::query_scalar("SELECT site_id FROM locations WHERE id = ?")
            .bind(l)
            .fetch_optional(&mut *conn)
            .await?
            .flatten(),
        None => None,
    };
    let sites: Vec<(i64, String, Option<String>)> =
        sqlx::query_as("SELECT id, name, ip_block FROM sites WHERE project_id = ?")
            .bind(project_id)
            .fetch_all(&mut *conn)
            .await?;
    for (id, name, block) in sites {
        let b = block.as_deref().and_then(|b| parse_cidr(b).ok());
        if in_site(b.as_ref(), cidr, location_site, id) {
            return Ok(json!({ "id": id, "name": name }));
        }
    }
    Ok(Value::Null)
}

/// The site's subnets: every prefix inside its block or tied to one of its
/// buildings, with its VLAN, usage and how many devices have an address in it.
pub async fn site_network(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let site = load_site(&mut conn, id).await?;
    let chain = Chain::project(site.project_id);
    require(&current, Action::Read, &chain)?;
    let block = site.ip_block.as_deref().and_then(|b| parse_cidr(b).ok());
    let building_sites: Vec<(i64, Option<i64>)> =
        sqlx::query_as("SELECT id, site_id FROM locations WHERE project_id = ?")
            .bind(site.project_id)
            .fetch_all(&mut *conn)
            .await?;
    let vlans: Vec<(i64, i64, String)> =
        sqlx::query_as("SELECT id, vid, name FROM vlans WHERE project_id = ?")
            .bind(site.project_id)
            .fetch_all(&mut *conn)
            .await?;
    let all = super::ipam::prefix_tree(&mut conn, site.project_id, None).await?;
    let mut subnets = Vec::new();
    for mut p in all {
        let cidr = p["cidr"].as_str().unwrap_or_default().to_string();
        let loc_site = p["location_id"]
            .as_i64()
            .and_then(|l| building_sites.iter().find(|(i, _)| *i == l))
            .and_then(|(_, s)| *s);
        if !in_site(block.as_ref(), &cidr, loc_site, id) {
            continue;
        }
        let pid = p["id"].as_i64().unwrap_or_default();
        let devices: i64 = sqlx::query_scalar(
            "SELECT COUNT(DISTINCT a.device_id) FROM ip_addresses a JOIN prefixes p ON p.id = ?
             WHERE a.device_id IS NOT NULL AND a.space_id = p.space_id AND a.family = p.family
               AND a.addr_bin BETWEEN p.net_start AND p.net_end",
        )
        .bind(pid)
        .fetch_one(&mut *conn)
        .await?;
        p["device_count"] = json!(devices);
        p["vlan"] = p["vlan_id"]
            .as_i64()
            .and_then(|v| vlans.iter().find(|(i, _, _)| *i == v))
            .map_or(
                Value::Null,
                |(_, vid, name)| json!({ "vid": vid, "name": name }),
            );
        subnets.push(p);
    }
    Ok(Json(json!({
        "ip_block": site.ip_block,
        "subnets": subnets,
        "can_edit": current.principal.can(Action::Write, &chain),
    })))
}

#[derive(Deserialize)]
pub struct NewVlan {
    vid: Option<i64>,
    name: Option<String>,
    /// Omitted: worked out from the site's block (10.10.0.0/16 + VLAN 20
    /// = 10.10.20.0/24).
    cidr: Option<String>,
}

/// Adds a VLAN to a site: the project's VLAN (made if it doesn't exist
/// yet) and its subnet inside the site's block.
pub async fn add_site_vlan(
    State(state): State<AppState>,
    Extension(ctx): Extension<RequestCtx>,
    current: CurrentUser,
    Path(id): Path<i64>,
    JsonBody(body): JsonBody<NewVlan>,
) -> AppResult<(StatusCode, Json<Value>)> {
    let mut tx = crate::db::begin(&state.pool).await?;
    let site = load_site(&mut tx, id).await?;
    require(&current, Action::Write, &Chain::project(site.project_id))?;
    let vid = body
        .vid
        .ok_or_else(|| AppError::bad("The VLAN number is required"))?;
    if !(1..=4094).contains(&vid) {
        return Err(AppError::bad("VLAN numbers run from 1 to 4094"));
    }
    let name = merge_text(body.name, None);
    let block = site.ip_block.as_deref().and_then(|b| parse_cidr(b).ok());
    let cidr = match merge_text(body.cidr, None) {
        Some(c) => parse_cidr(&c).map_err(AppError::bad)?,
        None => block
            .and_then(|b| b.vlan_subnet(vid as u16))
            .ok_or_else(|| {
                AppError::bad(if block.is_none() {
                    "Type the subnet: the site has no IP block to work it out from"
                } else {
                    "Type the subnet: it can't be worked out from the site's block for this VLAN number"
                })
            })?,
    };
    if let Some(b) = block {
        if !b.contains_cidr(&cidr) || cidr.len <= b.len {
            return Err(AppError::bad(format!(
                "{cidr} is outside {}'s block ({b})",
                site.name
            )));
        }
    }
    let existing: Option<i64> =
        sqlx::query_scalar("SELECT id FROM vlans WHERE project_id = ? AND vid = ?")
            .bind(site.project_id)
            .bind(vid)
            .fetch_optional(&mut *tx)
            .await?;
    let vlan_id = match existing {
        Some(v) => v,
        None => {
            let name = name
                .clone()
                .ok_or_else(|| AppError::bad("Give the VLAN a name"))?;
            super::vlans::create_vlan_in(
                &mut tx,
                &ctx,
                &current,
                site.project_id,
                super::vlans::VlanFields::new(vid, Some(name)),
            )
            .await?
            .id()
        }
    };
    let prefix = super::ipam::create_prefix_in(
        &mut tx,
        &ctx,
        &current,
        site.project_id,
        super::ipam::PrefixFields::for_vlan(cidr.to_string(), vlan_id, name),
    )
    .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(prefix)))
}
