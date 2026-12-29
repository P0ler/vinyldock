//! An Edge of our own, with its own profile and no window, driven over its
//! DevTools port on this PC only.

use serde_json::{json, Value};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};
use tungstenite::{Message, WebSocket};

const PATIENCE: Duration = Duration::from_secs(3);
const STARTING: Duration = Duration::from_secs(15);

pub struct Browser {
    child: Child,
    socket: WebSocket<TcpStream>,
    last: u64,
}

fn edge() -> Option<PathBuf> {
    ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
        .iter()
        .filter_map(|folder| std::env::var_os(folder))
        .map(|folder| PathBuf::from(folder).join(r"Microsoft\Edge\Application\msedge.exe"))
        .find(|path| path.exists())
}

/// The port Edge chose and wrote into its profile, and the page's address there.
fn page_address(profile: &Path) -> Option<(u16, String)> {
    let written = std::fs::read_to_string(profile.join("DevToolsActivePort")).ok()?;
    let port: u16 = written.lines().next()?.trim().parse().ok()?;
    let list: Value = ureq::get(format!("http://127.0.0.1:{port}/json/list"))
        .call()
        .ok()?
        .body_mut()
        .read_json()
        .ok()?;
    let page = list.as_array()?.iter().find(|target| target["type"] == "page")?;
    Some((port, page["webSocketDebuggerUrl"].as_str()?.to_string()))
}

fn connect(port: u16, address: String) -> Result<WebSocket<TcpStream>, String> {
    let stream = TcpStream::connect(("127.0.0.1", port)).map_err(|e| e.to_string())?;
    stream.set_read_timeout(Some(PATIENCE)).map_err(|e| e.to_string())?;
    Ok(tungstenite::client(address, stream).map_err(|e| e.to_string())?.0)
}

impl Browser {
    pub fn start(profile: &Path) -> Result<Self, String> {
        let path = edge().ok_or("Microsoft Edge was not found")?;
        std::fs::create_dir_all(profile).map_err(|e| e.to_string())?;
        // One left running by a run that was cut off would take over the new one.
        if let Some(mut left) = page_address(profile).and_then(|(port, url)| connect(port, url).ok()) {
            let _ = left.send(Message::text(json!({ "id": 1, "method": "Browser.close" }).to_string()));
            let _ = left.read();
            std::thread::sleep(Duration::from_secs(1));
        }
        // Left from the last run, it would name a port nobody answers on.
        let _ = std::fs::remove_file(profile.join("DevToolsActivePort"));
        let mut command = Command::new(path);
        command
            .arg(format!("--user-data-dir={}", profile.display()))
            .args(["--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check"])
            .args(["--disable-extensions", "--disable-sync", "--autoplay-policy=no-user-gesture-required"])
            .args(["--disable-background-timer-throttling", "--disable-renderer-backgrounding"]);
        // Media keys and the system's now-playing are vinyldock's to handle.
        command.arg("--disable-features=HardwareMediaKeyHandling,MediaSessionService");
        // Spotify turns away a browser that calls itself headless.
        command.args(["--headless=new", "--window-size=1280,900"]).arg(format!("--user-agent={USER_AGENT}")).arg("about:blank");
        let mut child = command.spawn().map_err(|e| format!("Edge did not start: {e}"))?;
        let begun = Instant::now();
        while begun.elapsed() < STARTING {
            std::thread::sleep(Duration::from_millis(200));
            let Some((port, socket_url)) = page_address(profile) else { continue };
            let socket = connect(port, socket_url)?;
            return Ok(Self { child, socket, last: 0 });
        }
        let _ = child.kill();
        Err("Edge did not answer".into())
    }

    fn call(&mut self, method: &str, params: Value) -> Option<Value> {
        self.last += 1;
        let asked = json!({ "id": self.last, "method": method, "params": params });
        self.socket.send(Message::text(asked.to_string())).ok()?;
        let begun = Instant::now();
        while begun.elapsed() < PATIENCE {
            let Message::Text(text) = self.socket.read().ok()? else { continue };
            let answer: Value = serde_json::from_str(&text).ok()?;
            if answer["id"].as_u64() == Some(self.last) {
                return Some(answer["result"].clone());
            }
        }
        None
    }

    /// What `script` gives on the page.
    pub fn eval(&mut self, script: &str) -> Option<Value> {
        let answer = self.call("Runtime.evaluate", json!({ "expression": script, "returnByValue": true }))?;
        answer["result"].get("value").cloned()
    }

    /// Runs `script` at the start of every page from now on.
    pub fn on_every_page(&mut self, script: &str) {
        self.call("Page.enable", json!({}));
        self.call("Page.addScriptToEvaluateOnNewDocument", json!({ "source": script }));
    }

    pub fn navigate(&mut self, address: &str) -> bool {
        self.call("Page.navigate", json!({ "url": address })).is_some()
    }

    pub fn running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Asks Edge to leave, so that it saves the sign-in first.
    pub fn close(mut self) {
        let _ = self.call("Browser.close", json!({}));
        let begun = Instant::now();
        while begun.elapsed() < PATIENCE && self.running() {
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = self.child.kill();
    }
}

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0";

#[cfg(test)]
mod tests {
    use super::Browser;

    /// Against the live site, signed out: `cargo test -- --ignored live_`.
    #[test]
    #[ignore]
    fn live_bridge_boots_without_a_window() {
        let profile = std::env::temp_dir().join("vinyldock-edge-test");
        let mut browser = Browser::start(&profile).unwrap();
        browser.on_every_page("window.ryotunesOut = []; window.ryotunesEmit = (m) => window.ryotunesOut.push(m);");
        browser.on_every_page(include_str!("bridge.js"));
        assert!(browser.navigate("https://open.spotify.com/search/believer/tracks"));
        std::thread::sleep(std::time::Duration::from_secs(10));
        let seen = browser.eval(
            r#"JSON.stringify({ bridge: typeof window.ryotunes, heard: window.ryotunesOut, path: location.pathname,
            rows: document.querySelectorAll('[data-testid="tracklist-row"] a[href*="/track/"]').length,
            out: !!document.querySelector('[data-testid="login-button"]') })"#,
        );
        println!("{seen:?}");
        browser.eval(
            "navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], audioCapabilities: [{ contentType: 'audio/mp4; codecs=\"mp4a.40.2\"' }] }]).then(() => (window.drm = 'ok'), (e) => (window.drm = e.message))",
        );
        std::thread::sleep(std::time::Duration::from_secs(3));
        println!("drm: {:?}", browser.eval("window.drm"));
        browser.navigate("https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F");
        std::thread::sleep(std::time::Duration::from_secs(6));
        println!("login: {:?}", browser.eval("[location.host, location.pathname, !!document.querySelector('input')].join(' ')"));
        browser.close();
    }
}
