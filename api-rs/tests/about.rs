//! The About page: this version and the newest release.

mod common;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use axum::http::StatusCode as Status;
use axum::{routing::get, Json, Router};
use common::{client, spawn, spawn_with_releases};
use reqwest::StatusCode;
use serde_json::{json, Value};

/// A stand-in for GitHub that counts how often it's asked.
async fn github(status: u16, body: Value) -> (String, Arc<AtomicUsize>) {
    let asked = Arc::new(AtomicUsize::new(0));
    let count = asked.clone();
    let router = Router::new().route(
        "/repos/Stevy2191/Rackpath/releases/latest",
        get(move || async move {
            count.fetch_add(1, Ordering::SeqCst);
            (Status::from_u16(status).unwrap(), Json(body))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (format!("http://{addr}"), asked)
}

async fn latest(status: u16, body: Value) -> Value {
    let (url, _) = github(status, body).await;
    let app = spawn_with_releases(&url).await;
    let c = app.owner().await;
    let (s, v) = app.get(&c, "/api/about/latest").await;
    assert_eq!(s, StatusCode::OK);
    v
}

#[tokio::test]
async fn shows_the_newest_release() {
    let running = env!("CARGO_PKG_VERSION");
    assert_eq!(
        latest(200, json!({ "tag_name": "v999.0.1" })).await,
        json!({ "state": "update", "latest": "999.0.1" })
    );
    assert_eq!(
        latest(200, json!({ "tag_name": format!("v{running}") })).await,
        json!({ "state": "current", "latest": running })
    );
    let none = json!({ "state": "none", "latest": null });
    assert_eq!(latest(404, json!({})).await, none);
    let failed = json!({ "state": "failed", "latest": null });
    assert_eq!(latest(500, json!({ "tag_name": "v999.0.0" })).await, failed);
    assert_eq!(
        latest(200, json!({ "tag_name": "<b>new</b>" })).await,
        failed
    );
}

#[tokio::test]
async fn asks_github_once_an_hour_and_only_for_signed_in_users() {
    let (url, asked) = github(200, json!({ "tag_name": "v999.0.0" })).await;
    let app = spawn_with_releases(&url).await;
    for path in ["/api/about", "/api/about/latest"] {
        assert_eq!(app.get(&client(), path).await.0, StatusCode::UNAUTHORIZED);
    }
    let c = app.owner().await;
    let (_, v) = app.get(&c, "/api/about").await;
    assert_eq!(v["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(asked.load(Ordering::SeqCst), 0);
    for _ in 0..3 {
        app.get(&c, "/api/about/latest").await;
    }
    assert_eq!(asked.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn can_be_turned_off() {
    let app = spawn().await;
    let c = app.owner().await;
    let (_, v) = app.get(&c, "/api/about/latest").await;
    assert_eq!(v, json!({ "state": "off", "latest": null }));
}
