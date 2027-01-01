use serde::{Deserialize, Serialize};

/// Monsoon & railhead adhesion regimes for Polach-inspired wheel-rail creep physics.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub enum AdhesionCondition {
    Dry,
    FirstRainDrizzle,
    HeavyRain,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct BogieState {
    pub wheel_speed: f64,        // m/s at rim
    pub normal_load: f64,        // N (includes weight transfer +/- F_t * h_coupler / L_wheelbase)
    pub wheel_inertia_mass: f64, // kg equivalent linear inertia
    pub slip_ratio: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct TractionParams {
    pub mu_peak: f64,
    pub s_peak: f64,
    pub slip_decay: f64, // ~0.45
    pub has_creep_control: bool,
}

impl TractionParams {
    pub fn for_condition(condition: AdhesionCondition, sanding: bool, has_creep_control: bool) -> Self {
        let (base_mu, s_peak) = match condition {
            AdhesionCondition::Dry => (0.36, 0.015),
            AdhesionCondition::FirstRainDrizzle => (0.11, 0.060),
            AdhesionCondition::HeavyRain => (0.20, 0.045),
        };
        let mu_peak = base_mu + if sanding { 0.09 } else { 0.0 };
        Self {
            mu_peak,
            s_peak,
            slip_decay: 0.45,
            has_creep_control,
        }
    }

    pub fn preset_wap4(condition: AdhesionCondition, sanding: bool) -> Self {
        Self::for_condition(condition, sanding, false)
    }

    pub fn preset_wap7(condition: AdhesionCondition, sanding: bool) -> Self {
        Self::for_condition(condition, sanding, true)
    }

    pub fn preset_wag9(condition: AdhesionCondition, sanding: bool) -> Self {
        Self::for_condition(condition, sanding, true)
    }

    pub fn preset_emu(condition: AdhesionCondition, sanding: bool) -> Self {
        Self::for_condition(condition, sanding, true)
    }
}

/// Steps one bogie's wheel-rail creep traction over `dt` seconds (designed for 240 Hz sub-stepping).
/// Returns the longitudinal rail tractive force in Newtons.
pub fn step_bogie_traction(
    b: &mut BogieState,
    train_speed: f64,
    cmd_effort: f64,
    p: &TractionParams,
    dt: f64,
) -> f64 {
    let denom = train_speed.abs().max(b.wheel_speed.abs()).max(0.5);
    let slip = (b.wheel_speed - train_speed) / denom;
    b.slip_ratio = slip;

    let mut eff = cmd_effort;
    if p.has_creep_control && slip.abs() > p.s_peak * 1.15 {
        eff *= (1.0 - ((slip.abs() - p.s_peak) / p.s_peak) * 0.65).clamp(0.25, 1.0);
    }

    let ks = slip.abs() / p.s_peak.max(1e-4);
    let mu = (p.mu_peak
        * ((2.0 * ks) / (1.0 + ks * ks))
        * (1.0 - p.slip_decay * (slip.abs() - p.s_peak).max(0.0).min(0.8)))
    .max(0.02);

    let rail_force = slip.signum() * mu * b.normal_load;
    b.wheel_speed += ((eff - rail_force) / b.wheel_inertia_mass.max(1.0)) * dt;
    rail_force
}

/// Multi-point grade resistance across consist stations: F_grade = -sum(m_i * g * sin(theta_i)).
pub fn multi_point_grade_force(station_masses_kg: &[f64], station_grades_rad: &[f64]) -> f64 {
    const G: f64 = 9.80665;
    station_masses_kg
        .iter()
        .zip(station_grades_rad.iter())
        .map(|(m, theta)| -m * G * theta.sin())
        .sum()
}

/// Davis aerodynamic & rolling drag (N): A + B|v| + C*v^2.
pub fn davis_drag_n(speed_mps: f64, a: f64, b: f64, c: f64) -> f64 {
    let v = speed_mps.abs();
    -(a + b * v + c * v * v) * speed_mps.signum()
}

/// Curve resistance (N) using Indian Railways empirical formula: 600 / R N/t.
pub fn curve_drag_n(mass_kg: f64, curve_radius_m: f64) -> f64 {
    if curve_radius_m.abs() < 1.0 || !curve_radius_m.is_finite() {
        return 0.0;
    }
    let mass_tonnes = mass_kg / 1000.0;
    (600.0 / curve_radius_m.abs()) * mass_tonnes
}
