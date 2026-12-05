// The phone's light while the scanner has the camera (Nov 29, 2026). Android Chrome lets a page switch the torch
// through the camera track; iPhone browsers don't. While a page holds the camera, Android's own flashlight switch
// doesn't work, so this button is the only way to get light.
//
// Phones are uneven about it:
// - some report the torch only once the camera has been running a moment, so ask again after a short wait;
// - phones with several back cameras may hand the page one with no flash (a wide-angle one); then look for a back
//   camera that has one and switch to it;
// - some accept the "advanced" form of the request and some only the plain one, and a few accept it without
//   turning the light on, so check the camera's settings afterwards.
// Browser-only.

type TorchCaps = MediaTrackCapabilities & { torch?: boolean };
type TorchSettings = MediaTrackSettings & { torch?: boolean };

export function hasTorch(track: MediaStreamTrack | undefined): boolean {
  if (!track || track.readyState !== "live") return false;
  return Boolean((track.getCapabilities?.() as TorchCaps | undefined)?.torch);
}

// Ask a few times over about a second and a half: some phones only list the torch once frames are flowing.
export async function waitForTorch(track: MediaStreamTrack | undefined, tries = [0, 400, 1200]): Promise<boolean> {
  let waited = 0;
  for (const at of tries) {
    if (at > waited) await new Promise((r) => setTimeout(r, at - waited));
    waited = at;
    if (hasTorch(track)) return true;
  }
  return false;
}

function torchIsOn(track: MediaStreamTrack): boolean | undefined {
  return (track.getSettings?.() as TorchSettings | undefined)?.torch;
}

// Turn the light on or off. Returns true when the camera says it's in that state (or doesn't say either way).
export async function setTorch(track: MediaStreamTrack, on: boolean): Promise<boolean> {
  const attempts: MediaTrackConstraints[] = [
    { advanced: [{ torch: on } as MediaTrackConstraintSet] },
    { torch: on } as MediaTrackConstraints,
  ];
  for (const c of attempts) {
    try {
      await track.applyConstraints(c);
    } catch {
      continue;
    }
    const now = torchIsOn(track);
    if (now === undefined || now === on) return true;
  }
  return false;
}

// When the camera the page got has no light, try the phone's other cameras for a back camera that has one.
// Returns a new stream (the caller swaps it in and stops the old one), or null.
export async function findTorchCamera(current: MediaStreamTrack | undefined, video: MediaTrackConstraints): Promise<MediaStream | null> {
  if (!navigator.mediaDevices?.enumerateDevices) return null;
  const currentId = current?.getSettings?.().deviceId;
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.deviceId && d.deviceId !== currentId);
  // likely back cameras first (labels are only filled in once the page has camera permission, which it has here)
  const back = (d: MediaDeviceInfo) => (/back|rear|environment/i.test(d.label) ? 0 : /front|user|face/i.test(d.label) ? 2 : 1);
  devices.sort((a, b) => back(a) - back(b));
  for (const d of devices.slice(0, 6)) {
    if (back(d) === 2) continue;
    let stream: MediaStream | null = null;
    try {
      // the old camera has to let go first on some phones
      current?.stop();
      stream = await navigator.mediaDevices.getUserMedia({ video: { ...video, facingMode: undefined, deviceId: { exact: d.deviceId } }, audio: false });
      if (await waitForTorch(stream.getVideoTracks()[0], [0, 400])) return stream;
    } catch {
      // that camera is busy or refused; try the next
    }
    for (const t of stream?.getTracks() ?? []) t.stop();
  }
  return null;
}
