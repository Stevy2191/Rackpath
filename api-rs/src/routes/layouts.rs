//! Where each port sits on its device: from the device's template, or an
//! automatic layout for ports nobody placed.

use std::collections::{hash_map::Entry, HashMap};

use sqlx::{QueryBuilder, SqliteConnection};

use super::ports::{push_ids, PortRow};
use super::templates::{load_prepared, Prepared};
use crate::domain::templates::{generate, grid_for, suggest, Face, Group, LoosePort};
use crate::error::{AppError, AppResult};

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
            if let Entry::Vacant(e) = templates.entry(t) {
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
