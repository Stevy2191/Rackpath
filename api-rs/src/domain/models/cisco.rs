//! Cisco Catalyst rack switches.
//!
//! A switch with a slot for an uplink module comes without the module's
//! ports, and once more for each common module, as "switch + module".

use super::{console, ports, rj, Block, Maker, Model, G1};

pub static CISCO: Maker = Maker {
    name: "Cisco",
    key: "cisco",
    line: "",
    known_as: &["cisco"],
    // Licence levels.
    endings: &["A", "E", "S"],
};

/// The Ethernet management port, at the back unless said otherwise.
const fn mgmt(row: u16, col: u16, speed: u32) -> Block {
    rj(row, col, 1, 1, speed).called("MGMT")
}

/// Two exchangeable power supplies.
const fn two_psus(left: u16, right: u16, connector: &'static str) -> [Block; 2] {
    [
        ports(0, left, 1, 1, connector).named("PSU").rear(),
        ports(0, right, 1, 1, connector).named("PSU").rear(),
    ]
}

/// StackWise connectors between the fans.
const STACK: [Block; 2] = [
    ports(0, 12, 1, 1, "Other").named("STK").rear(),
    ports(0, 18, 1, 1, "Other").named("STK").rear(),
];

pub(super) fn build() -> Vec<Model> {
    let switch = |sku, name, codes, front: &[Block], back: &[Block]| Model {
        maker: &CISCO,
        sku,
        name,
        device_type: "switch",
        u: 1,
        max_w: None,
        deep: false,
        codes,
        blocks: [front, back].concat(),
    };
    // The same switch with a module in its slot.
    let with = |m: &Model, sku, name, module: &[Block]| Model {
        sku,
        name,
        codes: &[],
        blocks: [&m.blocks[..], module].concat(),
        ..m.clone()
    };

    // 48 ports as four times 12; the 24-port models have the right half.
    let c9000_48 = [3, 12, 21, 30].map(|c| rj(0, c, 2, 6, G1).poe("at"));
    let c9000_24 = [21, 30].map(|c| rj(0, c, 2, 6, G1).poe("at"));
    let c2960x_48 = [5, 14, 23, 32].map(|c| rj(0, c, 2, 6, G1).poe("at"));
    let c2960x_24 = [23, 32].map(|c| rj(0, c, 2, 6, G1).poe("at"));

    // ---------------------------------------------------- Catalyst 9300
    let c9300_back = [
        &[console(1, 4).rear(), mgmt(1, 5, G1).rear()],
        &STACK[..],
        &two_psus(33, 42, "C16"),
    ]
    .concat();
    let nm_8x = [ports(0, 39, 2, 4, "SFP+").named("TE")];
    let nm_2q = [
        ports(1, 39, 1, 1, "QSFP+").named("FO"),
        ports(1, 42, 1, 1, "QSFP+").named("FO"),
    ];
    let deep = |m: Model| Model { deep: true, ..m };
    let c9300_24p = deep(switch(
        "C9300-24P",
        "Catalyst 9300-24P",
        &["Catalyst 9300-24P"],
        &c9000_24,
        &c9300_back,
    ));
    let c9300_48p = deep(switch(
        "C9300-48P",
        "Catalyst 9300-48P",
        &["Catalyst 9300-48P"],
        &c9000_48,
        &c9300_back,
    ));

    // ---------------------------------------------------- Catalyst 9200
    let c9200_back = [
        &[console(0, 5).rear(), mgmt(1, 5, G1).rear()],
        &two_psus(26, 37, "C16")[..],
    ]
    .concat();
    let up_1g = [ports(1, 39, 1, 4, "SFP").named("G")];
    let up_10g = [ports(1, 39, 1, 4, "SFP+").named("TE")];

    // ---------------------------------------------------- Catalyst 3850
    let c3850_12s = switch(
        "WS-C3850-12S",
        "Catalyst 3850-12S",
        &["C3850-12S", "Catalyst 3850-12S"],
        &[ports(1, 21, 1, 6, "SFP"), ports(1, 30, 1, 6, "SFP")],
        &[
            &[console(0, 4).rear(), mgmt(1, 4, G1).rear()],
            &STACK[..],
            &two_psus(33, 42, "C14"),
        ]
        .concat(),
    );

    // --------------------------------------------------- Catalyst 4500-X
    let c4500x_16 = deep(switch(
        "WS-C4500X-16SFP+",
        "Catalyst 4500X-16SFP+",
        &[
            "WS-C4500X-16",
            "WS-C4500X-F-16SFP+",
            "C4500X-16SFP+",
            "Catalyst 4500X-16",
        ],
        &[ports(0, 9, 2, 8, "SFP+")],
        &[
            &[console(1, 4).rear(), mgmt(1, 5, G1).rear()],
            &two_psus(38, 44, "C16")[..],
        ]
        .concat(),
    ));

    // --------------------------------------------------- Catalyst 2960-X
    let c2960x = |sku, name, codes, max_w, rj45: &[Block], up: [Block; 2]| Model {
        max_w: Some(max_w),
        ..switch(
            sku,
            name,
            codes,
            &[&[mgmt(0, 3, 100), console(1, 3)], rj45, &up].concat(),
            &[ports(0, 42, 1, 1, "C14").named("PSU").rear()],
        )
    };
    let sfp4 = [ports(0, 42, 2, 1, "SFP"), ports(0, 44, 2, 1, "SFP")];
    let sfp_plus2 = [ports(1, 41, 1, 1, "SFP+"), ports(1, 43, 1, 1, "SFP+")];

    vec![
        with(
            &c9300_24p,
            "C9300-24P + C9300-NM-8X",
            "Catalyst 9300-24P with 8 × 10G module",
            &nm_8x,
        ),
        with(
            &c9300_24p,
            "C9300-24P + C9300-NM-2Q",
            "Catalyst 9300-24P with 2 × 40G module",
            &nm_2q,
        ),
        c9300_24p,
        with(
            &c9300_48p,
            "C9300-48P + C9300-NM-8X",
            "Catalyst 9300-48P with 8 × 10G module",
            &nm_8x,
        ),
        with(
            &c9300_48p,
            "C9300-48P + C9300-NM-2Q",
            "Catalyst 9300-48P with 2 × 40G module",
            &nm_2q,
        ),
        c9300_48p,
        switch(
            "C9200-24P",
            "Catalyst 9200-24P",
            &["Catalyst 9200-24P"],
            &c9000_24,
            &c9200_back,
        ),
        switch(
            "C9200-48P",
            "Catalyst 9200-48P",
            &["Catalyst 9200-48P"],
            &c9000_48,
            &c9200_back,
        ),
        switch(
            "C9200L-24P-4G",
            "Catalyst 9200L-24P-4G",
            &["Catalyst 9200L-24P-4G"],
            &[&c9000_24[..], &up_1g].concat(),
            &c9200_back,
        ),
        switch(
            "C9200L-24P-4X",
            "Catalyst 9200L-24P-4X",
            &["Catalyst 9200L-24P-4X"],
            &[&c9000_24[..], &up_10g].concat(),
            &c9200_back,
        ),
        switch(
            "C9200L-48P-4G",
            "Catalyst 9200L-48P-4G",
            &["Catalyst 9200L-48P-4G"],
            &[&c9000_48[..], &up_1g].concat(),
            &c9200_back,
        ),
        switch(
            "C9200L-48P-4X",
            "Catalyst 9200L-48P-4X",
            &["Catalyst 9200L-48P-4X"],
            &[&c9000_48[..], &up_10g].concat(),
            &c9200_back,
        ),
        with(
            &c3850_12s,
            "WS-C3850-12S + C3850-NM-4-1G",
            "Catalyst 3850-12S with 4 × 1G module",
            &up_1g,
        ),
        // Slots 1 and 2 take 1G, 3 and 4 also 10G.
        with(
            &c3850_12s,
            "WS-C3850-12S + C3850-NM-2-10G",
            "Catalyst 3850-12S with 2 × 10G module",
            &[
                ports(1, 39, 1, 2, "SFP").named("G"),
                ports(1, 41, 1, 2, "SFP+").named("TE").from(3),
            ],
        ),
        c3850_12s,
        with(
            &c4500x_16,
            "WS-C4500X-16SFP+ + C4KX-NM-8SFP+",
            "Catalyst 4500X-16SFP+ with 8 × 10G module",
            &[ports(0, 37, 2, 4, "SFP+").named("TE")],
        ),
        c4500x_16,
        c2960x(
            "WS-C2960X-24PS-L",
            "Catalyst 2960X-24PS-L",
            &["C2960X-24PS-L", "Catalyst 2960X-24PS-L"],
            419,
            &c2960x_24,
            sfp4,
        ),
        c2960x(
            "WS-C2960X-48FPS-L",
            "Catalyst 2960X-48FPS-L",
            &["C2960X-48FPS-L", "Catalyst 2960X-48FPS-L"],
            806,
            &c2960x_48,
            sfp4,
        ),
        c2960x(
            "WS-C2960X-48FPD-L",
            "Catalyst 2960X-48FPD-L",
            &["C2960X-48FPD-L", "Catalyst 2960X-48FPD-L"],
            806,
            &c2960x_48,
            sfp_plus2,
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::super::{find, testing::codes};

    #[test]
    fn finds_switches_by_what_they_report() {
        let sku = |s| find(s).map(|m| m.sku);
        assert_eq!(sku("C9300-48P"), Some("C9300-48P"));
        assert_eq!(sku("c9300-48p-e"), Some("C9300-48P"));
        assert_eq!(sku("WS-C3850-12S-S"), Some("WS-C3850-12S"));
        assert_eq!(sku("WS-C4500X-16"), Some("WS-C4500X-16SFP+"));
        assert_eq!(sku("WS-C2960X-48FPD-L"), Some("WS-C2960X-48FPD-L"));
        // Other hardware with nearly the same name.
        for s in [
            "C9300-48U",
            "C9300-48",
            "C9300L-48P-4X",
            "WS-C2960X-48LPS-L",
            "WS-C3850-12XS-S",
            "C9200-48P-US",
        ] {
            assert_eq!(sku(s), None, "{s}");
        }
    }

    #[test]
    fn ports_are_named_as_printed() {
        let (front, back) = codes("C9300-48P");
        assert_eq!(front.len(), 48);
        assert_eq!((front[0].as_str(), front[47].as_str()), ("1", "48"));
        assert_eq!(back, ["CONSOLE", "MGMT", "STK1", "STK2", "PSU1", "PSU2"]);
        let (front, _) = codes("C9300-48P + C9300-NM-8X");
        assert_eq!(front.len(), 56);
        assert_eq!(front[48], "TE1");
        let (front, back) = codes("WS-C2960X-48FPD-L");
        assert_eq!(front[..3], ["MGMT", "CONSOLE", "1"]);
        assert_eq!(front[50..], ["49", "50"]);
        assert_eq!(back, ["PSU1"]);
        assert_eq!(codes("WS-C2960X-48FPS-L").0[50..], ["49", "50", "51", "52"]);
        assert_eq!(codes("WS-C2960X-24PS-L").0[26..], ["25", "26", "27", "28"]);
        let (front, _) = codes("WS-C3850-12S + C3850-NM-2-10G");
        assert_eq!(front[12..], ["G1", "G2", "TE3", "TE4"]);
        assert_eq!(codes("WS-C4500X-16SFP+").0.len(), 16);
        assert_eq!(codes("C9200L-24P-4X").0.len(), 28);
    }
}
