//! Real models of real makers and their port layouts, shipped as built-in
//! templates; one file per brand. Pure, unit-tested.
//!
//! Blocks start at their true place on a face 48 columns wide and are
//! numbered as printed on the device.

mod cisco;
mod fortinet;
mod unifi;

use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::{json, Value};

pub use cisco::CISCO;
pub use fortinet::FORTINET;
pub use unifi::UBIQUITI;

/// Who makes a model.
#[derive(Debug, PartialEq, Eq)]
pub struct Maker {
    pub name: &'static str,
    /// Starts the keys of its built-in templates; never change it.
    key: &'static str,
    /// What the name of its templates starts with.
    line: &'static str,
    /// A manufacturer with one of these in its name is this one.
    known_as: &'static [&'static str],
    /// Endings of a model number that change nothing about the ports, such as
    /// where it's sold or its licence.
    endings: &'static [&'static str],
}

impl Maker {
    /// Whether a manufacturer, as someone wrote it, is this one.
    pub fn is(&self, manufacturer: &str) -> bool {
        let m = manufacturer.to_lowercase();
        self.known_as.iter().any(|k| m.contains(k))
    }
}

/// A block of ports on one face.
#[derive(Clone, Copy, Debug)]
pub struct Block {
    pub(super) rear: bool,
    pub(super) row: u16,
    pub(super) col: u16,
    pub(super) rows: u16,
    pub(super) cols: u16,
    pub(super) connector: &'static str,
    pub(super) prefix: &'static str,
    pub(super) speed: Option<u32>,
    pub(super) poe: Option<&'static str>,
    pub(super) start: Option<u32>,
    pub(super) console: bool,
    /// What a single port is called, when that isn't a prefix and a number.
    label: Option<&'static str>,
}

/// `rows` × `cols` ports with their top left corner at (`row`, `col`).
pub(super) const fn ports(
    row: u16,
    col: u16,
    rows: u16,
    cols: u16,
    connector: &'static str,
) -> Block {
    Block {
        rear: false,
        row,
        col,
        rows,
        cols,
        connector,
        prefix: "",
        speed: None,
        poe: None,
        start: None,
        console: false,
        label: None,
    }
}

impl Block {
    pub(super) const fn rear(self) -> Block {
        Block { rear: true, ..self }
    }
    pub(super) const fn poe(self, poe: &'static str) -> Block {
        Block {
            poe: Some(poe),
            ..self
        }
    }
    pub(super) const fn named(self, prefix: &'static str) -> Block {
        Block { prefix, ..self }
    }
    /// The first port's number, whatever comes before it.
    pub(super) const fn from(self, start: u32) -> Block {
        Block {
            start: Some(start),
            ..self
        }
    }
    /// A single port with a name of its own, like DMZ.
    pub(super) const fn called(self, label: &'static str) -> Block {
        Block {
            prefix: "P",
            label: Some(label),
            ..self
        }
    }
    fn json(&self) -> Value {
        let mut v = json!({
            "face": if self.rear { "rear" } else { "front" },
            "grid_row": self.row, "grid_col": self.col, "rows": self.rows, "cols": self.cols,
            "prefix": self.prefix, "connector": self.connector,
        });
        if let Some(s) = self.speed {
            v["speed"] = json!(s);
        }
        if let Some(p) = self.poe {
            v["poe"] = json!(p);
        }
        if let Some(n) = self.start {
            v["start"] = json!(n);
            v["start_fixed"] = json!(true);
        }
        if self.console {
            v["medium"] = json!("console");
        }
        v
    }
}

/// RJ45 ports of a speed in Mbit/s.
pub(super) const fn rj(row: u16, col: u16, rows: u16, cols: u16, speed: u32) -> Block {
    Block {
        speed: Some(speed),
        ..ports(row, col, rows, cols, "RJ45")
    }
}

/// A serial console port.
pub(super) const fn console(row: u16, col: u16) -> Block {
    Block {
        console: true,
        ..ports(row, col, 1, 1, "RJ45").called("CONSOLE")
    }
}

pub(super) const G1: u32 = 1_000;
pub(super) const G2: u32 = 2_500;
pub(super) const G10: u32 = 10_000;

/// One rack model.
#[derive(Clone, Debug)]
pub struct Model {
    pub maker: &'static Maker,
    pub sku: &'static str,
    /// The maker's name for it, without the maker's `line`.
    pub name: &'static str,
    pub device_type: &'static str,
    u: u16,
    /// Most power it draws, where the maker says.
    max_w: Option<u32>,
    /// Deep enough to need the rack's full depth.
    deep: bool,
    /// What else it's called, by people or programs.
    codes: &'static [&'static str],
    blocks: Vec<Block>,
}

impl Model {
    fn names(&self) -> impl Iterator<Item = &'static str> {
        std::iter::once(self.sku).chain(self.codes.iter().copied())
    }

    /// The built-in template's key.
    pub fn key(&self) -> String {
        format!(
            "{}-{}",
            self.maker.key,
            self.sku.to_ascii_lowercase().replace(" + ", "+")
        )
    }

    /// Ports with a name of their own, by their place in the numbering: front
    /// before back, then left to right, then top down.
    fn port_names(&self) -> Vec<(usize, &'static str)> {
        let mut blocks: Vec<&Block> = self.blocks.iter().collect();
        blocks.sort_by_key(|b| (b.rear, b.col, b.row));
        let mut before = 0;
        let mut names = Vec::new();
        for b in blocks {
            names.extend(b.label.map(|l| (before, l)));
            before += usize::from(b.rows * b.cols);
        }
        names
    }

    /// The built-in template, as the API takes it.
    pub fn template(&self) -> Value {
        let mut v = json!({
            "name": format!("{}{} ({})", self.maker.line, self.name, self.sku),
            "device_type": self.device_type,
            "manufacturer": self.maker.name,
            "model": self.sku,
            "u_height": self.u,
            "port_groups": self.blocks.iter().map(Block::json).collect::<Vec<_>>(),
        });
        let names = self.port_names();
        if !names.is_empty() {
            v["port_overrides"] = json!(names
                .iter()
                .map(|(i, n)| json!({ "port_index": i, "code": n }))
                .collect::<Vec<_>>());
        }
        if self.deep {
            v["depth"] = json!("full");
        }
        if let Some(w) = self.max_w {
            v["power"] = json!({ "max_w": w });
        }
        v
    }
}

fn normal(s: &str) -> String {
    s.chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

/// The model meant by `text`: its model number or another of its names,
/// whatever the case and punctuation, with or without a known ending.
pub fn find(text: &str) -> Option<&'static Model> {
    static BY_CODE: OnceLock<HashMap<String, usize>> = OnceLock::new();
    let by_code = BY_CODE.get_or_init(|| {
        models()
            .iter()
            .enumerate()
            .flat_map(|(i, m)| m.names().map(move |c| (normal(c), i)))
            .collect()
    });
    let get = |s: &str| by_code.get(&normal(s)).map(|&i| &models()[i]);
    let text = text.trim();
    get(text).or_else(|| {
        let (start, end) = text.rsplit_once('-')?;
        get(start).filter(|m| m.maker.endings.iter().any(|e| e.eq_ignore_ascii_case(end)))
    })
}

/// Every known model, brand by brand.
pub fn models() -> &'static [Model] {
    static MODELS: OnceLock<Vec<Model>> = OnceLock::new();
    MODELS.get_or_init(|| [unifi::build(), cisco::build(), fortinet::build()].concat())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::media::Connector;

    #[test]
    fn blocks_fit_and_dont_overlap() {
        for m in models() {
            for (i, a) in m.blocks.iter().enumerate() {
                assert!(
                    a.row + a.rows <= 2 * m.u && a.col + a.cols <= 48,
                    "{} {a:?}",
                    m.sku
                );
                assert!(Connector::parse(a.connector).is_some(), "{}", a.connector);
                for b in &m.blocks[i + 1..] {
                    let apart = a.rear != b.rear
                        || a.row + a.rows <= b.row
                        || b.row + b.rows <= a.row
                        || a.col + a.cols <= b.col
                        || b.col + b.cols <= a.col;
                    assert!(apart, "{}: {a:?} and {b:?}", m.sku);
                }
            }
        }
    }

    #[test]
    fn every_code_means_one_model() {
        let mut seen = HashMap::new();
        for m in models() {
            for c in m.names() {
                let before = seen.insert(normal(c), m.sku);
                assert!(before.is_none_or(|b| b == m.sku), "{c}: {before:?}");
                assert_eq!(find(c).map(|f| f.sku), Some(m.sku));
            }
        }
    }

    #[test]
    fn every_template_has_its_own_key_and_name() {
        let mut seen = std::collections::HashSet::new();
        for m in models() {
            assert!(seen.insert(m.key()), "{}", m.sku);
            assert!(seen.insert(m.template()["name"].to_string()), "{}", m.sku);
        }
        // Keys already in people's databases.
        assert_eq!(find("UDM-Pro").unwrap().key(), "unifi-udm-pro");
    }

    #[test]
    fn makers_as_people_and_programs_write_them() {
        assert!(CISCO.is("Cisco Systems, Inc."));
        assert!(FORTINET.is("FORTINET"));
        assert!(UBIQUITI.is("Ubiquiti Networks") && UBIQUITI.is("UniFi"));
        assert!(!CISCO.is("Fortinet") && !UBIQUITI.is(""));
    }
}

#[cfg(test)]
mod testing {
    use super::find;
    use crate::domain::templates::{generate, Face, Grid, Group, Numbering};

    /// The names of a model's ports on the front and the back, in order.
    pub fn codes(sku: &str) -> (Vec<String>, Vec<String>) {
        let m = find(sku).unwrap();
        let groups: Vec<Group> = m
            .blocks
            .iter()
            .map(|b| Group {
                face: if b.rear { Face::Rear } else { Face::Front },
                grid_row: b.row,
                grid_col: b.col,
                rows: b.rows,
                cols: b.cols,
                prefix: b.prefix.into(),
                numbering: Numbering::ColumnMajor,
                start: b.start.unwrap_or(1),
                start_fixed: b.start.is_some(),
            })
            .collect();
        let names: Vec<_> = m
            .port_names()
            .into_iter()
            .map(|(i, n)| (i, n.to_string()))
            .collect();
        let grid = Grid {
            rows: 2 * m.u,
            cols: 48,
        };
        let (back, front): (Vec<_>, Vec<_>) = generate(&groups, &names, grid)
            .unwrap()
            .into_iter()
            .partition(|p| p.face == Face::Rear);
        let code =
            |v: Vec<crate::domain::templates::Generated>| v.into_iter().map(|p| p.code).collect();
        (code(front), code(back))
    }
}
