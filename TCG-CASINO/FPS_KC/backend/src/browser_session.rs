//! Opaque browser sessions: HttpOnly cookies, with no credential in web storage.
use axum::http::{HeaderMap, HeaderValue, header};

use crate::{auth, domain::WireError};

pub const BROWSER_HEADER: &str = "x-fps-browser-session";
pub const COOKIE_NAME: &str = "fps_kc_session";

pub fn requested(headers: &HeaderMap) -> bool {
    let mut values = headers.get_all(BROWSER_HEADER).iter();
    values.next().is_some_and(|value| value == "1") && values.next().is_none()
}

pub fn credential(headers: &HeaderMap) -> Result<&str, WireError> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    if let Some(value) = values.next() {
        if values.next().is_some() {
            return Err(auth::unauthorized());
        }
        let (kind, token) = value
            .to_str()
            .ok()
            .and_then(|value| value.split_once(' '))
            .ok_or_else(auth::unauthorized)?;
        if !kind.eq_ignore_ascii_case("Bearer") {
            return Err(auth::unauthorized());
        }
        auth::token_hash(token)?;
        return Ok(token);
    }
    cookie(headers)?.ok_or_else(auth::unauthorized)
}

pub fn cookie(headers: &HeaderMap) -> Result<Option<&str>, WireError> {
    let mut result = None;
    for value in headers.get_all(header::COOKIE) {
        let value = value.to_str().map_err(|_| auth::unauthorized())?;
        for part in value.split(';') {
            if let Some((name, value)) = part.trim().split_once('=')
                && name == COOKIE_NAME
            {
                if result.is_some() {
                    return Err(auth::unauthorized());
                }
                auth::token_hash(value)?;
                result = Some(value);
            }
        }
    }
    Ok(result)
}

pub fn set_cookie(headers: &HeaderMap, token: &str, max_age: i64) -> HeaderValue {
    // The proxy overwrites this header. Plain HTTP is used only by isolated tests/SSH.
    let secure = headers
        .get("x-forwarded-proto")
        .is_some_and(|value| value == "https");
    let suffix = if secure { "; Secure" } else { "" };
    let value = format!(
        "{COOKIE_NAME}={token}; Path=/api/v2; HttpOnly; SameSite=Strict; Max-Age={max_age}{suffix}"
    );
    HeaderValue::from_str(&value).expect("validated opaque token and fixed cookie attributes")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_ambiguous_credentials_and_never_falls_back_from_a_bad_bearer() {
        let token = "a".repeat(64);
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            format!("other=ok; {COOKIE_NAME}={token}").parse().unwrap(),
        );
        assert_eq!(credential(&headers).unwrap(), token);
        headers.append(
            header::COOKIE,
            format!("{COOKIE_NAME}={token}").parse().unwrap(),
        );
        assert!(credential(&headers).is_err());
        headers.remove(header::COOKIE);
        headers.insert(
            header::COOKIE,
            format!("{COOKIE_NAME}={token}").parse().unwrap(),
        );
        headers.insert(header::AUTHORIZATION, "Bearer forged".parse().unwrap());
        assert!(credential(&headers).is_err());
    }

    #[test]
    fn cookies_are_host_only_httponly_strict_and_secure_on_https() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-proto", "https".parse().unwrap());
        let cookie = set_cookie(&headers, &"a".repeat(64), 3600);
        let cookie = cookie.to_str().unwrap();
        for attribute in [
            "HttpOnly",
            "SameSite=Strict",
            "Secure",
            "Path=/api/v2",
            "Max-Age=3600",
        ] {
            assert!(cookie.contains(attribute));
        }
        assert!(!cookie.contains("Domain="));
    }
}
