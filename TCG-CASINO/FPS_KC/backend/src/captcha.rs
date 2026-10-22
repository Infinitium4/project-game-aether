//! Self-hosted captcha: a short-lived, single-use code drawn as a distorted SVG.
//! No third-party service is involved, so nothing leaves the server.
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use crate::domain::WireError;

const TTL: Duration = Duration::from_secs(5 * 60);
const MAX_PENDING: usize = 2000;
const DIGITS: usize = 5;

/// 5x7 bitmap font, one row per entry, most significant of the 5 bits on the left.
const FONT: [[u8; 7]; 10] = [
    [
        0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110,
    ],
    [
        0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110,
    ],
    [
        0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111,
    ],
    [
        0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110,
    ],
    [
        0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010,
    ],
    [
        0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110,
    ],
    [
        0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110,
    ],
    [
        0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000,
    ],
    [
        0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110,
    ],
    [
        0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100,
    ],
];

pub struct Challenge {
    pub id: String,
    pub svg: String,
    /// Only the server keeps this; HTTP handlers must not send it to the client.
    pub answer: String,
}

#[derive(Default)]
pub struct Captchas(Mutex<HashMap<String, (String, Instant)>>);

fn random(buffer: &mut [u8]) -> Result<(), WireError> {
    getrandom::fill(buffer)
        .map_err(|_| WireError::new("auth_unavailable", "Secure randomness is unavailable"))
}

fn render(digits: &[u8], noise: &[u8]) -> String {
    let mut bytes = noise.iter().copied();
    let mut next = move || u32::from(bytes.next().unwrap_or(0));
    let mut svg = String::from(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"70\" viewBox=\"0 0 200 70\"><rect width=\"200\" height=\"70\" fill=\"#15191f\"/>",
    );
    for _ in 0..7 {
        let (x1, y1, x2, y2) = (next() % 200, next() % 70, next() % 200, next() % 70);
        let shade = 90 + next() % 90;
        svg.push_str(&format!(
            "<line x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" stroke=\"rgb({shade},{shade},{})\" stroke-width=\"2\"/>",
            shade + 40
        ));
    }
    for (index, digit) in digits.iter().enumerate() {
        let left = 10 + index as u32 * 37;
        let top = 14 + next() % 12;
        let angle = i32::try_from(next() % 41).unwrap_or(0) - 20;
        svg.push_str(&format!(
            "<g fill=\"#f2b84b\" transform=\"rotate({angle} {} {})\">",
            left + 13,
            top + 17
        ));
        for (row, bits) in FONT[usize::from(*digit)].iter().enumerate() {
            for col in 0..5 {
                if bits >> (4 - col) & 1 == 1 {
                    let jitter = next() % 2;
                    svg.push_str(&format!(
                        "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"/>",
                        left + col * 5,
                        top + row as u32 * 5 + jitter,
                        5 + next() % 2,
                        5
                    ));
                }
            }
        }
        svg.push_str("</g>");
    }
    for _ in 0..30 {
        let (x, y) = (next() % 200, next() % 70);
        svg.push_str(&format!(
            "<circle cx=\"{x}\" cy=\"{y}\" r=\"1.5\" fill=\"#8a93a3\"/>"
        ));
    }
    svg.push_str("</svg>");
    svg
}

impl Captchas {
    pub fn issue(&self) -> Result<Challenge, WireError> {
        let mut buffer = [0u8; 32 + DIGITS + 256];
        random(&mut buffer)?;
        let id = hex::encode(&buffer[..32]);
        let digits: Vec<u8> = buffer[32..32 + DIGITS].iter().map(|b| b % 10).collect();
        let answer: String = digits.iter().map(|d| char::from(b'0' + d)).collect();
        let svg = render(&digits, &buffer[32 + DIGITS..]);
        let now = Instant::now();
        let mut pending = self.0.lock().expect("captcha lock");
        pending.retain(|_, (_, expires)| *expires > now);
        if pending.len() >= MAX_PENDING {
            return Err(WireError::new(
                "rate_limited",
                "Too many pending captchas; retry in one minute",
            ));
        }
        pending.insert(id.clone(), (answer.clone(), now + TTL));
        Ok(Challenge { id, svg, answer })
    }

    /// Every attempt consumes the challenge, so a wrong guess requires a new image.
    pub fn verify(&self, id: &str, answer: &str) -> Result<(), WireError> {
        let entry = self.0.lock().expect("captcha lock").remove(id);
        match entry {
            Some((expected, expires)) if expires > Instant::now() && expected == answer.trim() => {
                Ok(())
            }
            _ => Err(WireError::new(
                "captcha_invalid",
                "Captcha is wrong or expired",
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn challenges_are_single_use() {
        let captchas = Captchas::default();
        let challenge = captchas.issue().unwrap();
        assert_eq!(challenge.answer.len(), DIGITS);
        assert!(challenge.svg.starts_with("<svg") && !challenge.svg.contains(&challenge.answer));
        assert!(captchas.verify(&challenge.id, "wrong").is_err());
        assert!(captchas.verify(&challenge.id, &challenge.answer).is_err());
        let challenge = captchas.issue().unwrap();
        assert!(captchas.verify(&challenge.id, &challenge.answer).is_ok());
        assert!(captchas.verify(&challenge.id, &challenge.answer).is_err());
    }
}
