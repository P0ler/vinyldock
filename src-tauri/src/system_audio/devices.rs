//! Finding the virtual cable and refusing routes that would feed back.

use cpal::traits::{DeviceTrait, HostTrait};
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    /// Stable Windows endpoint ID, for example "wasapi:{0.0.1.00000000}.{...}".
    pub id: String,
    pub name: String,
    /// Belongs to a known virtual audio cable.
    pub is_cable: bool,
    /// The Windows default for its direction.
    pub is_default: bool,
}

/// The JSON returned by `system_audio_devices`.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Devices {
    /// Capture ends of virtual cables; other recording devices are left out.
    pub sources: Vec<Device>,
    /// Every playback device. Those with `isCable` cannot be the output.
    pub outputs: Vec<Device>,
    /// ID of the source used when none is given; null means no cable was found.
    pub cable: Option<String>,
}

/// Recognises VB-CABLE (and its A-D, Hi-Fi and VoiceMeeter siblings) and Virtual
/// Audio Cable. The driver name still matches if the user renamed the device.
pub fn is_cable(name: &str, driver: &str) -> bool {
    let name = name.to_lowercase();
    let known = ["vb-audio", "vb-cable", "voicemeeter", "virtual audio cable", "virtual cable"];
    let driver = driver.to_lowercase();
    known.iter().any(|k| name.contains(k) || driver.contains(k))
        || name.starts_with("cable output")
        || name.starts_with("cable input")
}

/// Plain VB-CABLE if present, otherwise the first cable.
fn preferred(sources: &[Device]) -> Option<&Device> {
    let vb = |d: &&Device| d.name.to_lowercase().starts_with("cable output");
    sources.iter().find(vb).or(sources.first())
}

pub fn describe(device: &cpal::Device, default: Option<&cpal::DeviceId>) -> Option<Device> {
    let id = device.id().ok()?;
    let about = device.description().ok()?;
    Some(Device {
        is_default: default == Some(&id),
        id: id.to_string(),
        name: about.name().to_string(),
        is_cable: is_cable(about.name(), about.driver().unwrap_or("")),
    })
}

/// Reads names only; no stream is opened.
pub fn list() -> Result<Devices, String> {
    let host = cpal::default_host();
    let default = host.default_output_device().and_then(|d| d.id().ok());
    let default_in = host.default_input_device().and_then(|d| d.id().ok());
    let mut found = Devices::default();
    for device in host.devices().map_err(|e| format!("could not list audio devices: {e}"))? {
        if device.supports_output() {
            found.outputs.extend(describe(&device, default.as_ref()));
        } else if device.supports_input() {
            let source = describe(&device, default_in.as_ref());
            found.sources.extend(source.filter(|d| d.is_cable));
        }
    }
    found.cable = preferred(&found.sources).map(|d| d.id.clone());
    Ok(found)
}

/// Picks the source and output, or explains why the route is not possible.
pub fn route(
    devices: &Devices,
    source: Option<&str>,
    output: &str,
) -> Result<(Device, Device), String> {
    // Checked first: this must hold whatever else is wrong with the request.
    let output = devices
        .outputs
        .iter()
        .find(|d| d.id == output)
        .ok_or("the chosen output device is not available")?;
    if output.is_cable {
        let name = &output.name;
        return Err(format!(
            "\"{name}\" is a virtual cable and would feed back: choose your headphones or speakers"
        ));
    }
    let source = match source {
        // Recording a microphone here would also feed back, so only cables are accepted.
        Some(id) => devices
            .sources
            .iter()
            .find(|d| d.id == id && d.is_cable)
            .ok_or("the chosen source is not an available virtual cable")?,
        None => preferred(&devices.sources)
            .ok_or("no virtual audio cable found: install one, such as VB-CABLE, first")?,
    };
    Ok((source.clone(), output.clone()))
}
