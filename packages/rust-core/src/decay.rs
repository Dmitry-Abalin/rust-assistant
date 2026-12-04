#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuildingMaterial {
    Twig,
    Wood,
    Stone,
    Metal,
    Armored,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DecayEstimate {
    pub max_hp: u32,
    pub full_decay_seconds: u64,
    pub remaining_seconds: u64,
}

impl BuildingMaterial {
    pub const fn max_hp(self) -> u32 {
        match self {
            Self::Twig => 10,
            Self::Wood => 250,
            Self::Stone => 500,
            Self::Metal => 1000,
            Self::Armored => 2000,
        }
    }

    pub const fn full_decay_seconds(self) -> u64 {
        match self {
            Self::Twig => 3_600,
            Self::Wood => 10_800,
            Self::Stone => 18_000,
            Self::Metal => 28_800,
            Self::Armored => 43_200,
        }
    }
}

pub fn calculate_decay_seconds(material: BuildingMaterial, current_hp: u32) -> DecayEstimate {
    let max_hp = material.max_hp();
    let full = material.full_decay_seconds();
    let clamped_hp = current_hp.min(max_hp);
    let remaining = (u64::from(clamped_hp) * full) / u64::from(max_hp);
    DecayEstimate {
        max_hp,
        full_decay_seconds: full,
        remaining_seconds: remaining,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stone_half_hp_is_two_and_half_hours() {
        let est = calculate_decay_seconds(BuildingMaterial::Stone, 250);
        assert_eq!(est.max_hp, 500);
        assert_eq!(est.remaining_seconds, 9_000);
    }

    #[test]
    fn armored_clamps_above_max_hp() {
        let est = calculate_decay_seconds(BuildingMaterial::Armored, 5000);
        assert_eq!(est.remaining_seconds, 43_200);
    }
}
