//! About Rackpath: the version running here and the newest release on
//! GitHub. GitHub is only asked when someone opens the About page, at most
//! once an hour, and never when RACKPATH_UPDATE_CHECK is false.

use std::time::{Duration, Instant};

use axum::extract::State;
use axum::Json;
use reqwest::header::HeaderMap;
use serde_json::{json, Value};

use crate::auth::CurrentUser;
use crate::error::AppResult;
use crate::imports::http::Http;
use crate::state::AppState;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST: &str = "/repos/Stevy2191/Rackpath/releases/latest";

/// What the last look-up found.
pub struct LatestRelease {
    asked: Instant,
    found: Found,
}

#[derive(Clone, Debug, PartialEq)]
enum Found {
    Version(String),
    /// Nothing has been released yet.
    Nothing,
    Failed,
}

impl LatestRelease {
    fn is_fresh(&self) -> bool {
        // A failed look-up is tried again sooner.
        let minutes = if self.found == Found::Failed { 5 } else { 60 };
        self.asked.elapsed() < Duration::from_secs(minutes * 60)
    }
}

/// "v2.1.0" or "2.1.0" as numbers; None for anything else.
fn parse(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.strip_prefix('v').unwrap_or(version).split('.');
    let mut next = || {
        let p = parts.next()?;
        p.bytes()
            .all(|b| b.is_ascii_digit())
            .then(|| p.parse().ok())?
    };
    let numbers = [next()?, next()?, next()?];
    parts.next().is_none().then_some(numbers)
}

fn is_newer(latest: &str, running: &str) -> bool {
    match (parse(latest), parse(running)) {
        (Some(l), Some(r)) => l > r,
        _ => false,
    }
}

async fn ask(api: &str) -> Found {
    let look = async {
        let reply = Http::new(api, true)?.get(LATEST, &HeaderMap::new()).await?;
        if reply.status == 404 {
            return Ok(Found::Nothing);
        }
        let tag = reply.json().filter(|_| reply.ok()).and_then(|v| {
            let [a, b, c] = parse(v.get("tag_name")?.as_str()?)?;
            Some(format!("{a}.{b}.{c}"))
        });
        Ok::<_, String>(tag.map_or(Found::Failed, Found::Version))
    };
    match tokio::time::timeout(Duration::from_secs(10), look).await {
        Ok(Ok(found)) => found,
        _ => Found::Failed,
    }
}

/// GET /api/about
pub async fn about(_user: CurrentUser) -> Json<Value> {
    Json(json!({ "version": VERSION }))
}

/// GET /api/about/latest: `state` is `off`, `failed`, `none` (no releases),
/// `current` or `update`.
pub async fn latest(State(state): State<AppState>, _user: CurrentUser) -> AppResult<Json<Value>> {
    let Some(api) = &state.config.release_api else {
        return Ok(Json(json!({ "state": "off", "latest": null })));
    };
    // Held while asking, so several people opening the page ask once.
    let mut kept = state.latest_release.lock().await;
    if !kept.as_ref().is_some_and(LatestRelease::is_fresh) {
        *kept = Some(LatestRelease {
            found: ask(api).await,
            asked: Instant::now(),
        });
    }
    let found = kept.as_ref().map(|k| k.found.clone());
    let (name, version) = match found {
        Some(Found::Version(v)) if is_newer(&v, VERSION) => ("update", Some(v)),
        Some(Found::Version(v)) => ("current", Some(v)),
        Some(Found::Nothing) => ("none", None),
        _ => ("failed", None),
    };
    Ok(Json(json!({ "state": name, "latest": version })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_as_numbers() {
        assert!(is_newer("v2.10.0", "2.9.3"));
        assert!(is_newer("3.0.0", "2.99.99"));
        assert!(!is_newer("v2.1.0", "2.1.0"));
        assert!(!is_newer("v2.0.9", "2.1.0"));
    }

    #[test]
    fn only_plain_versions_count() {
        assert_eq!(parse("v2.1.0"), Some([2, 1, 0]));
        for bad in ["", "v2.1", "2.1.0.0", "2.1.0-rc1", "2..0", "+2.1.0", "x"] {
            assert_eq!(parse(bad), None, "{bad}");
        }
        assert!(parse(VERSION).is_some());
    }
}
