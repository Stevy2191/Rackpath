//! A device's port layout: read it, change it for one device or all of
//! the same model, and never lose a cable without being asked.

mod common;

use common::*;
use reqwest::{Client, Method, StatusCode};
use serde_json::{json, Value};

fn id(v: &Value) -> i64 {
    v["id"].as_i64().unwrap()
}

async fn post_ok(app: &TestApp, c: &Client, path: &str, body: Value) -> Value {
    let (s, v) = app.post(c, path, body).await;
    assert_eq!(s, StatusCode::CREATED, "{path}: {v}");
    v
}

struct Site {
    project: i64,
    rack: i64,
}

async fn site(app: &TestApp, c: &Client) -> Site {
    let project = app.project(c, "ACME").await;
    let loc = post_ok(
        app,
        c,
        &format!("/api/projects/{project}/locations"),
        json!({ "code": "HQ" }),
    )
    .await;
    let (_, l) = app.get(c, &format!("/api/locations/{}", id(&loc))).await;
    let floor = l["floors"][0]["id"].as_i64().unwrap();
    let room = post_ok(
        app,
        c,
        &format!("/api/floors/{floor}/rooms"),
        json!({ "code": "MDF" }),
    )
    .await;
    let rack = post_ok(
        app,
        c,
        &format!("/api/rooms/{}/racks", id(&room)),
        json!({ "u_height": 42 }),
    )
    .await;
    Site {
        project,
        rack: id(&rack),
    }
}

async fn builtin(app: &TestApp, c: &Client, project: i64, key: &str) -> i64 {
    let (_, list) = app
        .get(c, &format!("/api/projects/{project}/templates"))
        .await;
    list["templates"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["builtin_key"] == key)
        .unwrap_or_else(|| panic!("no built-in {key}"))["id"]
        .as_i64()
        .unwrap()
}

struct Dev {
    id: i64,
    ports: Vec<(i64, String)>,
}

impl Dev {
    fn port(&self, code: &str) -> i64 {
        self.ports.iter().find(|p| p.1 == code).unwrap().0
    }
}

async fn ports(app: &TestApp, c: &Client, device: i64) -> Vec<(i64, String)> {
    let (_, v) = app.get(c, &format!("/api/devices/{device}/ports")).await;
    let mut p: Vec<(i64, String)> = v["ports"]
        .as_array()
        .unwrap_or_else(|| panic!("{v}"))
        .iter()
        .map(|p| (id(p), p["code"].as_str().unwrap().to_string()))
        .collect();
    p.sort();
    p
}

async fn device(app: &TestApp, c: &Client, s: &Site, u: i64, body: Value) -> Dev {
    let mut b = json!({ "device_type": "switch", "code": format!("SW{u:02}"),
        "placement": { "type": "rack", "rack_id": s.rack, "u": u } });
    for (k, v) in body.as_object().unwrap() {
        b[k] = v.clone();
    }
    let d = post_ok(app, c, &format!("/api/projects/{}/devices", s.project), b).await;
    Dev {
        id: id(&d),
        ports: ports(app, c, id(&d)).await,
    }
}

async fn cable(app: &TestApp, c: &Client, a: i64, b: i64) -> i64 {
    let v = post_ok(
        app,
        c,
        "/api/connections",
        json!({ "kind": "patch", "a": { "port_id": a }, "b": { "port_id": b } }),
    )
    .await;
    id(&v)
}

async fn layout(app: &TestApp, c: &Client, device: i64) -> Value {
    let (s, v) = app.get(c, &format!("/api/devices/{device}/layout")).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

async fn put(
    app: &TestApp,
    c: &Client,
    device: i64,
    query: &str,
    body: Value,
) -> (StatusCode, Value) {
    app.send(
        c,
        Method::PUT,
        &format!("/api/devices/{device}/layout{query}"),
        body,
    )
    .await
}

fn save(l: &Value, scope: &str) -> Value {
    json!({ "template": l["template"], "scope": scope, "version": l["version"] })
}

async fn template_of(app: &TestApp, c: &Client, device: i64) -> (Value, Value) {
    let (_, d) = app.get(c, &format!("/api/devices/{device}")).await;
    (d["template_id"].clone(), d["template_version"].clone())
}

#[tokio::test]
async fn unchanged_save_loses_nothing() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let d = device(&app, &c, &s, 10, json!({})).await;
    let other = device(&app, &c, &s, 12, json!({})).await;
    let add = format!("/api/devices/{}/ports", d.id);
    for body in [
        json!({ "code": "GE-0" }),
        json!({ "code": "MGMT", "face": "rear" }),
        json!({ "code": "X1", "connector": "SFP+", "transceiver": "10GBASE-LR", "fiber_mode": "duplex" }),
        json!({ "code": "PSU1", "connector": "C14", "face": "rear" }),
        // No connector recorded: a layout can't describe it, so it stays as it is.
        json!({ "code": "ODD", "connector": null, "medium": "other" }),
    ] {
        post_ok(&app, &c, &add, body).await;
    }
    for dev in [d.id, other.id] {
        post_ok(
            &app,
            &c,
            &format!("/api/devices/{dev}/ports/bulk"),
            json!({ "count": 8 }),
        )
        .await;
    }
    let before = ports(&app, &c, d.id).await;
    let find = |v: &[(i64, String)], code: &str| v.iter().find(|p| p.1 == code).unwrap().0;
    let far = ports(&app, &c, other.id).await;
    let cid = cable(&app, &c, find(&before, "5"), find(&far, "1")).await;
    let (_, optic) = app
        .get(&c, &format!("/api/ports/{}", find(&before, "X1")))
        .await;

    let l = layout(&app, &c, d.id).await;
    assert_eq!(l["source"], "none");
    assert_eq!(l["left_out"], json!(["ODD"]));
    assert_eq!(l["ports"].as_array().unwrap().len(), 12);
    assert_eq!(l["mates"].as_array().unwrap().len(), 1);
    let (st, v) = put(&app, &c, d.id, "", save(&l, "model")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    for i in v["devices"].as_array().unwrap() {
        assert_eq!(
            (&i["ports_removed"], &i["cables_removed"], &i["ports_added"]),
            (&json!([]), &json!([]), &json!([]))
        );
    }
    assert_eq!(ports(&app, &c, d.id).await, before);
    let (st, _) = app.get(&c, &format!("/api/connections/{cid}")).await;
    assert_eq!(st, StatusCode::OK);
    let (_, after) = app
        .get(&c, &format!("/api/ports/{}", find(&before, "X1")))
        .await;
    for k in ["transceiver", "fiber_mode", "medium", "connector"] {
        assert_eq!(after[k], optic[k], "{k}");
    }
    let l = layout(&app, &c, d.id).await;
    assert_eq!(
        (&l["source"], &l["left_out"]),
        (&json!("template"), &json!(["ODD"]))
    );
}

#[tokio::test]
async fn editing_a_builtin_makes_a_copy() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t24 = builtin(&app, &c, s.project, "switch-24").await;
    let t48 = builtin(&app, &c, s.project, "switch-48").await;
    let a = device(&app, &c, &s, 10, json!({ "template_id": t24 })).await;
    let b = device(&app, &c, &s, 12, json!({ "template_id": t24 })).await;
    let other = device(&app, &c, &s, 14, json!({ "template_id": t48 })).await;
    let mut l = layout(&app, &c, a.id).await;
    assert_eq!(l["source"], "builtin");
    assert_eq!(l["mates"].as_array().unwrap().len(), 2);
    // The power socket to the front.
    let g = &mut l["template"]["port_groups"][2];
    g["face"] = json!("front");
    // Only the layout can change here, not what the device is.
    l["template"]["u_height"] = json!(4);
    l["template"]["device_type"] = json!("server");
    let (st, v) = put(&app, &c, a.id, "", save(&l, "model")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let t = template_of(&app, &c, a.id).await;
    assert_ne!(t.0, json!(t24));
    assert_eq!(
        (&t.0, &t),
        (&v["template_id"], &template_of(&app, &c, b.id).await)
    );
    assert_eq!(template_of(&app, &c, other.id).await.0, json!(t48));
    let (_, orig) = app.get(&c, &format!("/api/templates/{t24}")).await;
    assert_eq!(orig["port_groups"][2]["face"], "rear");
    let (_, copy) = app.get(&c, &format!("/api/templates/{}", t.0)).await;
    assert_eq!(copy["port_groups"][2]["face"], "front");
    assert_eq!(
        (&copy["u_height"], &copy["device_type"]),
        (&json!(1.0), &json!("switch"))
    );
    assert_eq!(ports(&app, &c, a.id).await, a.ports);
}

#[tokio::test]
async fn one_device_only() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let own = id(&post_ok(
        &app,
        &c,
        &format!("/api/templates/{t}/duplicate"),
        json!({ "project_id": s.project }),
    )
    .await);
    let t0 = builtin(&app, &c, s.project, "switch-48").await;
    let mut ds = Vec::new();
    for u in [10, 12, 14] {
        ds.push(device(&app, &c, &s, u, json!({ "template_id": own })).await);
    }
    let before = template_of(&app, &c, ds[1].id).await;
    let mut l = layout(&app, &c, ds[0].id).await;
    l["template"]["port_groups"][2]["face"] = json!("front");
    let (st, v) = put(&app, &c, ds[0].id, "", save(&l, "device")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(template_of(&app, &c, ds[1].id).await, before);
    assert_eq!(template_of(&app, &c, ds[2].id).await, before);
    let mine = template_of(&app, &c, ds[0].id).await.0;
    assert_ne!(mine, before.0);
    let (_, t) = app.get(&c, &format!("/api/templates/{mine}")).await;
    assert_eq!(t["name"], "Switch, 24 ports + 4 SFP+ (SW10)");
    // A built-in's copy for one device says which, too.
    let one = device(&app, &c, &s, 16, json!({ "template_id": t0 })).await;
    device(&app, &c, &s, 18, json!({ "template_id": t0 })).await;
    let l = layout(&app, &c, one.id).await;
    let (_, v) = put(&app, &c, one.id, "", save(&l, "device")).await;
    let (_, copy) = app
        .get(&c, &format!("/api/templates/{}", v["template_id"]))
        .await;
    assert_eq!(copy["name"], "Switch, 48 ports + 4 SFP+ (SW16)");
    // Alone on its template now: the next edit changes it in place.
    let l = layout(&app, &c, ds[0].id).await;
    let (st, v) = put(&app, &c, ds[0].id, "", save(&l, "device")).await;
    assert_eq!((st, &v["template_id"]), (StatusCode::OK, &mine));
}

#[tokio::test]
async fn removing_a_cabled_port_needs_confirmation() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let a = device(&app, &c, &s, 10, json!({ "template_id": t })).await;
    let b = device(&app, &c, &s, 12, json!({ "template_id": t })).await;
    let cid = cable(&app, &c, a.port("21"), b.port("1")).await;
    let mut l = layout(&app, &c, a.id).await;
    l["template"]["port_groups"][0]["cols"] = json!(10);
    let mut body = save(&l, "device");
    let (st, v) = put(&app, &c, a.id, "?dry_run=true", body.clone()).await;
    assert_eq!(
        (st, &v["needs_confirmation"]),
        (StatusCode::OK, &json!(true))
    );
    assert_eq!(
        v["devices"][0]["ports_removed"],
        json!(["21", "22", "23", "24"])
    );
    assert_eq!(
        v["devices"][0]["cables_removed"].as_array().unwrap().len(),
        1
    );
    let (st, v) = put(&app, &c, a.id, "", body.clone()).await;
    assert_eq!(
        (st, &v["needs_confirmation"]),
        (StatusCode::CONFLICT, &json!(true))
    );
    assert_eq!(ports(&app, &c, a.id).await, a.ports);
    assert_eq!(template_of(&app, &c, a.id).await.0, json!(t));
    // What was confirmed must be what's removed: a cable plugged in since isn't.
    body["confirm"] = v["confirm"].clone();
    let late = cable(&app, &c, a.port("24"), b.port("3")).await;
    let (st, v) = put(&app, &c, a.id, "", body.clone()).await;
    assert_eq!(st, StatusCode::CONFLICT, "{v}");
    assert_eq!(
        v["devices"][0]["cables_removed"].as_array().unwrap().len(),
        2
    );
    assert_eq!(
        app.get(&c, &format!("/api/connections/{late}")).await.0,
        StatusCode::OK
    );
    body["confirm"] = v["confirm"].clone();
    let (st, v) = put(&app, &c, a.id, "", body).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(ports(&app, &c, a.id).await.len(), a.ports.len() - 4);
    let (st, _) = app.get(&c, &format!("/api/connections/{cid}")).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    assert_eq!(ports(&app, &c, b.id).await, b.ports);
}

#[tokio::test]
async fn a_port_added_by_hand_joins_the_layout_with_its_cable() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let a = device(&app, &c, &s, 10, json!({ "template_id": t })).await;
    let b = device(&app, &c, &s, 12, json!({ "template_id": t })).await;
    let extra = id(&post_ok(
        &app,
        &c,
        &format!("/api/devices/{}/ports", a.id),
        json!({ "code": "25", "connector": "SFP+", "transceiver": "10GBASE-T" }),
    )
    .await);
    let cid = cable(&app, &c, extra, b.port("1")).await;
    post_ok(
        &app,
        &c,
        &format!("/api/devices/{}/ports", b.id),
        json!({ "code": "26" }),
    )
    .await;
    let mut l = layout(&app, &c, a.id).await;
    assert_eq!(l["left_out"], json!(["25"]));
    // New blocks start after the names in use on every device like it.
    assert_eq!(l["reserved"], json!(["25", "26"]));
    l["template"]["port_groups"][0]["cols"] = json!(13);
    let (st, v) = put(&app, &c, a.id, "", save(&l, "model")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (_, p) = app.get(&c, &format!("/api/ports/{extra}")).await;
    assert_eq!(
        (&p["connector"], &p["transceiver"]),
        (&json!("SFP+"), &json!("10GBASE-T"))
    );
    assert!(ports(&app, &c, a.id).await.contains(&(extra, "25".into())));
    assert_eq!(
        app.get(&c, &format!("/api/connections/{cid}")).await.0,
        StatusCode::OK
    );
    assert_eq!(layout(&app, &c, a.id).await["left_out"], json!([]));
}

#[tokio::test]
async fn stale_version_is_refused() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let a = device(&app, &c, &s, 10, json!({ "template_id": t })).await;
    // A built-in and its fresh copy both have version 1: still told apart.
    let old = layout(&app, &c, a.id).await;
    let (st, _) = put(&app, &c, a.id, "", save(&old, "model")).await;
    assert_eq!(st, StatusCode::OK);
    let now = template_of(&app, &c, a.id).await;
    for q in ["", "?dry_run=true"] {
        let (st, v) = put(&app, &c, a.id, q, save(&old, "model")).await;
        assert_eq!(st, StatusCode::CONFLICT);
        assert_eq!(
            v["error"],
            "Someone else changed this layout. Reload to see it."
        );
    }
    assert_eq!(template_of(&app, &c, a.id).await, now);
    // No template: a port added since counts too.
    let b = device(&app, &c, &s, 12, json!({})).await;
    let old = layout(&app, &c, b.id).await;
    post_ok(
        &app,
        &c,
        &format!("/api/devices/{}/ports", b.id),
        json!({ "code": "1" }),
    )
    .await;
    assert_eq!(
        put(&app, &c, b.id, "", save(&old, "model")).await.0,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn viewers_can_read_but_not_save() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let a = device(&app, &c, &s, 10, json!({ "template_id": t })).await;
    let (uid, viewer) = app.user(&c, "vera").await;
    let (_, stranger) = app.user(&c, "sam").await;
    app.grant(&c, uid, "reader", "project", Some(s.project))
        .await;
    let l = layout(&app, &viewer, a.id).await;
    assert_eq!(l["can_edit"], false);
    assert_eq!(layout(&app, &c, a.id).await["can_edit"], true);
    for q in ["", "?dry_run=true"] {
        assert_eq!(
            put(&app, &viewer, a.id, q, save(&l, "device")).await.0,
            StatusCode::FORBIDDEN
        );
    }
    // Another project's device looks the same as it does everywhere else.
    let expected = app
        .get(&stranger, &format!("/api/devices/{}", a.id))
        .await
        .0;
    assert!(expected.is_client_error());
    assert_eq!(
        app.get(&stranger, &format!("/api/devices/{}/layout", a.id))
            .await
            .0,
        expected
    );
    assert_eq!(
        put(&app, &stranger, a.id, "", save(&l, "device")).await.0,
        expected
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn saves_at_the_same_moment_all_work() {
    let app = std::sync::Arc::new(spawn().await);
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let mut ds = Vec::new();
    for u in [10, 12, 14, 16, 18, 20] {
        ds.push(
            device(&app, &c, &s, u, json!({ "template_id": t }))
                .await
                .id,
        );
    }
    let mut work = Vec::new();
    for (n, d) in ds.into_iter().enumerate() {
        let (app, c, rack) = (app.clone(), c.clone(), s.rack);
        work.push(tokio::spawn(async move {
            for i in 0..15 {
                let (st, v) = if n % 2 == 0 {
                    let l = layout(&app, &c, d).await;
                    put(&app, &c, d, "", save(&l, "device")).await
                } else {
                    let u = 10 + 2 * n + i % 2;
                    let at = json!({ "placement": { "type": "rack", "rack_id": rack, "u": u } });
                    app.patch(&c, &format!("/api/devices/{d}"), at).await
                };
                assert_eq!(st, StatusCode::OK, "{v}");
            }
        }));
    }
    for w in work {
        w.await.unwrap();
    }
}

#[tokio::test]
async fn ports_changed_one_by_one_keep_their_settings() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "patch-panel-24").await;
    let a = device(
        &app,
        &c,
        &s,
        10,
        json!({ "device_type": "patch_panel", "template_id": t }),
    )
    .await;
    let own = json!({ "connector": "LC", "medium": "fiber", "fiber_mode": "duplex", "face": "rear", "requires_permanent": false });
    let path = format!("/api/ports/{}", a.port("1"));
    let (st, v) = app.patch(&c, &path, own.clone()).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let check = |v: &Value| {
        for (k, x) in own.as_object().unwrap() {
            assert_eq!(&v[k], x, "{k}");
        }
    };
    // Moving the block touches nothing.
    let mut l = layout(&app, &c, a.id).await;
    l["template"]["port_groups"][0]["grid_col"] = json!(3);
    let (st, v) = put(&app, &c, a.id, "", save(&l, "model")).await;
    assert_eq!(
        (st, &v["needs_confirmation"]),
        (StatusCode::OK, &json!(false))
    );
    check(&app.get(&c, &path).await.1);
    // Changing the block's connector changes the ports that had the block's.
    let mut l = layout(&app, &c, a.id).await;
    l["template"]["port_groups"][0]["connector"] = json!("SC");
    l["template"]["port_groups"][0]["medium"] = json!(null);
    let (st, v) = put(&app, &c, a.id, "", save(&l, "model")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    check(&app.get(&c, &path).await.1);
    let two = format!("/api/ports/{}", a.port("2"));
    let (_, v) = app.get(&c, &two).await;
    assert_eq!(
        (&v["connector"], &v["medium"]),
        (&json!("SC"), &json!("fiber"))
    );
}

#[tokio::test]
async fn a_first_layout_applies_what_was_changed_in_it() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let a = device(&app, &c, &s, 10, json!({})).await;
    let add = format!("/api/devices/{}/ports/bulk", a.id);
    post_ok(&app, &c, &add, json!({ "count": 4 })).await;
    let mut l = layout(&app, &c, a.id).await;
    l["template"]["port_groups"][0]["face"] = json!("rear");
    let (st, v) = put(&app, &c, a.id, "", save(&l, "device")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (_, v) = app.get(&c, &format!("/api/devices/{}/ports", a.id)).await;
    assert!(v["ports"]
        .as_array()
        .unwrap()
        .iter()
        .all(|p| p["face"] == "rear"));
}

#[tokio::test]
async fn checking_a_harmless_change_waits_for_nobody() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "switch-24").await;
    let a = device(&app, &c, &s, 10, json!({ "template_id": t })).await;
    let mut l = layout(&app, &c, a.id).await;
    l["template"]["port_groups"][2]["face"] = json!("front");
    let pool = sqlx::SqlitePool::connect(&format!("sqlite://{}", app.db_path().display()))
        .await
        .unwrap();
    let busy = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    let started = std::time::Instant::now();
    let (st, v) = put(&app, &c, a.id, "?dry_run=true", save(&l, "model")).await;
    assert_eq!(
        (st, &v["needs_confirmation"]),
        (StatusCode::OK, &json!(false))
    );
    assert!(started.elapsed().as_secs() < 2);
    // A save has to wait; if it's too long, it says so.
    let (st, v) = put(&app, &c, a.id, "", save(&l, "model")).await;
    assert_eq!(st, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        v["error"],
        "Rackpath is busy saving something else. Try again in a moment."
    );
    drop(busy);
}

/// A device without a height, not in a rack yet, takes the height that comes
/// with the layout; one that has a height keeps it.
#[tokio::test]
async fn a_layout_brings_a_height_when_there_is_none() {
    let app = spawn().await;
    let c = app.owner().await;
    let s = site(&app, &c).await;
    let t = builtin(&app, &c, s.project, "unifi-unvr-pro").await;
    let (_, t) = app.get(&c, &format!("/api/templates/{t}")).await;
    for (had, want) in [(None, 2.0), (Some(4), 4.0)] {
        let d = post_ok(
            &app,
            &c,
            &format!("/api/projects/{}/devices", s.project),
            json!({ "device_type": "nvr", "u_height": had, "placement": { "type": "unplaced" } }),
        )
        .await;
        let url = format!("/api/devices/{}/layout", id(&d));
        let (_, l) = app.get(&c, &url).await;
        let mut template = l["template"].clone();
        template["port_groups"] = t["port_groups"].clone();
        template["u_height"] = json!(2);
        let body = json!({ "template": template, "scope": "device", "version": l["version"] });
        let (st, v) = app.send(&c, Method::PUT, &url, body).await;
        assert_eq!(st, StatusCode::OK, "{v}");
        let (_, d) = app.get(&c, &format!("/api/devices/{}", id(&d))).await;
        assert_eq!(d["u_height"], want);
        let (_, l) = app.get(&c, &url).await;
        assert_eq!(l["template"]["u_height"], want);
    }
}
