//! Ubiquiti UniFi rack models. The codes are what UniFi reports as a
//! device's model.

use super::{ports, rj, Block, Maker, Model, G1, G10, G2};

pub static UBIQUITI: Maker = Maker {
    name: "Ubiquiti",
    key: "unifi",
    line: "UniFi ",
    known_as: &["ubiquiti", "unifi"],
    endings: &[
        "AR", "AU", "BR", "CA", "CN", "EU", "IN", "JP", "KR", "R", "TW", "U", "UK", "US",
    ],
};

/// The power socket most models have at the back, on the right.
const MAINS: Block = ports(1, 42, 1, 1, "C14").named("PSU").rear();
/// Backup power from a UniFi Power Backup, at the back on the left.
const BACKUP: Block = ports(1, 5, 1, 1, "USP Connect").named("USP").rear();
/// Two exchangeable power supplies.
const TWO_PSUS: [Block; 2] = [
    ports(0, 35, 1, 1, "C14").named("PSU").rear(),
    ports(0, 44, 1, 1, "C14").named("PSU").rear(),
];
/// The first generation's console port.
const CONSOLE: Block = Block {
    console: true,
    ..ports(1, 6, 1, 1, "RJ45").named("CON").rear()
};

pub(super) fn build() -> Vec<Model> {
    let switch = |sku, name, max_w, codes, front: &[Block], back: &[Block]| Model {
        maker: &UBIQUITI,
        sku,
        name,
        device_type: "switch",
        u: 1,
        max_w,
        deep: false,
        codes,
        blocks: [front, back].concat(),
    };
    let deep = |m: Model| Model { deep: true, ..m };
    let other = |device_type, m: Model| Model { device_type, ..m };

    // Uplinks at the right end.
    let up2 = |cage| ports(0, 44, 2, 1, cage);
    let up4 = |cage| ports(0, 42, 2, 2, cage);
    let up2_flat = |cage| ports(1, 42, 1, 2, cage);
    // 48 ports as four times 12.
    let four_12 = [4, 13, 23, 32].map(|c| rj(0, c, 2, 6, G1));
    let back = [BACKUP, MAINS];
    let gen1_back = [CONSOLE, MAINS];

    let campus_24 = [
        rj(1, 4, 1, 8, G2).poe("bt"),
        rj(1, 17, 1, 8, G10).poe("bt"),
        rj(1, 29, 1, 8, G10).poe("bt"),
        up2_flat("SFP28"),
    ];
    let campus_48 = [
        rj(0, 4, 2, 8, G2).poe("bt"),
        rj(0, 17, 2, 8, G10).poe("bt"),
        rj(0, 29, 2, 8, G10).poe("bt"),
        up4("SFP28"),
    ];
    let plain = |b: &[Block]| {
        b.iter()
            .map(|b| Block { poe: None, ..*b })
            .collect::<Vec<_>>()
    };
    let gen1_24 = [rj(0, 23, 2, 6, G1), rj(0, 33, 2, 6, G1), up2("SFP")];
    let gen1_24_poe = [
        rj(0, 23, 2, 6, G1).poe("at"),
        rj(0, 33, 2, 6, G1).poe("at"),
        up2("SFP"),
    ];
    let gen1_48 = [
        rj(0, 4, 2, 6, G1),
        rj(0, 14, 2, 6, G1),
        rj(0, 23, 2, 6, G1),
        rj(0, 33, 2, 6, G1),
        ports(0, 43, 2, 1, "SFP+"),
        ports(0, 45, 2, 1, "SFP"),
    ];
    let gen1_48_poe = gen1_48.map(|b| if b.speed.is_some() { b.poe("at") } else { b });
    let dream_machine = |wan| {
        [
            rj(0, 33, 2, 4, G1),
            rj(1, 42, 1, 1, wan),
            ports(0, 44, 2, 1, "SFP+"),
        ]
    };
    let recorder = |lan| [rj(1, 42, 1, 1, lan), ports(1, 44, 1, 1, "SFP+")];
    let back_2u = [
        ports(3, 5, 1, 1, "USP Connect").named("USP").rear(),
        ports(3, 42, 1, 1, "C14").named("PSU").rear(),
    ];
    let ups_network = [
        rj(1, 40, 1, 1, G1).named("SRG").rear(),
        rj(1, 43, 1, 1, G1).named("SRG").rear(),
        rj(2, 43, 1, 1, 100).from(9).rear(),
    ];

    vec![
        // ------------------------------------------------ standard switches
        switch(
            "USW-16-PoE",
            "Switch 16 PoE",
            Some(60),
            &["USL16P", "USL16PB"],
            &[
                rj(0, 28, 2, 4, G1).poe("at"),
                rj(0, 35, 2, 4, G1),
                up2("SFP"),
            ],
            &[MAINS],
        ),
        switch(
            "USW-24",
            "Switch 24",
            Some(25),
            &["USL24", "USL24B"],
            &[rj(0, 23, 2, 6, G1), rj(0, 32, 2, 6, G1), up2("SFP")],
            &[MAINS],
        ),
        switch(
            "USW-24-PoE",
            "Switch 24 PoE",
            Some(120),
            &["USL24P", "USL24PB", "USWED08", "USW-24-PoE-gen2"],
            &[
                rj(0, 23, 2, 6, G1).poe("at"),
                rj(0, 32, 2, 2, G1).poe("at"),
                rj(0, 34, 2, 4, G1),
                up2("SFP"),
            ],
            &[MAINS],
        ),
        switch(
            "USW-48",
            "Switch 48",
            Some(40),
            &["USL48", "USL48B"],
            &[&four_12[..], &[up4("SFP")]].concat(),
            &[MAINS],
        ),
        switch(
            "USW-48-PoE",
            "Switch 48 PoE",
            Some(240),
            &["USL48P", "USL48PB"],
            &[
                four_12[0].poe("at"),
                four_12[1].poe("at"),
                rj(0, 23, 2, 4, G1).poe("at"),
                rj(0, 27, 2, 2, G1),
                four_12[3],
                up4("SFP"),
            ],
            &[MAINS],
        ),
        // ----------------------------------------------------- Pro switches
        switch(
            "USW-Pro-24",
            "Switch Pro 24",
            Some(30),
            &["US24PRO2"],
            &[rj(0, 23, 2, 6, G1), rj(0, 32, 2, 6, G1), up2("SFP+")],
            &back,
        ),
        switch(
            "USW-Pro-24-PoE",
            "Switch Pro 24 PoE",
            Some(450),
            &["USLP24P", "US24PRO"],
            &[
                rj(0, 23, 2, 6, G1).poe("at"),
                rj(0, 32, 2, 2, G1).poe("at"),
                rj(0, 34, 2, 4, G1).poe("bt"),
                up2("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-Pro-48",
            "Switch Pro 48",
            Some(60),
            &["US48PRO2"],
            &[&four_12[..], &[up4("SFP+")]].concat(),
            &back,
        ),
        switch(
            "USW-Pro-48-PoE",
            "Switch Pro 48 PoE",
            Some(660),
            &["USLP48P", "US48PRO"],
            &[
                four_12[0].poe("at"),
                four_12[1].poe("at"),
                four_12[2].poe("at"),
                rj(0, 32, 2, 2, G1).poe("at"),
                rj(0, 34, 2, 4, G1).poe("bt"),
                up4("SFP+"),
            ],
            &back,
        ),
        // The 16-port models are narrower than the rack; their rack kit
        // fills the right-hand side (seen from behind, the left).
        switch(
            "USW-Pro-Max-16",
            "Switch Pro Max 16",
            Some(25),
            &["USPM16"],
            &[
                rj(1, 4, 1, 8, G1),
                rj(1, 16, 1, 4, G1),
                rj(1, 20, 1, 4, G2),
                ports(1, 29, 1, 2, "SFP+"),
            ],
            &[ports(1, 18, 1, 1, "USB-C").named("PSU").rear()],
        ),
        switch(
            "USW-Pro-Max-16-PoE",
            "Switch Pro Max 16 PoE",
            Some(210),
            &["USPM16P"],
            &[
                rj(1, 4, 1, 8, G1).poe("at"),
                rj(1, 16, 1, 4, G1).poe("at"),
                rj(1, 20, 1, 4, G2).poe("bt"),
                ports(1, 29, 1, 2, "SFP+"),
            ],
            &[ports(1, 18, 1, 1, "DC").named("PSU").rear()],
        ),
        switch(
            "USW-Pro-Max-24",
            "Switch Pro Max 24",
            Some(50),
            &["USPM24"],
            &[
                rj(1, 4, 1, 8, G1),
                rj(1, 17, 1, 8, G1),
                rj(1, 29, 1, 8, G2),
                up2_flat("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-Pro-Max-24-PoE",
            "Switch Pro Max 24 PoE",
            Some(450),
            &["USPM24P"],
            &[
                rj(1, 4, 1, 8, G1).poe("at"),
                rj(1, 17, 1, 8, G1).poe("bt"),
                rj(1, 29, 1, 8, G2).poe("bt"),
                up2_flat("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-Pro-Max-48",
            "Switch Pro Max 48",
            Some(100),
            &["USPM48"],
            &[
                rj(0, 4, 2, 8, G1),
                rj(0, 17, 2, 8, G1),
                rj(0, 29, 2, 8, G2),
                up4("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-Pro-Max-48-PoE",
            "Switch Pro Max 48 PoE",
            Some(820),
            &["USPM48P"],
            &[
                rj(0, 4, 2, 8, G1).poe("at"),
                rj(0, 17, 2, 4, G1).poe("at"),
                rj(0, 21, 2, 4, G1).poe("bt"),
                rj(0, 29, 2, 4, G2).poe("at"),
                rj(0, 33, 2, 4, G2).poe("bt"),
                up4("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-Pro-HD-24",
            "Switch Pro HD 24",
            Some(60),
            &["USWED73", "USPH24"],
            &[
                rj(1, 4, 1, 8, G2),
                rj(1, 17, 1, 8, G2),
                rj(1, 29, 1, 6, G2),
                rj(1, 35, 1, 2, G10),
                up4("SFP+"),
            ],
            &back,
        ),
        deep(switch(
            "USW-Pro-HD-24-PoE",
            "Switch Pro HD 24 PoE",
            Some(660),
            &["USWED72", "USPH24P"],
            &[
                rj(1, 4, 1, 8, G2).poe("bt"),
                rj(1, 17, 1, 8, G2).poe("bt"),
                rj(1, 29, 1, 6, G2).poe("bt"),
                rj(1, 35, 1, 2, G10).poe("bt"),
                up4("SFP+"),
            ],
            &back,
        )),
        deep(switch(
            "USW-Pro-XG-24",
            "Switch Pro XG 24",
            Some(150),
            &["USWED45", "USWPXG24"],
            &plain(&campus_24),
            &back,
        )),
        deep(switch(
            "USW-Pro-XG-24-PoE",
            "Switch Pro XG 24 PoE",
            Some(870),
            &["USWED44", "USWPXG24P"],
            &campus_24,
            &back,
        )),
        deep(switch(
            "USW-Pro-XG-48",
            "Switch Pro XG 48",
            Some(250),
            &["USWED43", "USWPXG48"],
            &plain(&campus_48),
            &back,
        )),
        deep(switch(
            "USW-Pro-XG-48-PoE",
            "Switch Pro XG 48 PoE",
            Some(1280),
            &["USWED42", "USWPXG48P"],
            &campus_48,
            &back,
        )),
        deep(switch(
            "USW-Pro-XG-Aggregation",
            "Switch Pro XG Aggregation",
            Some(200),
            &["USWF003", "USWPXGAGG"],
            &[ports(0, 21, 2, 8, "SFP28"), ports(0, 33, 2, 8, "SFP28")],
            &back,
        )),
        switch(
            "USW-Aggregation",
            "Switch Aggregation",
            Some(36),
            &["USL8A"],
            &[38, 40, 42, 44].map(|c| ports(0, c, 2, 1, "SFP+")),
            &[MAINS],
        ),
        switch(
            "USW-Pro-Aggregation",
            "Switch Pro Aggregation",
            Some(100),
            &["USAGGPRO", "USW-Aggregation-Pro"],
            &[ports(0, 19, 2, 14, "SFP+"), up4("SFP28")],
            &back,
        ),
        // ---------------------------------------------- Enterprise switches
        switch(
            "USW-Enterprise-24-PoE",
            "Switch Enterprise 24 PoE",
            Some(460),
            &["US624P"],
            &[
                rj(1, 4, 1, 8, G1).poe("at"),
                rj(1, 17, 1, 4, G1).poe("at"),
                rj(1, 21, 1, 4, G2).poe("at"),
                rj(1, 29, 1, 8, G2).poe("at"),
                up2_flat("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-Enterprise-48-PoE",
            "Switch Enterprise 48 PoE",
            Some(870),
            &["US648P"],
            &[
                rj(0, 4, 2, 8, G2).poe("at"),
                rj(0, 17, 2, 8, G2).poe("at"),
                rj(0, 29, 2, 8, G2).poe("at"),
                up4("SFP+"),
            ],
            &back,
        ),
        switch(
            "USW-EnterpriseXG-24",
            "Switch EnterpriseXG 24",
            None,
            &["USXG24", "US-24-XG"],
            &[
                rj(1, 4, 1, 8, G10),
                rj(1, 17, 1, 8, G10),
                rj(1, 29, 1, 8, G10),
                up2_flat("SFP28"),
            ],
            &back,
        ),
        deep(switch(
            "ECS-24-PoE",
            "Switch Enterprise Campus 24 PoE",
            None,
            &["USWF067", "EAS24P", "ECS24P"],
            &campus_24,
            &TWO_PSUS,
        )),
        deep(switch(
            "ECS-48-PoE",
            "Switch Enterprise Campus 48 PoE",
            None,
            &["USWF069", "EAS48P", "ECS48P"],
            &campus_48,
            &TWO_PSUS,
        )),
        deep(switch(
            "ECS-Aggregation",
            "Switch Enterprise Campus Aggregation",
            None,
            &["USWF066", "ECSAGG"],
            &[
                ports(0, 4, 2, 8, "SFP28"),
                ports(0, 16, 2, 8, "SFP28"),
                ports(0, 29, 2, 8, "SFP28"),
                ports(0, 41, 2, 3, "QSFP28"),
            ],
            &TWO_PSUS,
        )),
        // ------------------------------------------------- first generation
        switch(
            "US-24",
            "Switch 24 (first generation)",
            Some(25),
            &["US24", "US-24-G1"],
            &gen1_24,
            &[CONSOLE, ports(1, 39, 1, 1, "DC").named("DC").rear(), MAINS],
        ),
        switch(
            "US-24-250W",
            "Switch 24 PoE 250W",
            Some(250),
            &["US24P250", "S224250"],
            &gen1_24_poe,
            &gen1_back,
        ),
        switch(
            "US-24-500W",
            "Switch 24 PoE 500W",
            Some(500),
            &["US24P500", "S224500"],
            &gen1_24_poe,
            &gen1_back,
        ),
        switch(
            "US-48",
            "Switch 48 (first generation)",
            Some(56),
            &["US48", "US-48-G1"],
            &gen1_48,
            &[CONSOLE, ports(1, 36, 1, 1, "DC").named("DC").rear(), MAINS],
        ),
        deep(switch(
            "US-48-500W",
            "Switch 48 PoE 500W",
            Some(500),
            &["US48P500", "S248500"],
            &gen1_48_poe,
            &gen1_back,
        )),
        deep(switch(
            "US-48-750W",
            "Switch 48 PoE 750W",
            Some(750),
            &["US48P750", "S248750"],
            &gen1_48_poe,
            &gen1_back,
        )),
        // --------------------------------------------------------- gateways
        other(
            "router",
            switch(
                "UDM-Pro",
                "Dream Machine Pro",
                Some(33),
                &["UDMPRO", "UDMP"],
                &dream_machine(G1),
                &back,
            ),
        ),
        other(
            "router",
            switch(
                "UDM-SE",
                "Dream Machine Special Edition",
                Some(230),
                &["UDMPROSE", "UDM-Pro-SE"],
                &[
                    rj(0, 33, 2, 1, G1).poe("at"),
                    rj(0, 34, 2, 3, G1).poe("af"),
                    rj(1, 42, 1, 1, G2),
                    up2("SFP+"),
                ],
                &back,
            ),
        ),
        other(
            "router",
            switch(
                "UDM-Pro-Max",
                "Dream Machine Pro Max",
                Some(100),
                &["UDMPROMAX"],
                &dream_machine(G2),
                &back,
            ),
        ),
        other(
            "router",
            switch(
                "EFG",
                "Enterprise Fortress Gateway",
                None,
                &["UDMENT"],
                &[
                    rj(0, 40, 2, 1, G2),
                    ports(0, 42, 2, 1, "SFP+"),
                    up2("SFP28"),
                ],
                &TWO_PSUS,
            ),
        ),
        other(
            "router",
            switch(
                "USG-PRO-4",
                "Security Gateway Pro",
                Some(60),
                &["UGW4"],
                &[
                    Block {
                        console: true,
                        ..ports(1, 6, 1, 1, "RJ45").named("CON")
                    },
                    rj(1, 24, 1, 1, G1).named("LAN"),
                    rj(1, 27, 1, 1, G1).named("LAN"),
                    rj(1, 30, 1, 1, G1).named("WAN"),
                    rj(1, 33, 1, 1, G1).named("WAN"),
                    ports(1, 40, 1, 1, "SFP").named("SFP"),
                    ports(1, 43, 1, 1, "SFP").named("SFP"),
                ],
                &[ports(1, 43, 1, 1, "C6").named("PSU").rear()],
            ),
        ),
        // -------------------------------------------- recorders and storage
        other(
            "nvr",
            switch(
                "UNVR",
                "Network Video Recorder",
                Some(100),
                &["UNVR4"],
                &[],
                &[
                    BACKUP,
                    rj(1, 10, 1, 1, G1).rear(),
                    ports(1, 12, 1, 1, "SFP+").rear(),
                    MAINS,
                ],
            ),
        ),
        Model {
            u: 2,
            ..other(
                "nvr",
                switch(
                    "UNVR-Pro",
                    "Network Video Recorder Pro",
                    Some(160),
                    &["UNVRPRO"],
                    &recorder(G1),
                    &back_2u,
                ),
            )
        },
        Model {
            u: 3,
            deep: true,
            ..other(
                "nvr",
                switch(
                    "ENVR",
                    "Enterprise Network Video Recorder",
                    None,
                    &[],
                    &[],
                    &[
                        rj(5, 3, 1, 1, G10).rear(),
                        ports(5, 5, 1, 2, "SFP+").rear(),
                        ports(5, 34, 1, 1, "C14").named("PSU").rear(),
                        ports(5, 43, 1, 1, "C14").named("PSU").rear(),
                    ],
                ),
            )
        },
        Model {
            u: 2,
            ..other(
                "nas",
                switch(
                    "UNAS-Pro",
                    "UNAS Pro",
                    Some(200),
                    &["UNASPRO"],
                    &recorder(G1),
                    &back_2u,
                ),
            )
        },
        // ------------------------------------------------------------ power
        other(
            "ups",
            switch(
                "USP-RPS",
                "Power Backup",
                None,
                &["USPRPS"],
                &[rj(1, 44, 1, 1, G1)],
                &[
                    ports(0, 5, 2, 1, "USP Connect outlet").named("OUT").rear(),
                    ports(0, 13, 2, 1, "USP Connect outlet").named("OUT").rear(),
                    ports(0, 21, 2, 1, "USP Connect outlet").named("OUT").rear(),
                    MAINS,
                ],
            ),
        ),
        Model {
            u: 2,
            ..other(
                "pdu",
                switch(
                    "USP-PDU-Pro",
                    "Power Distribution Pro",
                    None,
                    &["USPPDUP"],
                    &[
                        // USB-C 1 to 4, sockets 5 to 20, network 21 to 24.
                        vec![ports(0, 1, 2, 2, "USB-C outlet").from(1)],
                        (0..12)
                            .map(|i| ports(0, 7 + 3 * i, 1, 1, "NEMA 5-15R").from(5 + i as u32))
                            .collect(),
                        [8, 18, 28, 38]
                            .into_iter()
                            .zip(17..)
                            .map(|(c, n)| ports(2, c, 1, 1, "NEMA 5-15R").from(n))
                            .collect(),
                        vec![rj(3, 42, 1, 1, 100).from(21), rj(2, 44, 2, 1, G1).from(22)],
                    ]
                    .concat(),
                    &[
                        ports(3, 1, 1, 1, "NEMA 5-15P").named("IN").rear(),
                        rj(3, 6, 1, 1, G1).from(24).rear(),
                    ],
                ),
            )
        },
        Model {
            u: 2,
            ..other(
                "ups",
                switch(
                    "UPS-2U-US",
                    "UPS 2U (US)",
                    None,
                    &["USWDA25", "UPS25"],
                    &[],
                    &[
                        &[1, 3]
                            .into_iter()
                            .zip([1, 5])
                            .flat_map(|(row, first)| {
                                [9, 12, 16, 22].into_iter().zip(first..).map(move |(c, n)| {
                                    ports(row, c, 1, 1, "NEMA 5-15R")
                                        .named("OUT")
                                        .from(n)
                                        .rear()
                                })
                            })
                            .collect::<Vec<_>>()[..],
                        &[ports(3, 3, 1, 1, "NEMA 5-15P").named("IN").rear()],
                        &ups_network,
                    ]
                    .concat(),
                ),
            )
        },
        Model {
            u: 2,
            ..other(
                "ups",
                switch(
                    "UPS-2U-EU",
                    "UPS 2U (EU)",
                    None,
                    &["USWDA26", "UPS26"],
                    &[],
                    &[
                        &[1, 3]
                            .into_iter()
                            .zip([1, 5])
                            .flat_map(|(row, first)| {
                                [10, 12, 15, 17]
                                    .into_iter()
                                    .zip(first..)
                                    .map(move |(c, n)| {
                                        ports(row, c, 1, 1, "C13").named("OUT").from(n).rear()
                                    })
                            })
                            .collect::<Vec<_>>()[..],
                        &[ports(3, 3, 1, 1, "C14").named("IN").rear()],
                        &ups_network,
                    ]
                    .concat(),
                ),
            )
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::super::{find, models};
    use super::*;

    #[test]
    fn finds_models_as_people_and_unifi_write_them() {
        let sku = |s| find(s).map(|m| m.sku);
        assert_eq!(sku("USPM24P"), Some("USW-Pro-Max-24-PoE"));
        assert_eq!(sku("usw pro 24 poe"), Some("USW-Pro-24-PoE"));
        assert_eq!(sku("USW-Pro-48-PoE-EU"), Some("USW-Pro-48-PoE"));
        // Different devices with nearly the same name.
        assert_eq!(sku("US-24"), Some("US-24"));
        assert_eq!(sku("USW-24"), Some("USW-24"));
        assert_eq!(sku("UPS-2U-EU"), Some("UPS-2U-EU"));
        // Not in the list, so not guessed.
        for s in ["", "-", "-EU", "USW-Flex-Mini", "USW-24-PoE-X", "UDM", "24"] {
            assert_eq!(sku(s), None, "{s}");
        }
    }

    /// Ports on the front and back as counted on the maker's drawings.
    #[test]
    fn port_counts_match_the_devices() {
        let count = |sku: &str| {
            let m = models().iter().find(|m| m.sku == sku).unwrap();
            let n = |rear| -> u16 {
                m.blocks
                    .iter()
                    .filter(|b| b.rear == rear)
                    .map(|b| b.rows * b.cols)
                    .sum()
            };
            (n(false), n(true))
        };
        for m in build().iter().filter(|m| m.device_type == "switch") {
            let front = count(m.sku).0;
            let want = match m.sku {
                "USW-Aggregation" => 8,
                "USW-Pro-Aggregation" | "USW-Pro-XG-Aggregation" => 32,
                "ECS-Aggregation" => 54,
                "USW-Pro-HD-24" | "USW-Pro-HD-24-PoE" => 28,
                s if s.contains("-16") => 18,
                s if s.contains("-24") => 26,
                _ => 52,
            };
            assert_eq!(front, want, "{}", m.sku);
        }
        assert_eq!(count("UDM-Pro"), (11, 2));
        assert_eq!(count("UDM-SE"), (11, 2));
        assert_eq!(count("EFG"), (6, 2));
        assert_eq!(count("ENVR"), (0, 5));
        assert_eq!(count("USP-RPS"), (1, 7));
        assert_eq!(count("USP-PDU-Pro"), (23, 2));
        assert_eq!(count("UPS-2U-US"), (0, 12));
        assert_eq!(count("UPS-2U-EU"), (0, 12));
    }
}
