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
    let mut tx = state.pool.begin().await?;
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
    let mut tx = state.pool.begin().await?;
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
    let mut tx = state.pool.begin().await?;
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
