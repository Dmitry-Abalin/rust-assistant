use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GeneticsPriority {
    BestOverall = 0, // Max green (G+Y+H), 0 red
    FastGrowthG = 1, // Prefer G among greens
    HighYieldY = 2,  // Prefer Y among greens
}

#[derive(Debug, Clone, PartialEq)]
pub struct CrossStep {
    pub step_number: u8,
    pub center_clone: String,
    pub neighbors: Vec<String>,
    pub child: String,
    pub green_count: usize,
    pub red_count: usize,
    pub success_chance_pct: u8,
    pub tie_slots: Vec<usize>,
    pub score: i32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MultiGenResult {
    pub final_child: String,
    pub green_count: usize,
    pub red_count: usize,
    pub success_chance_pct: u8,
    pub score: i32,
    pub generations_used: u8,
    pub steps: Vec<CrossStep>,
}

pub fn is_valid_genotype(g: &str) -> bool {
    g.len() == 6 && g.chars().all(|c| matches!(c, 'G' | 'Y' | 'H' | 'W' | 'X'))
}

/// Simulates Rust crossbreeding where `center` is overwritten by `neighbors`
/// when neighbor weight exceeds center gene weight (0.6 for G/Y/H, 1.0 for W/X).
pub fn simulate_rust_cross(center: &str, neighbors: &[String]) -> Option<(String, u8, Vec<usize>)> {
    if !is_valid_genotype(center) || neighbors.len() < 2 || neighbors.iter().any(|p| !is_valid_genotype(p)) {
        return None;
    }

    let mut child = String::with_capacity(6);
    let mut chance: f64 = 100.0;
    let mut tie_slots = Vec::new();

    for slot in 0..6 {
        let center_gene = center.as_bytes()[slot] as char;
        let center_wt = if center_gene == 'W' || center_gene == 'X' { 1.0 } else { 0.6 };

        let mut weights: HashMap<char, f64> = HashMap::new();
        for p in neighbors {
            let gene = p.as_bytes()[slot] as char;
            let wt = if gene == 'W' || gene == 'X' { 1.0 } else { 0.6 };
            *weights.entry(gene).or_insert(0.0) += wt;
        }

        let mut max_w = 0.0f64;
        for &w in weights.values() {
            if w > max_w {
                max_w = w;
            }
        }

        // Neighbors only overwrite center if max_w strictly exceeds center_wt
        if max_w <= center_wt + 1e-4 {
            child.push(center_gene);
            continue;
        }

        let mut winners: Vec<char> = weights
            .iter()
            .filter(|(_, &w)| (w - max_w).abs() < 1e-4)
            .map(|(&g, _)| g)
            .collect();
        winners.sort_by_key(|&g| match g {
            'G' => 0,
            'Y' => 1,
            'H' => 2,
            'W' => 3,
            _ => 4,
        });

        if winners.len() > 1 {
            tie_slots.push(slot);
            chance /= winners.len() as f64;
        }
        child.push(winners[0]);
    }

    Some((child, chance.round().clamp(1.0, 100.0) as u8, tie_slots))
}

pub fn simulate_cross(parents: &[String]) -> Option<String> {
    if parents.len() < 2 {
        return None;
    }
    simulate_rust_cross(&parents[0], &parents[1..]).map(|(c, _, _)| c)
}

pub fn score_genotype(g: &str, priority: GeneticsPriority, chance_pct: u8) -> i32 {
    let greens = g.chars().filter(|c| matches!(c, 'G' | 'Y' | 'H')).count() as i32;
    let reds = g.chars().filter(|c| matches!(c, 'W' | 'X')).count() as i32;
    let g_count = g.chars().filter(|c| *c == 'G').count() as i32;
    let y_count = g.chars().filter(|c| *c == 'Y').count() as i32;
    let h_count = g.chars().filter(|c| *c == 'H').count() as i32;

    let mut score = (greens * 100) - (reds * 250);
    if reds == 0 {
        score += 300;
    }
    // Strongly prefer 100% deterministic outcomes over 50/50 RNG
    if chance_pct == 100 {
        score += 180;
    } else {
        score -= (100 - chance_pct as i32) * 2;
    }

    match priority {
        GeneticsPriority::BestOverall => {
            score += (g_count * 12) + (y_count * 12) + (h_count * 4);
            score -= (g_count - y_count).abs() * 5;
        }
        GeneticsPriority::FastGrowthG => {
            score += (g_count * 20) + (y_count * 6) + (h_count * 2);
        }
        GeneticsPriority::HighYieldY => {
            score += (y_count * 20) + (g_count * 6) + (h_count * 2);
        }
    }
    score
}

fn find_best_single_gen(
    pool: &[String],
    priority: GeneticsPriority,
    allow_rng: bool,
) -> Vec<CrossStep> {
    let mut best_by_child: HashMap<String, CrossStep> = HashMap::new();
    let lim = pool.len().min(10);

    let mut consider = |center: &str, neighbors: Vec<String>| {
        if let Some((child, chance_pct, tie_slots)) = simulate_rust_cross(center, &neighbors) {
            if !allow_rng && !tie_slots.is_empty() {
                return;
            }
            let score = score_genotype(&child, priority, chance_pct);
            let green_count = child.chars().filter(|c| matches!(c, 'G' | 'Y' | 'H')).count();
            let red_count = child.chars().filter(|c| matches!(c, 'W' | 'X')).count();
            let replace = best_by_child.get(&child).is_none_or(|prev| {
                chance_pct > prev.success_chance_pct
                    || (chance_pct == prev.success_chance_pct && neighbors.len() < prev.neighbors.len())
            });
            if replace {
                best_by_child.insert(
                    child.clone(),
                    CrossStep {
                        step_number: 1,
                        center_clone: center.to_string(),
                        neighbors,
                        child,
                        green_count,
                        red_count,
                        success_chance_pct: chance_pct,
                        tie_slots,
                        score,
                    },
                );
            }
        }
    };

    for c_idx in 0..lim {
        let center = &pool[c_idx];
        // 2 neighbors (allow reusing same clone up to 2x if needed, or distinct clones)
        for i in 0..lim {
            for j in i..lim {
                if i == c_idx && j == c_idx {
                    continue;
                }
                consider(center, vec![pool[i].clone(), pool[j].clone()]);
            }
        }
        // 3 neighbors
        let lim3 = lim.min(8);
        for i in 0..lim3 {
            for j in i..lim3 {
                for k in (j + 1)..lim3 {
                    consider(center, vec![pool[i].clone(), pool[j].clone(), pool[k].clone()]);
                }
            }
        }
        // 4 neighbors
        let lim4 = lim.min(6);
        for i in 0..lim4 {
            for j in (i + 1)..lim4 {
                for k in (j + 1)..lim4 {
                    for m in (k + 1)..lim4 {
                        consider(
                            center,
                            vec![
                                pool[i].clone(),
                                pool[j].clone(),
                                pool[k].clone(),
                                pool[m].clone(),
                            ],
                        );
                    }
                }
            }
        }
    }

    let mut list: Vec<CrossStep> = best_by_child.into_values().collect();
    list.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.neighbors.len().cmp(&b.neighbors.len()))
    });
    list
}

pub fn solve_best_cross(
    clones: &[String],
    priority: GeneticsPriority,
    max_generations: u8,
    allow_rng: bool,
) -> Option<MultiGenResult> {
    let mut seen = HashSet::new();
    let unique: Vec<String> = clones
        .iter()
        .map(|s| s.trim().to_uppercase())
        .filter(|s| is_valid_genotype(s) && seen.insert(s.clone()))
        .collect();

    if unique.len() < 2 {
        return None;
    }

    let gen1_candidates = find_best_single_gen(&unique, priority, allow_rng);
    let best_gen1 = gen1_candidates.first()?.clone();

    let mut best_result = MultiGenResult {
        final_child: best_gen1.child.clone(),
        green_count: best_gen1.green_count,
        red_count: best_gen1.red_count,
        success_chance_pct: best_gen1.success_chance_pct,
        score: best_gen1.score,
        generations_used: 1,
        steps: vec![best_gen1.clone()],
    };

    if max_generations < 2 {
        return Some(best_result);
    }

    for intermediate in gen1_candidates.iter().take(6) {
        if unique.contains(&intermediate.child) {
            continue;
        }
        let mut gen2_pool = Vec::with_capacity(unique.len() + 1);
        gen2_pool.push(intermediate.child.clone());
        gen2_pool.extend(unique.iter().cloned());

        let gen2_candidates = find_best_single_gen(&gen2_pool, priority, allow_rng);
        if let Some(best_gen2) = gen2_candidates.first() {
            if best_gen2.score > best_result.score {
                let mut step2 = best_gen2.clone();
                step2.step_number = 2;
                let combined_chance = ((f64::from(intermediate.success_chance_pct)
                    * f64::from(step2.success_chance_pct))
                    / 100.0)
                    .round()
                    .clamp(1.0, 100.0) as u8;
                best_result = MultiGenResult {
                    final_child: step2.child.clone(),
                    green_count: step2.green_count,
                    red_count: step2.red_count,
                    success_chance_pct: combined_chance,
                    score: step2.score,
                    generations_used: 2,
                    steps: vec![intermediate.clone(), step2],
                };
            }
        }
    }

    Some(best_result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_deterministic_cross_with_center_and_neighbors() {
        let clones = vec![
            "GGYYYX".to_string(),
            "GYYGGH".to_string(),
            "YYGGGH".to_string(),
        ];
        let best = solve_best_cross(&clones, GeneticsPriority::BestOverall, 1, false).expect("combo");
        assert_eq!(best.red_count, 0);
        assert_eq!(best.green_count, 6);
        assert_eq!(best.success_chance_pct, 100);
    }

    #[test]
    fn detects_50_50_ties_in_slots() {
        let (child, chance, ties) = simulate_rust_cross(
            "XXXXXX",
            &["GGGGGG".to_string(), "YYYYYY".to_string()],
        )
        .expect("sim");
        // Neighbors tie G vs Y on all 6 slots with 0.6 weight (does not beat X=1.0, so center X remains!)
        assert_eq!(child, "XXXXXX");
        assert_eq!(chance, 100);
        assert!(ties.is_empty());

        let (_c2, chance2, ties2) = simulate_rust_cross(
            "GGGGGG",
            &[
                "YYYYYY".to_string(),
                "YYYYYY".to_string(),
                "HHHHHH".to_string(),
                "HHHHHH".to_string(),
            ],
        )
        .expect("sim2");
        assert!(!ties2.is_empty());
        assert!(chance2 < 100);
    }
}
