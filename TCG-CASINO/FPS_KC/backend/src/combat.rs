use serde::Deserialize;

use crate::domain::{Vector3, WireError};

pub const SHOT_RANGE: f32 = 80.0;
pub const SHOT_DAMAGE: u16 = 35;
/// Dégâts d'un tir qui doit tuer quel que soit l'état de la cible (bouclier + santé = 150 max).
pub const LETHAL_DAMAGE: u16 = 1000;
const HEAD_CENTER_HEIGHT: f32 = 1.55;
const HEAD_RADIUS: f32 = 0.28;
const HEADSHOT_MULTIPLIER: f32 = 2.0;

/// Armes de coffre connues du serveur. Une nouvelle arme s'ajoute ici et dans `base_damage`.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WeaponKind {
    Pistol,
    Ak,
    Shotgun,
    Sniper,
}

/// Plus l'arme est rare, plus elle fait mal.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Rarity {
    Common,
    Rare,
    UltraRare,
    Epic,
    Legendary,
}

fn base_damage(weapon: WeaponKind) -> f32 {
    match weapon {
        WeaponKind::Pistol => 20.0,
        WeaponKind::Ak => 26.0,
        WeaponKind::Shotgun => 55.0,
        WeaponKind::Sniper => 90.0,
    }
}

fn rarity_multiplier(rarity: Rarity) -> f32 {
    match rarity {
        Rarity::Common => 1.0,
        Rarity::Rare => 1.15,
        Rarity::UltraRare => 1.3,
        Rarity::Epic => 1.5,
        Rarity::Legendary => 1.75,
    }
}

/// Dégâts d'un tir touchant. Sans arme déclarée (ancien client) : 35, sans bonus de tête.
/// Avec arme : dégâts de base x rareté, doublés à la tête ; une balle de sniper à la tête tue.
pub fn shot_damage(weapon: Option<WeaponKind>, rarity: Option<Rarity>, headshot: bool) -> u16 {
    let Some(weapon) = weapon else {
        return SHOT_DAMAGE;
    };
    if weapon == WeaponKind::Sniper && headshot {
        return LETHAL_DAMAGE;
    }
    let head = if headshot { HEADSHOT_MULTIPLIER } else { 1.0 };
    let rarity = rarity_multiplier(rarity.unwrap_or(Rarity::Common));
    (base_damage(weapon) * rarity * head).round() as u16
}

pub fn normalize_direction(direction: Vector3) -> Result<Vector3, WireError> {
    let values = [direction.x, direction.y, direction.z];
    let length = direction.x.hypot(direction.y).hypot(direction.z);
    if values
        .iter()
        .any(|v| !v.is_finite() || !(-1.0..=1.0).contains(v))
        || !(0.99..=1.01).contains(&length)
    {
        return Err(WireError::new(
            "invalid_shot",
            "Direction must be a finite unit vector",
        ));
    }
    Ok(Vector3 {
        x: direction.x / length,
        y: direction.y / length,
        z: direction.z / length,
    })
}

/// Intersection with the authoritative standing body sphere, including its near face.
pub fn body_intersection(origin: Vector3, direction: Vector3, feet: Vector3) -> Option<f32> {
    sphere_intersection(origin, direction, feet, 1.0, 0.65)
}

/// Intersection with the head sphere (small, centred at eye level).
pub fn head_intersection(origin: Vector3, direction: Vector3, feet: Vector3) -> Option<f32> {
    sphere_intersection(origin, direction, feet, HEAD_CENTER_HEIGHT, HEAD_RADIUS)
}

fn sphere_intersection(
    origin: Vector3,
    direction: Vector3,
    feet: Vector3,
    center_height: f32,
    radius: f32,
) -> Option<f32> {
    let offset = Vector3 {
        x: origin.x - feet.x,
        y: origin.y - feet.y - center_height,
        z: origin.z - feet.z,
    };
    let b = offset.x * direction.x + offset.y * direction.y + offset.z * direction.z;
    let c = offset.x * offset.x + offset.y * offset.y + offset.z * offset.z - radius * radius;
    let discriminant = b * b - c;
    if discriminant < 0.0 {
        return None;
    }
    let near = -b - discriminant.sqrt();
    let far = -b + discriminant.sqrt();
    if far < 0.0 || near > SHOT_RANGE {
        None
    } else {
        Some(near.max(0.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn damage_grows_with_rarity_and_headshots_and_sniper_headshot_kills() {
        let dmg = |w, r, h| shot_damage(Some(w), Some(r), h);
        assert_eq!(shot_damage(None, None, true), SHOT_DAMAGE);
        assert!(
            dmg(WeaponKind::Ak, Rarity::Legendary, false)
                > dmg(WeaponKind::Ak, Rarity::Rare, false)
        );
        assert!(dmg(WeaponKind::Ak, Rarity::Common, false) > 0);
        assert_eq!(
            dmg(WeaponKind::Ak, Rarity::Common, true),
            2 * dmg(WeaponKind::Ak, Rarity::Common, false)
        );
        assert!(dmg(WeaponKind::Sniper, Rarity::Common, true) >= 150);
    }

    #[test]
    fn head_is_hit_at_eye_level_but_not_at_the_chest() {
        let direction = Vector3 {
            x: 1.0,
            y: 0.0,
            z: 0.0,
        };
        let feet = Vector3 {
            x: 10.0,
            y: 0.0,
            z: 0.0,
        };
        let eye = Vector3 {
            x: 0.0,
            y: 1.5,
            z: 0.0,
        };
        let chest = Vector3 {
            x: 0.0,
            y: 1.0,
            z: 0.0,
        };
        assert!(head_intersection(eye, direction, feet).is_some());
        assert!(head_intersection(chest, direction, feet).is_none());
        assert!(body_intersection(chest, direction, feet).is_some());
    }

    #[test]
    fn validates_direction_and_rejects_targets_behind_or_out_of_range() {
        assert!(normalize_direction(Vector3::default()).is_err());
        assert!(
            normalize_direction(Vector3 {
                x: f32::NAN,
                y: 0.0,
                z: 1.0
            })
            .is_err()
        );
        let direction = Vector3 {
            x: 1.0,
            y: 0.0,
            z: 0.0,
        };
        let origin = Vector3 {
            x: 0.0,
            y: 1.5,
            z: 0.0,
        };
        assert!(
            body_intersection(
                origin,
                direction,
                Vector3 {
                    x: 10.0,
                    y: 0.0,
                    z: 0.0
                }
            )
            .is_some()
        );
        for x in [-10.0, 81.0] {
            assert!(body_intersection(origin, direction, Vector3 { x, y: 0.0, z: 0.0 }).is_none());
        }
    }
}
