#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RaidMethod {
    Rockets,
    C4,
    Satchel,
    ExplosiveAmmo,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RaidTarget {
    WoodWall,
    StoneWall,
    MetalWall,
    ArmoredWall,
    WoodDoor,
    SheetMetalDoor,
    GarageDoor,
    ArmoredDoor,
    HighExternalWoodWall,
    HighExternalStoneWall,
    AutoTurret,
    ToolCupboard,
}

#[derive(Debug, Clone, Copy)]
pub struct RaidTargetSpec {
    pub target: RaidTarget,
    pub rockets: u32,
    pub c4: u32,
    pub satchels: u32,
    pub explosive_ammo: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RaidSummary {
    pub sulfur: u32,
    pub gunpowder: u32,
    pub charcoal: u32,
    pub metal_fragments: u32,
    pub low_grade_fuel: u32,
    pub quantity_used: u32,
}

impl RaidTarget {
    pub const fn spec(self) -> RaidTargetSpec {
        match self {
            Self::WoodWall => RaidTargetSpec { target: self, rockets: 2, c4: 1, satchels: 3, explosive_ammo: 49 },
            Self::StoneWall => RaidTargetSpec { target: self, rockets: 4, c4: 2, satchels: 10, explosive_ammo: 185 },
            Self::MetalWall => RaidTargetSpec { target: self, rockets: 8, c4: 4, satchels: 23, explosive_ammo: 400 },
            Self::ArmoredWall => RaidTargetSpec { target: self, rockets: 15, c4: 8, satchels: 46, explosive_ammo: 799 },
            Self::WoodDoor => RaidTargetSpec { target: self, rockets: 1, c4: 1, satchels: 2, explosive_ammo: 19 },
            Self::SheetMetalDoor => RaidTargetSpec { target: self, rockets: 2, c4: 1, satchels: 4, explosive_ammo: 63 },
            Self::GarageDoor => RaidTargetSpec { target: self, rockets: 3, c4: 2, satchels: 9, explosive_ammo: 150 },
            Self::ArmoredDoor => RaidTargetSpec { target: self, rockets: 5, c4: 2, satchels: 15, explosive_ammo: 250 },
            Self::HighExternalWoodWall => RaidTargetSpec { target: self, rockets: 3, c4: 2, satchels: 6, explosive_ammo: 98 },
            Self::HighExternalStoneWall => RaidTargetSpec { target: self, rockets: 4, c4: 2, satchels: 10, explosive_ammo: 185 },
            Self::AutoTurret => RaidTargetSpec { target: self, rockets: 4, c4: 1, satchels: 2, explosive_ammo: 112 },
            Self::ToolCupboard => RaidTargetSpec { target: self, rockets: 1, c4: 1, satchels: 1, explosive_ammo: 10 },
        }
    }
}

pub fn calculate_raid_cost(target: RaidTarget, count: u32, method: RaidMethod) -> RaidSummary {
    let spec = target.spec();
    let qty = match method {
        RaidMethod::Rockets => spec.rockets,
        RaidMethod::C4 => spec.c4,
        RaidMethod::Satchel => spec.satchels,
        RaidMethod::ExplosiveAmmo => spec.explosive_ammo,
    } * count;

    match method {
        RaidMethod::Rockets => RaidSummary {
            sulfur: qty * 1400,
            gunpowder: qty * 650,
            charcoal: qty * 1950,
            metal_fragments: qty * 100,
            low_grade_fuel: qty * 30,
            quantity_used: qty,
        },
        RaidMethod::C4 => RaidSummary {
            sulfur: qty * 2200,
            gunpowder: qty * 1000,
            charcoal: qty * 3000,
            metal_fragments: qty * 200,
            low_grade_fuel: qty * 60,
            quantity_used: qty,
        },
        RaidMethod::Satchel => RaidSummary {
            sulfur: qty * 480,
            gunpowder: qty * 240,
            charcoal: qty * 720,
            metal_fragments: qty * 80,
            low_grade_fuel: 0,
            quantity_used: qty,
        },
        RaidMethod::ExplosiveAmmo => {
            // Craft batch is 2 rounds for 50 sulfur + 20 gunpowder (total 50 sulfur -> 25 sulfur/round)
            let batches = qty.div_ceil(2);
            RaidSummary {
                sulfur: batches * 50,
                gunpowder: batches * 20,
                charcoal: batches * 60,
                metal_fragments: batches * 10,
                low_grade_fuel: 0,
                quantity_used: qty,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stone_wall_rockets_cost() {
        let res = calculate_raid_cost(RaidTarget::StoneWall, 2, RaidMethod::Rockets);
        assert_eq!(res.quantity_used, 8);
        assert_eq!(res.sulfur, 11_200);
    }

    #[test]
    fn sheet_metal_door_satchel_cost() {
        let res = calculate_raid_cost(RaidTarget::SheetMetalDoor, 1, RaidMethod::Satchel);
        assert_eq!(res.quantity_used, 4);
        assert_eq!(res.sulfur, 1_920);
    }
}
