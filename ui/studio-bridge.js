// Translates the Studio drawer's requests into the Rust player's commands.
(() => {
  const { invoke } = window.__TAURI__.core;
  const eq = { gains: Array(10).fill(0), preamp: 0 };
  const spatial = { enabled: false, azimuth: 0, elevation: 0, orbit: 0, mix: 0 };
  let queued = 0;

  const setEq = () => invoke("player_set_eq", eq);
  const setSpatial = () => invoke("player_set_spatial", { ...spatial, enabled: spatial.mix > 0 });

  const settings = {
    eq: (gains) => ((eq.gains = gains), setEq()),
    preamp: (preamp) => ((eq.preamp = preamp), setEq()),
    speed: (speed) => invoke("player_set_speed", { speed: Math.min(1.22, Math.max(0.76, speed)) }),
    spatialMix: (mix) => ((spatial.mix = mix), setSpatial()),
    orbitHz: (orbit) => ((spatial.orbit = orbit), setSpatial()),
    crossfeed: (enabled) => invoke("player_set_crossfeed", { enabled, cutoff: 700, level: -6 }),
    reverbMix: (mix) => invoke("player_set_reverb", { enabled: mix > 0, room: 0.5, damping: 0.5, mix }),
    vocal: (mode) => invoke("player_set_vocal", { mode, amount: 1 }),
    ambient: ({ sound, level }) =>
      invoke("player_set_ambient", { sound: sound === "crackle" ? "vinyl" : sound, level }),
  };

  async function status() {
    const now = await invoke("player_status");
    queued = now.queue.length;
    const playing = now.state === "playing";
    return {
      title: now.title,
      playing,
      positionMs: now.position * 1000,
      durationMs: (now.duration ?? 0) * 1000,
      queue: now.queue,
      bands: playing ? await invoke("player_spectrum") : [],
      error: now.error,
    };
  }

  window.VinylPlayer = async (command, args) => {
    if (command === "player_status") return status();
    if (command === "player_set") return settings[args.name]?.(args.value);
    if (command === "player_seek") return invoke("player_seek", { seconds: args.ms / 1000 });
    if (command === "player_add") {
      // The first files start playing; later ones join the queue.
      await status();
      return invoke(queued ? "player_enqueue" : "player_load", { paths: args.paths });
    }
    return invoke(command, args);
  };
})();
