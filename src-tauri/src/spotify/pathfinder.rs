//! Spotify's web-player GraphQL ("pathfinder") interface, asked with the app's
//! own librespot sign-in. It is unofficial and can change without notice.
//! Translated from ryotunes (github.com/ryoku-dev/ryotunes, GPL-3.0),
//! internal/provider/spotify/pathfinder.go.

use super::{session, PATIENCE};
use serde_json::{json, Value};
use tauri::AppHandle;

const ENDPOINT: &str = "https://api-partner.spotify.com/pathfinder/v2/query";
/// Spotify refuses requests that carry a library's default name.
const AGENT: &str = "Mozilla/5.0 (compatible; VinylDock)";
const LARGEST: u64 = 8 * 1024 * 1024;

/// Runs one persisted query and returns the answer's `data`.
pub(crate) async fn query(app: &tauri::AppHandle, operation: &str, hash: &str, variables: serde_json::Value) -> Result<serde_json::Value, String> {
    let (token, client_token) = tokens(app).await?;
    let body = json!({
        "operationName": operation,
        "variables": variables,
        "extensions": { "persistedQuery": { "version": 1, "sha256Hash": hash } },
    });
    let operation = operation.to_string();
    tauri::async_runtime::spawn_blocking(move || send(&operation, &body, &token, &client_token))
        .await
        .map_err(|e| e.to_string())?
}

async fn tokens(app: &AppHandle) -> Result<(String, String), String> {
    let session = session(app).await?;
    let asked = async {
        let token = session.login5().auth_token().await.map_err(|e| format!("Spotify gave no access token: {e}"))?;
        // Usually accepted without one, so a failure here is not fatal.
        let client_token = session.spclient().client_token().await.unwrap_or_default();
        Ok::<_, String>((token.access_token, client_token))
    };
    tokio::time::timeout(PATIENCE, asked).await.map_err(|_| "Spotify did not answer".to_string())?
}

fn send(operation: &str, body: &Value, token: &str, client_token: &str) -> Result<Value, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(PATIENCE)).build().into();
    let mut request = agent
        .post(ENDPOINT)
        .header("Accept", "application/json")
        .header("User-Agent", AGENT)
        .header("app-platform", "WebPlayer")
        .header("spotify-app-version", "896000000")
        .header("Authorization", &format!("Bearer {token}"));
    if !client_token.is_empty() {
        request = request.header("Client-Token", client_token);
    }
    let failed = |e: ureq::Error| format!("Spotify's {operation} request failed: {e}");
    let mut response = request.send_json(body).map_err(failed)?;
    let answer: Value = response.body_mut().with_config().limit(LARGEST).read_json().map_err(failed)?;
    data(operation, answer)
}

/// A GraphQL refusal arrives as a success carrying `errors`; a stale hash does.
fn data(operation: &str, mut answer: Value) -> Result<Value, String> {
    if let Some(errors) = answer["errors"].as_array().filter(|e| !e.is_empty()) {
        let said: Vec<&str> = errors.iter().filter_map(|e| e["message"].as_str()).collect();
        return Err(format!("Spotify rejected the {operation} query: {}", said.join("; ")));
    }
    match answer["data"].take() {
        Value::Null => Err(format!("Spotify sent no data for {operation}")),
        data => Ok(data),
    }
}

#[cfg(test)]
mod tests {
    use super::{data, json};

    #[test]
    fn returns_data_or_says_why_not() {
        assert_eq!(data("q", json!({"data": {"a": 1}})), Ok(json!({"a": 1})));
        assert!(data("q", json!({"errors": [{"message": "PersistedQueryNotFound"}]})).unwrap_err().contains("PersistedQueryNotFound"));
        assert!(data("q", json!({"data": null})).is_err());
    }
}
