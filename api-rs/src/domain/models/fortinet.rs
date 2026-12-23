//! Fortinet FortiGate firewalls and FortiSwitch switches.

use super::{console, ports, rj, Block, Maker, Model, G1, G2};

pub static FORTINET: Maker = Maker {
    name: "Fortinet",
    key: "fortinet",
    line: "",
    known_as: &["fortinet", "fortigate", "fortiswitch"],
    endings: &[],
};

const G5: u32 = 5_000;

pub(super) fn build() -> Vec<Model> {
    let model = |device_type, sku, name, codes, max_w, front: &[Block], back: &[Block]| Model {
        maker: &FORTINET,
        sku,
        name,
        device_type,
        u: 1,
        max_w,
        deep: false,
        codes,
        blocks: [front, back].concat(),
    };
    let deep = |m: Model| Model { deep: true, ..m };
    let mgmt = |row, col| rj(row, col, 1, 1, G1).called("MGMT");
    let psu = |row, col| ports(row, col, 1, 1, "C14").named("PSU").rear();

    // The small ones are half as wide as a rack, everything at the back.
    let small = |ports: &[Block]| {
        [
            &[super::ports(1, 14, 1, 1, "DC").named("PSU"), console(1, 16)],
            ports,
        ]
        .concat()
        .into_iter()
        .map(Block::rear)
        .collect::<Vec<_>>()
    };
    // Ports in a row, numbered from the right.
    let lan = |first: u16, n: u16| {
        (0..n)
            .map(|i| rj(1, first + i, 1, 1, G1).from(u32::from(n - i)))
            .collect::<Vec<_>>()
    };

    // ------------------------------------------------ FortiSwitch 100F
    let fs148 = |poe: [bool; 4]| {
        let mut front = vec![console(0, 3)];
        for (col, poe) in [7, 15, 25, 33].into_iter().zip(poe) {
            let b = rj(0, col, 2, 6, G1);
            front.push(if poe { b.poe("at") } else { b });
        }
        front.push(ports(0, 42, 2, 2, "SFP+"));
        front
    };

    // ------------------------------------------------ FortiSwitch 600F
    let fs648 = [
        rj(0, 3, 2, 8, G2),
        rj(0, 14, 2, 8, G2),
        rj(0, 26, 2, 8, G5),
        ports(0, 37, 2, 2, "SFP28"),
        ports(0, 40, 2, 2, "SFP28"),
        mgmt(0, 44),
        console(1, 44),
    ];
    let fs648_poe = fs648.map(|b| {
        if b.connector == "RJ45" && b.cols > 1 {
            b.poe("bt")
        } else {
            b
        }
    });
    let fs648_back = [psu(0, 34), psu(0, 43)];

    // ----------------------------------------------- FortiSwitch 2000F
    // Each six of ports 1 to 48 are two wide and three high on the device.
    let fs2048 = [
        &[4, 7, 10, 14, 17, 20, 24, 27].map(|c| ports(0, c, 2, 3, "SFP28"))[..],
        &[
            ports(0, 33, 2, 2, "QSFP28"),
            ports(0, 37, 2, 2, "QSFP28"),
            ports(0, 41, 2, 1, "SFP+"),
            mgmt(0, 44),
            console(1, 44),
        ],
    ]
    .concat();
    let fs2048_back = [psu(0, 7).from(2), psu(0, 42).from(1)];

    vec![
        // ---------------------------------------------------- FortiGate
        model(
            "firewall",
            "FG-40F",
            "FortiGate 40F",
            &["FortiGate 40F", "FGT-40F"],
            Some(10),
            &[],
            &small(
                &[
                    &[
                        rj(1, 27, 1, 1, G1).called("WAN"),
                        rj(1, 28, 1, 1, G1).called("A"),
                    ],
                    &lan(29, 3)[..],
                ]
                .concat(),
            ),
        ),
        model(
            "firewall",
            "FG-60F",
            "FortiGate 60F",
            &["FortiGate 60F", "FGT-60F"],
            Some(13),
            &[],
            &small(
                &[
                    &[
                        rj(1, 19, 1, 1, G1).named("WAN").from(2),
                        rj(1, 20, 1, 1, G1).named("WAN").from(1),
                        rj(1, 21, 1, 1, G1).called("DMZ"),
                        rj(1, 22, 1, 1, G1).called("B"),
                        rj(1, 23, 1, 1, G1).called("A"),
                    ],
                    &lan(27, 5)[..],
                ]
                .concat(),
            ),
        ),
        // Ports 17 to 20 exist twice, as SFP and as RJ45, and work as one or
        // the other. The RJ45 ones are T17 to T20 here.
        model(
            "firewall",
            "FG-100F",
            "FortiGate 100F",
            &["FortiGate 100F", "FGT-100F"],
            Some(39),
            &[
                console(1, 14),
                rj(0, 16, 1, 1, G1).called("DMZ"),
                mgmt(1, 16),
                rj(0, 18, 2, 1, G1).named("WAN"),
                rj(0, 19, 2, 1, G1).named("HA"),
                rj(0, 21, 2, 2, G1),
                rj(0, 24, 2, 4, G1),
                ports(0, 30, 2, 1, "SFP+").named("X"),
                ports(0, 33, 2, 4, "SFP"),
                rj(0, 39, 2, 1, G1).named("T").from(17),
                rj(0, 41, 2, 1, G1).named("T").from(19),
            ],
            &[psu(1, 6), psu(1, 41)],
        ),
        deep(model(
            "firewall",
            "FG-200F",
            "FortiGate 200F",
            &["FortiGate 200F", "FGT-200F"],
            Some(119),
            &[
                console(1, 10),
                rj(0, 12, 1, 1, G1).called("HA"),
                mgmt(1, 12),
                rj(0, 14, 2, 4, G1),
                rj(0, 20, 2, 4, G1),
                ports(0, 27, 2, 2, "SFP+").named("X"),
                ports(0, 33, 2, 4, "SFP"),
            ],
            &[psu(1, 7), psu(1, 39)],
        )),
        // -------------------------------------------------- FortiSwitch
        model(
            "switch",
            "FS-148F",
            "FortiSwitch 148F",
            &["FortiSwitch 148F"],
            Some(57),
            &fs148([false; 4]),
            &[psu(0, 39)],
        ),
        model(
            "switch",
            "FS-148F-POE",
            "FortiSwitch 148F-POE",
            &["FortiSwitch 148F-POE"],
            Some(477),
            &fs148([true, true, false, false]),
            &[psu(0, 17)],
        ),
        model(
            "switch",
            "FS-148F-FPOE",
            "FortiSwitch 148F-FPOE",
            &["FortiSwitch 148F-FPOE"],
            Some(896),
            &fs148([true; 4]),
            &[psu(0, 17)],
        ),
        deep(model(
            "switch",
            "FS-648F",
            "FortiSwitch 648F",
            &["FortiSwitch 648F"],
            Some(300),
            &fs648,
            &fs648_back,
        )),
        deep(model(
            "switch",
            "FS-648F-FPOE",
            "FortiSwitch 648F-FPOE",
            &["FortiSwitch 648F-FPOE"],
            Some(2100),
            &fs648_poe,
            &fs648_back,
        )),
        deep(model(
            "switch",
            "FS-2048F",
            "FortiSwitch 2048F",
            &["FortiSwitch 2048F"],
            None,
            &fs2048,
            &fs2048_back,
        )),
        deep(model(
            "switch",
            "FS-2048F-B2F",
            "FortiSwitch 2048F-B2F",
            &["FortiSwitch 2048F-B2F"],
            None,
            &fs2048,
            &fs2048_back,
        )),
    ]
}

#[cfg(test)]
mod tests {
    use super::super::{find, testing::codes};

    #[test]
    fn finds_models_by_name_and_number() {
        let sku = |s| find(s).map(|m| m.sku);
        assert_eq!(sku("FortiGate-200F"), Some("FG-200F"));
        assert_eq!(sku("fgt_40f"), Some("FG-40F"));
        assert_eq!(sku("FS-648F-FPOE"), Some("FS-648F-FPOE"));
        assert_eq!(sku("FortiSwitch 2048F"), Some("FS-2048F"));
        for s in ["FG-201F", "FG-40F-3G4G", "FWF-60F", "FS-648", "FS-124F"] {
            assert_eq!(sku(s), None, "{s}");
        }
    }

    #[test]
    fn ports_are_named_as_printed() {
        let (front, back) = codes("FG-40F");
        assert!(front.is_empty());
        assert_eq!(back, ["PSU1", "CONSOLE", "WAN", "A", "3", "2", "1"]);
        let (_, back) = codes("FG-60F");
        assert_eq!(back[2..7], ["WAN2", "WAN1", "DMZ", "B", "A"]);
        assert_eq!(back[7..], ["5", "4", "3", "2", "1"]);
        let (front, back) = codes("FG-100F");
        assert_eq!(
            front[..7],
            ["CONSOLE", "DMZ", "MGMT", "WAN1", "WAN2", "HA1", "HA2"]
        );
        assert_eq!(front[19..21], ["X1", "X2"]);
        assert_eq!(front[21..23], ["13", "14"]);
        assert_eq!(front[29..], ["T17", "T18", "T19", "T20"]);
        assert_eq!(back, ["PSU1", "PSU2"]);
        let (front, _) = codes("FG-200F");
        assert_eq!(front[..4], ["CONSOLE", "HA", "MGMT", "1"]);
        assert_eq!(front[19..24], ["X1", "X2", "X3", "X4", "17"]);
        assert_eq!(front.last().unwrap(), "24");
        let (front, _) = codes("FS-148F-POE");
        assert_eq!((front.len(), front[52].as_str()), (53, "52"));
        let (front, _) = codes("FS-648F");
        assert_eq!(
            front[48..],
            ["49", "50", "51", "52", "53", "54", "55", "56", "MGMT", "CONSOLE"]
        );
        let (front, back) = codes("FS-2048F");
        assert_eq!((front.len(), front[57].as_str()), (60, "58"));
        assert_eq!(back, ["PSU2", "PSU1"]);
    }
}
