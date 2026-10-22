//! Géométrie des cartes jouables : collisions, points d'apparition et obstacles aux tirs.
//!
//! Les fichiers `maps/*.json` sont générés depuis les cartes du front-end
//! (`frontend/src/game/world/maps/serverMaps.test.ts`, `EXPORT_MAPS=1`). The selected map is
//! returned in match metadata and snapshots; UUID selection is only the default fallback.

use std::sync::OnceLock;

use serde::Deserialize;
use uuid::Uuid;

use crate::{
    domain::PlayerSnapshot,
    simulation::{GRAVITY, JUMP_SPEED, MOVE_SPEED},
};

/// Rayon (m) et hauteur du joueur, hauteur de marche franchissable, tolérance de contact.
const RADIUS: f32 = 0.3;
const HEIGHT: f32 = 1.7;
const STEP: f32 = 0.5;
const EPS: f32 = 0.01;
const VOID_Y: f32 = -30.0;

const SOURCES: [&str; 5] = [
    include_str!("../maps/epsi-nantes.json"),
    include_str!("../maps/nantes-chateau.json"),
    include_str!("../maps/battle-royale.json"),
    include_str!("../maps/depot.json"),
    include_str!("../maps/range.json"),
];

#[derive(Debug, Deserialize)]
pub struct MapGeom {
    pub id: String,
    pub half_x: f32,
    pub half_z: f32,
    /// `[min_x, max_x, min_y, max_y, min_z, max_z]`
    pub boxes: Vec<[f32; 6]>,
    pub spawns: Vec<[f32; 3]>,
}

pub fn all() -> &'static [MapGeom] {
    static MAPS: OnceLock<Vec<MapGeom>> = OnceLock::new();
    MAPS.get_or_init(|| {
        SOURCES
            .iter()
            .map(|source| serde_json::from_str(source).expect("valid map file"))
            .collect()
    })
}

/// Carte tirée au sort pour une partie : premiers 32 bits de l'identifiant modulo le nombre de cartes.
pub fn for_match(id: Uuid) -> &'static MapGeom {
    let b = id.as_bytes();
    let n = u32::from_be_bytes([b[0], b[1], b[2], b[3]]);
    let maps: Vec<_> = all()
        .iter()
        .filter(|map| map.id != "battle-royale")
        .collect();
    maps[n as usize % maps.len()]
}

pub fn by_id(id: &str) -> Option<&'static MapGeom> {
    all()
        .iter()
        .find(|map| map.id == id && map.id != "battle-royale")
}

impl MapGeom {
    /// Opposing squads spawn at separate ends, on validated floor positions.
    pub fn team_spawn(&self, team: u8, slot: usize, squad: u8) -> [f32; 3] {
        if self.spawns.is_empty() {
            return self.spawn(0);
        }
        let base = self.spawn(0);
        let mut positions: Vec<_> = self.spawns.iter().collect();
        let distance = |p: &[f32; 3]| (p[0] - base[0]).powi(2) + (p[2] - base[2]).powi(2);
        positions.sort_by(|a, b| distance(a).total_cmp(&distance(b)));
        let index = if team == 1 {
            slot
        } else if team == 2 {
            positions.len() - 1 - (slot % positions.len())
        } else {
            usize::from(team - 2) * usize::from(squad) + slot
        };
        *positions[index % positions.len()]
    }
    /// Rayon de départ de la zone : couvre tous les points d'apparition.
    pub fn zone_start(&self) -> f32 {
        self.spawns
            .iter()
            .map(|s| s[0].hypot(s[2]) + 8.0)
            .fold(45.0, f32::max)
    }

    pub fn spawn(&self, index: usize) -> [f32; 3] {
        if self.spawns.is_empty() {
            return [0.0, 0.0, 0.0];
        }
        self.spawns[index % self.spawns.len()]
    }

    fn overlaps_footprint(b: &[f32; 6], x: f32, z: f32) -> bool {
        b[1] > x - RADIUS && b[0] < x + RADIUS && b[5] > z - RADIUS && b[4] < z + RADIUS
    }

    /// Plus haute face supérieure d'un obstacle qui gêne un joueur dont les pieds sont à `y`.
    fn blocker_top(&self, x: f32, y: f32, z: f32) -> Option<f32> {
        self.boxes
            .iter()
            .filter(|b| b[3] > y + EPS && b[2] < y + HEIGHT && Self::overlaps_footprint(b, x, z))
            .map(|b| b[3])
            .reduce(f32::max)
    }

    fn floor_below(&self, x: f32, y: f32, z: f32) -> Option<f32> {
        self.boxes
            .iter()
            .filter(|b| b[3] <= y + EPS && Self::overlaps_footprint(b, x, z))
            .map(|b| b[3])
            .reduce(f32::max)
    }

    fn ceiling_above(&self, x: f32, y: f32, z: f32) -> Option<f32> {
        self.boxes
            .iter()
            .filter(|b| b[2] >= y + HEIGHT - EPS && Self::overlaps_footprint(b, x, z))
            .map(|b| b[2])
            .reduce(f32::min)
    }

    /// Hauteur des pieds après un déplacement horizontal vers `(nx, nz)`, ou `None` s'il est bloqué.
    fn try_move(&self, y: f32, nx: f32, nz: f32, grounded: bool) -> Option<f32> {
        match self.blocker_top(nx, y, nz) {
            None => Some(y),
            Some(top) if grounded && top - y <= STEP && self.blocker_top(nx, top, nz).is_none() => {
                Some(top)
            }
            _ => None,
        }
    }

    /// Un pas de simulation d'un joueur : marche (axes séparés, petites marches franchies), saut,
    /// gravité, sol et plafond. `move_x`/`move_z` sont les intentions déjà normalisées.
    pub fn step(&self, s: &mut PlayerSnapshot, move_x: f32, move_z: f32, jump: bool, dt: f32) {
        s.velocity.x = move_x * MOVE_SPEED;
        s.velocity.z = move_z * MOVE_SPEED;
        let (mut x, mut y, mut z) = (s.position.x, s.position.y, s.position.z);
        let (bx, bz) = (self.half_x - 0.5, self.half_z - 0.5);

        let nx = (x + s.velocity.x * dt).clamp(-bx, bx);
        if let Some(ny) = self.try_move(y, nx, z, s.grounded) {
            x = nx;
            y = ny;
        }
        let nz = (z + s.velocity.z * dt).clamp(-bz, bz);
        if let Some(ny) = self.try_move(y, x, nz, s.grounded) {
            z = nz;
            y = ny;
        }

        if jump && s.grounded {
            s.velocity.y = JUMP_SPEED;
            s.grounded = false;
        }
        if s.grounded {
            match self.floor_below(x, y, z) {
                Some(floor) if y - floor <= 0.1 => {
                    y = floor;
                    s.velocity.y = 0.0;
                }
                _ => s.grounded = false,
            }
        }
        if !s.grounded {
            s.velocity.y -= GRAVITY * dt;
            let mut ny = y + s.velocity.y * dt;
            if s.velocity.y > 0.0 {
                if let Some(ceiling) = self.ceiling_above(x, y, z)
                    && ny + HEIGHT > ceiling
                {
                    ny = ceiling - HEIGHT;
                    s.velocity.y = 0.0;
                }
            } else if let Some(floor) = self.floor_below(x, y, z)
                && ny <= floor
            {
                ny = floor;
                s.velocity.y = 0.0;
                s.grounded = true;
            }
            y = ny;
        }

        if y < VOID_Y {
            let [sx, sy, sz] = self.spawn(0);
            (x, y, z) = (sx, sy, sz);
            s.velocity.y = 0.0;
            s.grounded = true;
        }
        s.position.x = x;
        s.position.y = y;
        s.position.z = z;
    }

    /// Vrai si un obstacle coupe le rayon avant `max_dist` (les tirs ne traversent pas les murs).
    pub fn ray_blocked(&self, origin: [f32; 3], dir: [f32; 3], max_dist: f32) -> bool {
        self.boxes.iter().any(|b| {
            let mut near = 0.0_f32;
            let mut far = max_dist;
            for axis in 0..3 {
                let (lo, hi) = (b[axis * 2], b[axis * 2 + 1]);
                if dir[axis].abs() < 1e-9 {
                    if origin[axis] < lo || origin[axis] > hi {
                        return false;
                    }
                } else {
                    let (t1, t2) = (
                        (lo - origin[axis]) / dir[axis],
                        (hi - origin[axis]) / dir[axis],
                    );
                    near = near.max(t1.min(t2));
                    far = far.min(t1.max(t2));
                    if near > far {
                        return false;
                    }
                }
            }
            true
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Vector3;
    use std::collections::BTreeSet;

    fn flat() -> MapGeom {
        MapGeom {
            id: "test".into(),
            half_x: 20.0,
            half_z: 20.0,
            boxes: vec![
                [-20.0, 20.0, -2.0, 0.0, -20.0, 20.0], // sol
                [5.0, 6.0, 0.0, 3.0, -20.0, 20.0],     // mur
                [-3.0, -2.0, 0.0, 0.4, -20.0, 20.0],   // marche
            ],
            spawns: vec![[0.0, 0.0, 0.0]],
        }
    }

    fn player() -> PlayerSnapshot {
        PlayerSnapshot {
            player_id: Uuid::nil(),
            display_name: String::new(),
            position: Vector3::default(),
            velocity: Vector3::default(),
            grounded: true,
            health: 100,
            shield: 50,
            ammo: 30,
            last_processed_sequence: 0,
        }
    }

    #[test]
    fn walls_block_and_low_steps_are_climbed() {
        let map = flat();
        let mut p = player();
        for _ in 0..600 {
            map.step(&mut p, 1.0, 0.0, false, 1.0 / 60.0);
        }
        assert!(
            p.position.x < 5.0 - RADIUS + 0.01,
            "mur traversé : {}",
            p.position.x
        );
        let mut q = player();
        q.position.x = -1.0;
        for _ in 0..120 {
            map.step(&mut q, -1.0, 0.0, false, 1.0 / 60.0);
        }
        assert!(
            q.position.x < -3.0,
            "marche non franchie : {}",
            q.position.x
        );
        assert!(q.grounded);
    }

    #[test]
    fn jump_lands_back_on_the_floor() {
        let map = flat();
        let mut p = player();
        map.step(&mut p, 0.0, 0.0, true, 1.0 / 60.0);
        assert!(!p.grounded);
        for _ in 0..120 {
            map.step(&mut p, 0.0, 0.0, false, 1.0 / 60.0);
        }
        assert!(p.grounded);
        assert_eq!(p.position.y, 0.0);
    }

    #[test]
    fn rays_stop_at_walls() {
        let map = flat();
        assert!(map.ray_blocked([0.0, 1.5, 0.0], [1.0, 0.0, 0.0], 10.0));
        assert!(!map.ray_blocked([0.0, 1.5, 0.0], [1.0, 0.0, 0.0], 4.0));
    }

    #[test]
    fn every_map_loads_and_has_free_spawns() {
        let mut ids = BTreeSet::new();
        for map in all() {
            assert!(ids.insert(map.id.clone()));
            assert!(!map.spawns.is_empty(), "{} sans spawn", map.id);
            for s in &map.spawns {
                assert!(
                    map.blocker_top(s[0], s[1], s[2]).is_none(),
                    "{} : spawn bloqué en {:?}",
                    map.id,
                    s
                );
            }
        }
        assert_eq!(all().len(), 5);
    }

    #[test]
    fn match_ids_pick_stable_maps() {
        let id = Uuid::parse_str("00000003-0000-4000-8000-000000000000").unwrap();
        assert_eq!(for_match(id).id, "range");
        assert!(by_id("battle-royale").is_none());
    }
}
